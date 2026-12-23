/**
 * The recent sessions switcher (lib/recentSwitcher.ts): a short list over the pane, the shown session first and the
 * ones this device went to after it, newest first. It takes no focus — the keyboard stays where it was, the hook
 * reads the keys on the window — so the modifier's keyup lands wherever the person was typing.
 */
import { useLayoutEffect, useRef } from "react";

import "./RecentSwitcher.css";

import type { Machine } from "../../shared/machines.ts";
import { useT } from "../lib/i18n.ts";
import { useSettings } from "../lib/settings.ts";
import { formatKeys, shortcutDisplayKeys } from "../lib/shortcuts.ts";
import type { MachinePane } from "../lib/machinePalette.ts";
import { folderName, taskTitle } from "../lib/paneName.ts";
import type { RecentSwitcherController } from "../lib/useRecentSwitcher.ts";
import { usePhoneSheetBack } from "../lib/sheetHistory.ts";
import { useSidebarActivity } from "../lib/sidebarActivity.tsx";
import { knownStatus } from "../lib/status.ts";
import { tabLabel } from "../lib/tabName.ts";
import { AgentMark } from "./AgentMark.tsx";
import { displayPaneTitle, StatusBadge } from "./Sidebar.tsx";

/** A row's words: the session's title, and under it the PC (when there are several), the workspace and the tab. */
export function switcherRowText(entry: MachinePane, multiMachine: boolean, t: (key: string, vars?: Record<string, string | number>) => string): { title: string; place: string } {
  const { pane, machine } = entry;
  const workspace = machine.snapshot?.workspaces.find((item) => item.workspace_id === pane.workspace_id);
  const workspaceLabel = workspace?.label ?? t("Unknown workspace");
  const paneTitle = displayPaneTitle(pane);
  const title = taskTitle({ paneTitle, labelled: Boolean(pane.label?.trim()), folder: folderName(pane.foreground_cwd ?? pane.cwd ?? ""), workspace: workspaceLabel });
  const tabs = (machine.snapshot?.tabs ?? []).filter((tab) => tab.workspace_id === pane.workspace_id);
  const tab = tabs.find((item) => item.tab_id === pane.tab_id);
  const tabName = tab && tabs.length > 1 ? tabLabel(tab, t, tabs.indexOf(tab) + 1) : null;
  return { title, place: [multiMachine ? machine.name : null, workspaceLabel, tabName].filter(Boolean).join(" › ") };
}

export function RecentSwitcher({ controller, machines }: { controller: RecentSwitcherController; machines: readonly Machine[] }) {
  const t = useT();
  const { settings } = useSettings();
  const { state, point, commit, cancel } = controller;
  const activity = useSidebarActivity();
  const list = useRef<HTMLDivElement>(null);
  const open = state !== null;
  usePhoneSheetBack(() => { cancel(); }, open);
  useLayoutEffect(() => {
    if (!open) return;
    list.current?.querySelector<HTMLElement>('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  }, [open, state?.index]);
  if (state === null) return null;
  const multiMachine = machines.length > 1;
  // the key that walks the list the other way (Ctrl+Shift+Tab by default), as bound; nothing when it is unbound
  const backKeys = formatKeys(shortcutDisplayKeys("recent-previous", settings.shortcutOverrides)).join("+");
  return (
    <div className="recent-switcher-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) cancel(); }}>
      <section className="menu recent-switcher" role="dialog" aria-label={t("Recent sessions")} data-lands={state.onRelease ? "release" : "enter"}>
        <div ref={list} className="recent-switcher-list" role="listbox" aria-label={t("Recent sessions")} aria-activedescendant={`recent-switcher-item-${state.index}`}>
          {state.entries.map((entry, index) => {
            const { title, place } = switcherRowText(entry, multiMachine, t);
            const current = index === 0;
            return (
              <button key={`${entry.machineId}\n${entry.paneId}`} id={`recent-switcher-item-${index}`} type="button" role="option" className="menu-item recent-switcher-row" aria-selected={state.index === index} aria-current={current ? "true" : undefined} data-machine={entry.machineId} data-pane={entry.paneId} tabIndex={-1} title={title}
                onMouseMove={() => point(index)} onMouseDown={(event) => event.preventDefault()} onClick={() => commit(index)}>
                <span className="recent-switcher-mark"><AgentMark agent={entry.pane.agent ?? "shell"} /></span>
                <span className="menu-item-main">
                  <span className="recent-switcher-title"><span className="recent-switcher-name">{title}</span>{current && <span className="recent-switcher-current">{t("Selected")}</span>}</span>
                  {place !== "" && <span className="recent-switcher-place">{place}</span>}
                </span>
                <StatusBadge status={knownStatus(activity.status(entry.machineId, entry.pane))} />
              </button>
            );
          })}
        </div>
        <footer className="recent-switcher-footer" aria-hidden="true">
          {backKeys !== "" && <>{t("{keys} goes back", { keys: backKeys })} · </>}
          {t(state.onRelease ? "Release to open · Esc cancels" : "Enter opens · Esc cancels")}
        </footer>
      </section>
    </div>
  );
}
