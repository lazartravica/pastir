import { tally, usageCounters } from "../lib/usageCounters.ts";
import { Fragment, useCallback, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type DragEvent, type KeyboardEvent, type MouseEvent, type ReactNode } from "react";
import { Bot, ChevronDown, ChevronRight, Ellipsis, Folder, FolderInput, FolderOpen, GitBranch, History, Layers, ListChecks, Pencil, Pin, PinOff, Plus, SquareDashed, SquareSplitHorizontal, Terminal, Trash2, TriangleAlert, X } from "lucide-react";

import "./Sidebar.css";

import type { AgentStatus, HerdrWorkspaceWorktree, PaneContext, PaneInfo, PlanSummary, SessionSnapshot, WorkspaceInfo } from "../../shared/protocol.ts";
import { paneTitle } from "../../shared/notify-policy.ts";
import { MAX_LABEL_CHARS } from "../../shared/labels.ts";
import { moveDestinations, renamesWorkspace } from "../lib/layoutTargets.ts";
import { useAppLayout, useMachineApi, useMachineId, useReorderCoordinator } from "../lib/machineContext.tsx";
import { PanePressContext } from "../lib/paneSubmitContext.ts";
import { usePaneLocked } from "../lib/paneLocks.ts";
import type { AppActions } from "../lib/actions.ts";
import { knownStatus, rollupStatus, STATUS_WORD } from "../lib/status.ts";
import { StatusMark } from "./StatusMark.tsx";
import { AgentMark } from "./AgentMark.tsx";
import { WorkspaceFavicon } from "./WorkspaceFavicon.tsx";
import { ConfirmDialog } from "./ConfirmDialog.tsx";
import { agentTabMenuItems, agentTabMoveItems } from "./agentTabMenu.ts";
import { RowMenu, type RowMenuItem } from "./RowMenu.tsx";
import { WorktreeDialog, type WorktreeDialogMode } from "./WorktreeDialog.tsx";
import { focusWorkspaceListToggle } from "../lib/focus.ts";
import { folderName, isHomeTitle, shortPathTitle, stripPaneChrome, tabTitle, unsaidLine } from "../lib/paneName.ts";
import { useT } from "../lib/i18n.ts";
import { contextLeftPercent, formatTokens } from "../lib/compose.ts";
import { userErrorMessage } from "../lib/userError.ts";
import { rosterPanes } from "../lib/dagPane.ts";
import { useSidebarActivity } from "../lib/sidebarActivity.tsx";
import { filterWorkspaceGroups, machineFilter } from "../lib/sidebarFilter.ts";
import { useSidebarFilter } from "../lib/sidebarFilterContext.ts";
import { showsWorkspaceTree, useSettings } from "../lib/settings.ts";
import { useMediaQuery } from "../lib/useMediaQuery.ts";
import { useMinuteNow, workedLabel, workedMs } from "../lib/workedTime.ts";
import { PEEK_DELAY_MS, SessionPeek, type SessionPeekTarget } from "./SessionPeek.tsx";
import { TreeKey, TreeLabel, useTreeNav } from "./TreeNav.tsx";
import { SHEET_QUERY } from "../lib/sheets.ts";
import { useAnnouncedText } from "../lib/useAnnouncedText.ts";
import { useWorktreeBranches } from "../lib/useWorktreeBranches.ts";
import { useSessionHistoryOffered } from "../lib/useSessionHistoryOffered.ts";
import { useRepositoryWorkspaces } from "../lib/repositoryWorkspaces.ts";
import { watchTouchReorder } from "../lib/touchReorder.ts";
import { isBackgroundWorkspace, placeBlock, splitBackgroundGroups, workspaceMoves, worktreeGroups as groupWorktrees } from "../lib/workspaceOrder.ts";
import { worktreeLabel } from "../lib/worktreeName.ts";
import { lastViewedPane, rememberViewedPane } from "../lib/lastViewedPane.ts";
import { agentTabName, paneMark, sidebarAgents, workspaceAgentLabels, type SidebarAgent } from "../lib/sidebarAgents.ts";
import { tabLabel } from "../lib/tabName.ts";
import { PANE_DRAG_TYPE, paneDragData } from "../lib/split.ts";
import { paneDrag } from "../lib/paneDrag.ts";
import { closePlan, markedTabs, rangedMarks, readSessionsDrag, reorderPlan, SESSIONS_DRAG_TYPE, sessionMarks, sessionsDragData } from "../lib/sessionMarks.ts";
import { isMacPlatform } from "../lib/shortcutBindings.ts";
import { publishWorkspaceRows, workspaceRows } from "../lib/adjacentTarget.ts";
import { currentSidebarPins, pinnedGroupIds, pinnedWorkspaceIds, pruneWorkspacePins, reorderWorkspacePins, setSidebarPins, splitPinnedGroups, subscribeSidebarPins, toggleSidebarPin, workspacePinKey, type WorkspaceGroup } from "../lib/sidebarPins.ts";

const ERROR_NOTE_MS = 5000;

const worktreeCollapsedKey = (machineId: string, repoKey: string) => `pastir:worktree-group-collapsed:${machineId}:${repoKey}`;
export function storedWorktreeCollapsed(machineId: string, repoKeys: string[]): Set<string> {
  const collapsed = new Set<string>();
  try {
    for (const key of repoKeys) if (localStorage.getItem(worktreeCollapsedKey(machineId, key)) === "1") collapsed.add(key);
  } catch { /* storage denied: nothing is folded */ }
  return collapsed;
}

const agentsFoldKey = (machineId: string) => `pastir:workspace-agents-folded:${machineId}`;
export function storedAgentsFolded(machineId: string): Set<string> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(agentsFoldKey(machineId)) ?? "[]");
    return new Set(Array.isArray(stored) ? stored.filter((id): id is string => typeof id === "string") : []);
  } catch { return new Set(); }
}

const backgroundFoldKey = (machineId: string) => `pastir:workspaces-background-collapsed:${machineId}`;
export function storedBackgroundFolded(machineId: string): boolean {
  try {
    return localStorage.getItem(backgroundFoldKey(machineId)) !== "0";
  } catch {
    return true;
  }
}

export { paneTitle };

export function displayPaneTitle(pane: PaneInfo): string {
  return pane.label?.trim() || shortPathTitle(stripPaneChrome(paneTitle(pane), pane.agent)) || pane.pane_id;
}

export function tabPaneTitle(pane: PaneInfo): string {
  return pane.label?.trim() || tabTitle(paneTitle(pane), pane.agent) || pane.pane_id;
}

/** The title an alert names a pane by: as a row's, with the folder Codex adds after its thread kept. */
export function alertPaneTitle(pane: PaneInfo): string {
  return pane.label?.trim() || shortPathTitle(stripPaneChrome(paneTitle(pane), pane.agent, true)) || pane.pane_id;
}

/** herdr could not bring this pane back after a restart (0.9.3+ `restore_error`): a warning in the status cell, its reason on hover. */
export function RestoreErrorBadge({ reason }: { reason: string }) {
  const t = useT();
  const label = t("NOT RESTORED");
  return (
    <span className="badge badge-restore-error sidebar-status" data-status="restore-error" role="img" aria-label={label} title={`${label} — ${reason}`}>
      <TriangleAlert aria-hidden="true" />
      <span className="visually-hidden">{label}</span>
    </span>
  );
}

export function StatusBadge({ status, compact = false, detail = null, label: said }: { status?: AgentStatus; compact?: boolean; detail?: string | null; label?: string }) {
  const t = useT();
  const { settings } = useSettings();
  const value = knownStatus(status);
  const label = t(STATUS_WORD[value]);
  const stateWords = value === "waiting" ? t("Agent waiting on background work") : value === "unknown" ? t("Agent state unknown") : t("Agent {status}", { status: label });
  const description = said ?? (detail ? `${stateWords} — ${detail}` : stateWords);
  return (
    <span
      className={`badge badge-${value}${compact ? " sidebar-status" : ""}`}
      data-status={value}
      role={compact ? "img" : undefined}
      aria-label={compact ? description : undefined}
      title={description}
    >
      {compact && <StatusMark status={value} indicators={settings.statusIndicators} />}
      <span className={compact ? "visually-hidden" : undefined}>{said ?? label}</span>
    </span>
  );
}

/**
 * Background tasks an agent started that still run (OmO's `task` children): the main turn can be
 * done while they work, and they wake the session by themselves.
 */
export function BackgroundBadge({ count }: { count?: number }) {
  const t = useT();
  if (!count || count <= 0) return null;
  const label = t("Background tasks running: {count}", { count });
  return (
    <span className="background-count" title={label} aria-label={label} data-testid="background-tasks">
      <Layers aria-hidden="true" />{count}
    </span>
  );
}

export function PlanBadge({ plan }: { plan?: PlanSummary }) {
  const t = useT();
  if (!plan || plan.total <= 0) return null;
  const label = t("Plan: {done} of {total} done", { done: plan.done, total: plan.total });
  return (
    <span className={`plan-count${plan.done === plan.total ? " is-done" : ""}`} title={plan.current ? `${label} · ${plan.current}` : label} aria-label={label} data-testid="plan-progress">
      <ListChecks aria-hidden="true" />{plan.done}/{plan.total}
    </span>
  );
}

export function ContextBadge({ context }: { context?: PaneContext | undefined }) {
  const t = useT();
  const left = context ? contextLeftPercent(context) : null;
  if (!context || left === null || context.window === null) return null;
  const label = `${t("Context {percent}% left", { percent: left })} · ${t("{used} of {window} tokens", { used: formatTokens(context.used), window: formatTokens(context.window) })}`;
  const radius = 6;
  const circumference = 2 * Math.PI * radius;
  return (
    <span className={`context-count${left <= 20 ? " is-low" : ""}`} title={label} aria-label={label} data-testid="context-left">
      <svg viewBox="0 0 16 16" aria-hidden="true">
        <circle className="context-count-track" cx="8" cy="8" r={radius} />
        <circle className="context-count-used" cx="8" cy="8" r={radius}
          strokeDasharray={`${circumference * (100 - left) / 100} ${circumference}`} transform="rotate(-90 8 8)" />
      </svg>{left}%
    </span>
  );
}

/**
 * A worktree workspace's name without what herdr adds to it: the `worktree-` prefix and the four-digit hash after
 * it, only when both are there (`worktree-brave-valley-7fc6`); any other name is kept whole.
 */
export function compactWorktreeName(label: string): string {
  const generated = /^worktree-(.+)-[0-9a-f]{4}$/.exec(label);
  return generated ? generated[1]! : label;
}

/**
 * Whether a branch only repeats a workspace's name: the same text, or for a worktree herdr named
 * (`worktree-brave-valley-7fc6`) its branch `worktree/brave-valley-7fc6` or `brave-valley`, herdr's prefix and hash aside.
 */
export function sameName(branch: string, name: string): boolean {
  if (branch === name) return true;
  const short = compactWorktreeName(name);
  return short !== name && branch.replace(/^worktree[-/]/, "").replace(/-[0-9a-f]{4}$/, "") === short;
}

const BRANCH_KIND = /^(?:feat|feature|fix|bugfix|hotfix|chore|docs|refactor|perf|test|tests|ci|build|style|release)\//;

export function compactBranch(branch: string | null): string | null {
  if (branch === null || branch === "main" || branch === "master") return null;
  return branch.replace(BRANCH_KIND, "") || branch;
}


interface InlineError {
  workspaceId?: string;
  message: string;
  detail: string | null;
}

export function onRowContextMenu(event: MouseEvent<HTMLElement>, toggle: (anchor: HTMLElement, point?: { x: number; y: number }, previousFocus?: HTMLElement | null) => void): void {
  if ((event.target as HTMLElement).closest("input")) return;
  // Chrome and Safari say what pressed; Firefox does not, so there the device's main pointer decides
  const pointer = (event.nativeEvent as PointerEvent).pointerType;
  if (pointer ? pointer === "touch" : window.matchMedia("(pointer: coarse)").matches) return;
  const toggleButton = event.currentTarget.querySelector<HTMLElement>(".row-menu-toggle");
  if (!toggleButton) return;
  const anchor = toggleButton.getClientRects().length > 0 ? toggleButton : event.currentTarget;
  event.preventDefault();
  const box = anchor.getBoundingClientRect();
  toggle(anchor, event.clientX || event.clientY ? { x: event.clientX, y: event.clientY } : { x: box.left, y: box.bottom }, document.activeElement instanceof HTMLElement ? document.activeElement : null);
}

/** `workspaces`: Move to workspace… turned the menu into its second level, the workspaces the tab can go to */
interface AgentMenuState { anchor: HTMLElement; point?: { x: number; y: number }; previousFocus?: HTMLElement | null; paneId: string; title: string; place: string | null; workspaces?: boolean }
interface MenuState { anchor: HTMLElement; point?: { x: number; y: number }; previousFocus?: HTMLElement | null; workspace: WorkspaceInfo; title: string; place: string }
/**
 * What a close takes, read from a roster: the workspace, with a group close the repository's other
 * workspaces as herdr finds them when it closes, and every pane in them by id.
 */
interface CloseScope { workspaceId: string; group: boolean; workspaces: string[]; panes: string[] }

function closeScope(shown: SessionSnapshot | null, workspaceId: string, group: boolean): CloseScope | null {
  const head = shown?.workspaces.find((candidate) => candidate.workspace_id === workspaceId);
  if (!shown || !head) return null;
  const repoKey = head.worktree?.repo_key;
  const others = group && repoKey !== undefined ? shown.workspaces.filter((candidate) => candidate.workspace_id !== workspaceId && candidate.worktree?.repo_key === repoKey) : [];
  const workspaces = [workspaceId, ...others.map((candidate) => candidate.workspace_id)].sort();
  const panes = shown.panes.filter((pane) => workspaces.includes(pane.workspace_id)).map((pane) => pane.pane_id).sort();
  return { workspaceId, group, workspaces, panes };
}

interface ConfirmState { title: string; body: string; action?: string; run: () => Promise<void>;
  closes?: CloseScope; escalation?: { label: string; code: string; run: () => Promise<void> } }

export interface SidebarProps {
  snapshot: SessionSnapshot | null;
  online: boolean;
  selectedPaneId: string | null;
  actions: AppActions;
  /** this device only watches: the row's menu offers no earlier sessions, which the server refuses it */
  watching?: boolean;
  /** an agent row's own items (Pin, Lock, named groups, Mute alerts), from the state the Agents list changes too (agentOwnMenu.ts) */
  agentOwnItems?: (paneId: string) => RowMenuItem[];
}

export function Sidebar({ snapshot, online, selectedPaneId, actions, watching = false, agentOwnItems }: SidebarProps) {
  const t = useT();
  const { settings } = useSettings();
  const twoLine = settings.sidebarRows === "two";
  // Settings → Appearance → Agents under workspaces, and always with the sidebar switch's Workspaces: that list alone
  // would show no agent at all, where Better Sidebar's Spaces tab lists what runs under each space
  const agentTree = showsWorkspaceTree(settings);
  const machineId = useMachineId();
  const pressPane = useContext(PanePressContext);
  // what the PC's herdr answers for its workspaces (lib/machineContext.tsx): herdr-core has no worktrees, and
  // renames and reorders them only where Pastir keeps its layout
  const { rename: renameOffered, move: moveOffered, arrange, worktrees: worktreesOffered } = useAppLayout();
  const activity = useSidebarActivity();
  const { closeWorkspace, listWorktrees, moveTab, moveWorkspace, readWorktreeInventory, removeWorktree, renameWorkspace } = useMachineApi();
  const historyOffered = useSessionHistoryOffered(online);
  const loadingWords = useAnnouncedText(snapshot ? null : t("Loading workspaces…"));
  const { repositoryWorkspaces, notCheckout } = useRepositoryWorkspaces({ machineId, snapshot, online, watching, offered: worktreesOffered, listWorktrees, readWorktreeInventory });
  const { branches, rememberOpened } = useWorktreeBranches(snapshot, online, true, repositoryWorkspaces, watching, notCheckout);
  const { filter, reportBranches } = useSidebarFilter();
  const filtered = machineFilter(filter, machineId);
  useEffect(() => {
    reportBranches(machineId, new Map([...branches].flatMap(([id, known]) => known.branch ? [[id, known.branch] as const] : [])));
  }, [branches, machineId, reportBranches]);
  const [filterFolds, setFilterFolds] = useState<ReadonlyMap<string, boolean>>(() => new Map());
  const filtering = filtered !== null;
  const backgroundApart = settings.sidebarBackgroundWorkspaces;
  const [backgroundCollapsed, setBackgroundCollapsed] = useState(() => storedBackgroundFolded(machineId));
  const [backgroundFilterFold, setBackgroundFilterFold] = useState<boolean | null>(null);
  useEffect(() => {
    if (filtering) return;
    setFilterFolds((current) => current.size === 0 ? current : new Map());
    setBackgroundFilterFold(null);
  }, [filtering]);
  const backgroundFolded = filtering ? backgroundFilterFold ?? false : backgroundCollapsed;
  const toggleBackground = (): void => {
    if (filtering) { setBackgroundFilterFold(!backgroundFolded); return; }
    setBackgroundCollapsed(!backgroundCollapsed);
    try { localStorage.setItem(backgroundFoldKey(machineId), backgroundCollapsed ? "0" : "1"); } catch { /* storage denied: this page keeps it */ }
  };
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  // a workspace holding a locked pinned agent (lib/paneLocks.ts) is closed or deleted from no menu here
  const paneLocked = usePaneLocked(machineId);
  // Pastir: the sessions marked with Ctrl+click, Cmd on a Mac (lib/sessionMarks.ts): closed together from any marked
  // row's menu or Ctrl+Q, moved together onto a workspace row, reordered together onto a session row
  const marksAll = useSyncExternalStore(sessionMarks.subscribe, sessionMarks.snapshot, sessionMarks.snapshot);
  const marked = useMemo(() => new Set(marksAll?.machineId === machineId ? marksAll.paneIds : []), [marksAll, machineId]);
  useEffect(() => { if (snapshot && online) sessionMarks.prune(machineId, snapshot.panes); }, [snapshot, online, machineId]);
  const multiKey = (event: { ctrlKey: boolean; metaKey: boolean }): boolean => isMacPlatform() ? event.metaKey : event.ctrlKey;
  // Shift+click marks from the anchor — the row last clicked plainly or with Ctrl, else the pane shown — to the row
  // clicked, over the rows as drawn; another Shift+click redoes the range from the same anchor over the same base
  const rangeAnchor = useRef<{ paneId: string; base: readonly string[] } | null>(null);
  const drawnPaneOrder = (): string[] => [...(workspaceRoot.current?.querySelectorAll<HTMLElement>("li[data-agent-pane]") ?? [])].map((row) => row.dataset["agentPane"] ?? "").filter(Boolean);
  const markRows = (paneIds: readonly string[], range: boolean): void => {
    if (watching) return;
    if (range) {
      const anchor = rangeAnchor.current ?? { paneId: selectedPaneId ?? paneIds[0] ?? "", base: [] };
      rangeAnchor.current = anchor;
      sessionMarks.set(rangedMarks(machineId, anchor.base, drawnPaneOrder(), anchor.paneId, paneIds));
      return;
    }
    sessionMarks.toggle(machineId, paneIds, selectedPaneId);
    rangeAnchor.current = { paneId: paneIds[0] ?? "", base: sessionMarks.snapshot()?.machineId === machineId ? sessionMarks.snapshot()!.paneIds : [] };
  };
  const plainClick = (paneId: string): void => {
    if (marked.size > 0) sessionMarks.clear();
    rangeAnchor.current = { paneId, base: [] };
  };
  const [rowDrop, setRowDrop] = useState<{ tabId: string; side: "before" | "after" } | null>(null);
  const [sessionsOver, setSessionsOver] = useState<string | null>(null);
  const draggedSessions = useRef<readonly string[] | null>(null);
  const holdsLock = (workspaceIds: readonly string[]): boolean => snapshot?.panes.some((pane) => workspaceIds.includes(pane.workspace_id) && paneLocked(pane.pane_id)) === true;
  // a close goes only over what the user agreed to: read again at each render, the one a confirm's click lands
  // in too, and any workspace or pane come or gone, or a lock landed (from another browser), takes the
  // confirmation away unsent
  const stillAgreed = (agreed: CloseScope): boolean => {
    const now = closeScope(snapshot, agreed.workspaceId, agreed.group);
    return now !== null && JSON.stringify([now.workspaces, now.panes]) === JSON.stringify([agreed.workspaces, agreed.panes]) && !holdsLock(now.workspaces);
  };
  if (confirm?.closes && !stillAgreed(confirm.closes)) setConfirm(null);
  const [worktreeDialog, setWorktreeDialog] = useState<{ mode: WorktreeDialogMode; workspace: WorkspaceInfo } | null>(null);
  // worktrees are not offered to a watching device: one open when this device turns into one closes
  useEffect(() => { if (watching) setWorktreeDialog(null); }, [watching]);
  const [editingWorkspaceId, setEditingWorkspaceId] = useState<string | null>(null);
  const [workspaceLabel, setWorkspaceLabel] = useState("");
  const reorder = useReorderCoordinator();
  const orderVersion = useSyncExternalStore(reorder.subscribe, reorder.version, reorder.version);
  const workspaceOrder = useMemo(() => snapshot ? reorder.order(machineId, snapshot.workspaces.map((workspace) => workspace.workspace_id)) : [],
    [reorder, orderVersion, machineId, snapshot]);
  const [dragWorkspaceId, setDragWorkspaceId] = useState<string | null>(null);
  const [touchDrag, setTouchDrag] = useState<{ source: string; over: string | null } | null>(null);
  const tabDropWorkspaceId = useSyncExternalStore(
    paneDrag.subscribe,
    () => {
      const hit = paneDrag.snapshot()?.workspaceTarget;
      return hit && hit.machineId === machineId ? hit.workspaceId : null;
    },
    () => null,
  );
  // the browser's drag and drop is a mouse's: on a touch screen a long press lifts the row instead
  const coarsePointer = useMediaQuery("(pointer: coarse)");
  const sheet = useMediaQuery(SHEET_QUERY);
  // the time each agent worked, on its row (lib/workedTime.ts), and the card a resting mouse opens beside a row
  const minuteNow = useMinuteNow(settings.sidebarWorked);
  const [peek, setPeek] = useState<SessionPeekTarget | null>(null);
  const peekTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const peekOn = settings.sidebarSessionPeek && !coarsePointer && online;
  // the keyboard's peek (TreeNav.tsx: Space on a row, Shift+letter) is asked for outright, whatever the hover setting says
  const [peekByKey, setPeekByKey] = useState(false);
  const endPeek = useCallback((): void => {
    if (peekTimer.current !== null) clearTimeout(peekTimer.current);
    peekTimer.current = null;
    setPeek((current) => current === null ? current : null);
    setPeekByKey(false);
  }, []);
  useEffect(() => () => { if (peekTimer.current !== null) clearTimeout(peekTimer.current); }, []);
  useEffect(() => { if (!peekOn && !peekByKey) endPeek(); }, [peekOn, peekByKey, endPeek]);
  const treeNav = useTreeNav();
  useEffect(() => {
    const enders = treeNav.peekEnders;
    enders.add(endPeek);
    return () => { enders.delete(endPeek); };
  }, [treeNav.peekEnders, endPeek]);
  const [inlineError, setInlineError] = useState<InlineError | null>(null);
  const rosterId = useId();
  const workspaceRoot = useRef<HTMLDivElement>(null);
  const revealOpenedWorkspace = useRef<string | null>(null);
  const [collapsedWorktrees, setCollapsedWorktrees] = useState<Set<string>>(() => storedWorktreeCollapsed(machineId, snapshot?.workspaces.flatMap((workspace) => workspace.worktree ? [workspace.worktree.repo_key] : []) ?? []));
  const viewedWorkspaceId = selectedPaneId ? snapshot?.panes.find((pane) => pane.pane_id === selectedPaneId)?.workspace_id : undefined;
  useEffect(() => {
    if (selectedPaneId && viewedWorkspaceId) rememberViewedPane("workspace", machineId, viewedWorkspaceId, selectedPaneId);
  }, [machineId, selectedPaneId, viewedWorkspaceId]);

  const worktreesFolded = (repoKey: string, children: readonly Pick<WorkspaceInfo, "workspace_id">[]): boolean => {
    if (filtered === null) return collapsedWorktrees.has(repoKey);
    return filterFolds.get(repoKey) ?? (collapsedWorktrees.has(repoKey) && !children.some((child) => filtered.revealedWorkspaces.has(child.workspace_id)));
  };
  const toggleWorktrees = (repoKey: string, folded: boolean): void => {
    if (filtered === null) setWorktreeCollapsed(repoKey, !folded);
    else setFilterFolds((current) => new Map(current).set(repoKey, !folded));
  };

  const setWorktreeCollapsed = (repoKey: string, collapsed: boolean): void => {
    setCollapsedWorktrees((current) => {
      if (current.has(repoKey) === collapsed) return current;
      const next = new Set(current);
      if (collapsed) next.add(repoKey); else next.delete(repoKey);
      return next;
    });
    try {
      if (collapsed) localStorage.setItem(worktreeCollapsedKey(machineId, repoKey), "1");
      else localStorage.removeItem(worktreeCollapsedKey(machineId, repoKey));
    } catch {}
  };

  const [foldedAgents, setFoldedAgents] = useState<ReadonlySet<string>>(() => storedAgentsFolded(machineId));
  const agentsFolded = (workspaceId: string, workers: readonly SidebarAgent[]): boolean => {
    if (filtered === null) return foldedAgents.has(workspaceId);
    return filterFolds.get(`agents:${workspaceId}`) ?? (foldedAgents.has(workspaceId) && !workers.some((entry) => filtered.matchedPanes.has(entry.pane.pane_id)));
  };
  const saveAgentsFold = (workspaceId: string, collapsed: boolean): void => {
    const live = new Set(snapshot?.workspaces.map((workspace) => workspace.workspace_id) ?? []);
    const next = new Set([...foldedAgents].filter((id) => live.has(id) && id !== workspaceId));
    if (collapsed) next.add(workspaceId);
    setFoldedAgents(next);
    try { localStorage.setItem(agentsFoldKey(machineId), JSON.stringify([...next])); } catch { /* storage denied: this page keeps it */ }
  };
  const toggleAgents = (workspaceId: string, folded: boolean): void => {
    if (filtered !== null) { setFilterFolds((current) => new Map(current).set(`agents:${workspaceId}`, !folded)); return; }
    saveAgentsFold(workspaceId, !folded);
  };
  const unfoldForNewAgent = (workspaceId: string, repoKey: string | undefined): void => {
    const key = repoKey ?? `agents:${workspaceId}`;
    if (filtered !== null) setFilterFolds((current) => new Map(current).set(key, false));
    if (repoKey !== undefined) setWorktreeCollapsed(repoKey, false);
    else if (foldedAgents.has(workspaceId)) saveAgentsFold(workspaceId, false);
  };

  useEffect(() => {
    if (inlineError === null) return;
    const timer = window.setTimeout(() => setInlineError(null), ERROR_NOTE_MS);
    return () => window.clearTimeout(timer);
  }, [inlineError]);

  useEffect(() => {
    if (!snapshot) return;
    setCollapsedWorktrees((current) => {
      const keys = snapshot.workspaces.flatMap((workspace) => workspace.worktree && !current.has(workspace.worktree.repo_key) ? [workspace.worktree.repo_key] : []);
      const stored = storedWorktreeCollapsed(machineId, keys);
      return stored.size === 0 ? current : new Set([...current, ...stored]);
    });
  }, [snapshot, machineId]);

  const orderedWorkspaces = useMemo(() => {
    if (!snapshot) return [];
    const byId = new Map(snapshot.workspaces.map((workspace) => [workspace.workspace_id, workspace]));
    return workspaceOrder.map((id) => byId.get(id)).filter((workspace): workspace is WorkspaceInfo => workspace !== undefined);
  }, [snapshot, workspaceOrder]);
  const roster = useMemo(() => rosterPanes(snapshot?.panes ?? [], selectedPaneId), [snapshot?.panes, selectedPaneId]);
  const agentRows = useMemo(() => sidebarAgents(snapshot), [snapshot]);
  const agentByPane = useMemo(() => new Map(agentRows.map((entry) => [entry.pane.pane_id, entry])), [agentRows]);
  const tabById = useMemo(() => new Map((snapshot?.tabs ?? []).map((tab) => [tab.tab_id, tab])), [snapshot?.tabs]);
  const tabOrder = useMemo(() => new Map((snapshot?.tabs ?? []).map((tab, index) => [tab.tab_id, index])), [snapshot?.tabs]);
  const paneOrder = useMemo(() => new Map((snapshot?.panes ?? []).map((pane, index) => [pane.pane_id, index])), [snapshot?.panes]);
  const agentNames = useMemo(() => workspaceAgentLabels(agentRows), [agentRows]);
  const worktreeGroups = useMemo(() => groupWorktrees(orderedWorkspaces), [orderedWorkspaces]);
  const pins = useSyncExternalStore(subscribeSidebarPins, currentSidebarPins, currentSidebarPins);
  const pinnedIds = useMemo(() => pinnedWorkspaceIds(pins, machineId), [pins, machineId]);
  const shownGroups = useMemo(() => splitPinnedGroups(worktreeGroups, pinnedIds, (workspace) => workspace.workspace_id), [worktreeGroups, pinnedIds]);
  const visibleGroups = useMemo(() => filtered === null ? shownGroups : { pinned: filterWorkspaceGroups(shownGroups.pinned, filtered.workspaces), rest: filterWorkspaceGroups(shownGroups.rest, filtered.workspaces) }, [shownGroups, filtered]);
  const inSight = (group: WorkspaceGroup<WorkspaceInfo>): boolean => [group.workspace, ...group.children].some((member) => member.workspace_id === viewedWorkspaceId
    || (online && rollupStatus(roster.filter((pane) => pane.workspace_id === member.workspace_id).map((pane) => activity.status(machineId, pane))) === "blocked"));
  const drawnGroup = (group: WorkspaceGroup<WorkspaceInfo>): boolean => roster.some((pane) => pane.workspace_id === group.workspace.workspace_id);
  const worktreeIds = new Set(worktreeGroups.flatMap((group) => group.children.map((child) => child.workspace_id)));
  type Parts = { people: WorkspaceGroup<WorkspaceInfo>[]; background: WorkspaceGroup<WorkspaceInfo>[]; shown: WorkspaceGroup<WorkspaceInfo>[] };
  const parts = (groups: WorkspaceGroup<WorkspaceInfo>[]): Parts => {
    if (!backgroundApart) return { people: groups, background: [], shown: [] };
    const { people, background } = splitBackgroundGroups(groups, worktreeIds);
    const drawn = background.filter(drawnGroup);
    return { people, background: drawn, shown: backgroundFolded ? drawn.filter(inSight) : drawn };
  };
  const visibleParts = parts(visibleGroups.rest);
  const movableParts = parts(shownGroups.rest);
  const drawnRows = workspaceRows([...visibleGroups.pinned, ...visibleParts.people, ...visibleParts.shown], (group) => worktreesFolded(group.workspace.worktree?.repo_key ?? "", group.children), viewedWorkspaceId ?? null).join("\n");
  useEffect(() => publishWorkspaceRows(machineId, drawnRows === "" ? [] : drawnRows.split("\n")), [machineId, drawnRows]);
  const fixedIds = useMemo(() => new Set([...pinnedGroupIds(worktreeGroups, pinnedIds, (workspace) => workspace.workspace_id)].filter((id) => !pinnedIds.includes(id))), [worktreeGroups, pinnedIds]);
  const stillIds = new Set(backgroundFolded ? movableParts.background.flatMap((group) => [group.workspace, ...group.children].map((member) => member.workspace_id)) : []);
  const movableGroups = [...movableParts.people, ...backgroundFolded ? [] : movableParts.background].filter((group) => !fixedIds.has(group.workspace.workspace_id));
  const partOf = (group: WorkspaceGroup<WorkspaceInfo>): boolean => backgroundApart && isBackgroundWorkspace(group.workspace) && !worktreeIds.has(group.workspace.workspace_id);
  // a pin moves the row to the other list, so React draws it anew: the row that had the focus gets it back
  const refocusRow = useRef<string | null>(null);
  useLayoutEffect(() => {
    const id = refocusRow.current;
    if (id === null) return;
    refocusRow.current = null;
    workspaceRoot.current?.querySelector<HTMLElement>(`.workspace-group[data-workspace="${CSS.escape(id)}"] > .workspace-header .workspace-select`)?.focus({ preventScroll: true });
  }, [pins]);
  const togglePin = (state: MenuState): void => {
    const id = state.workspace.workspace_id;
    const back = state.previousFocus === undefined ? state.anchor : state.previousFocus;
    if (back?.closest(`.workspace-group[data-workspace="${CSS.escape(id)}"]`)) refocusRow.current = id;
    const live = new Set(snapshot?.workspaces.map((workspace) => workspace.workspace_id) ?? []);
    setSidebarPins(toggleSidebarPin(pruneWorkspacePins(pins, machineId, live), workspacePinKey(machineId, id)));
  };

  useLayoutEffect(() => {
    const id = revealOpenedWorkspace.current;
    if (!id) return;
    const row = [...(workspaceRoot.current?.querySelectorAll<HTMLElement>(".workspace-group") ?? [])].find((candidate) => candidate.dataset.workspace === id);
    const scroller = workspaceRoot.current?.closest<HTMLElement>(".machine-list");
    if (!row || !scroller || scroller.clientHeight === 0) return;
    const item = row.getBoundingClientRect();
    const panel = scroller.getBoundingClientRect();
    if (item.top < panel.top || item.bottom > panel.bottom) {
      scroller.scrollTop += (item.top + item.bottom - panel.top - panel.bottom) / 2;
    }
    revealOpenedWorkspace.current = null;
  }, [snapshot, selectedPaneId, branches]);

  const noteError = (message: string, workspaceId?: string, detail: string | null = null): void => setInlineError({ message, workspaceId, detail });

  const currentPane = (workspace: WorkspaceInfo, panes: PaneInfo[]): PaneInfo => {
    const pick = (id: string | null | undefined) => (id ? panes.find((pane) => pane.pane_id === id) : undefined);
    return pick(selectedPaneId)
      ?? pick(lastViewedPane("workspace", machineId, workspace.workspace_id))
      ?? pick(snapshot?.layouts?.find((layout) => layout.tab_id === workspace.active_tab_id)?.focused_pane_id)
      ?? panes.find((pane) => pane.focused)
      ?? panes[0]!;
  };

  const rowMark = (pane: PaneInfo, linked: boolean) => {
    const mark = paneMark(agentByPane.get(pane.pane_id));
    return (
      <span className="sidebar-mark" aria-hidden="true">
        {mark !== null ? <AgentMark agent={mark} size={18} /> : linked ? <GitBranch /> : <Terminal />}
      </span>
    );
  };
  const markName = (pane: PaneInfo): string => {
    const entry = agentByPane.get(pane.pane_id);
    return entry?.agentLabel ?? entry?.canonicalAgent ?? t("Shell");
  };
  const agentsTitle = (workspace: WorkspaceInfo): string | null => {
    const names = agentNames.get(workspace.workspace_id);
    return names ? t("Agents: {names}", { names: names.join(", ") }) : null;
  };
  // When a workspace row folds its sessions (Agents under workspaces, or the sidebar switch's Workspaces view), clicking
  // the row folds instead of selecting a pane, so every pane in that workspace is listed under it in tab/pane order:
  // its agents, and its shells beside them (#3884) — a shell-only workspace too, as a row with the terminal mark, so
  // what a workspace holds reads the same whatever runs in it.
  const workspaceWorkers = (workspace: WorkspaceInfo, workspacePanes: readonly PaneInfo[]): SidebarAgent[] => {
    if (!agentTree) return [];
    const workspaceAgents = agentRows.filter((entry) => entry.pane.workspace_id === workspace.workspace_id);
    const agents = filtered === null ? workspaceAgents : workspaceAgents.filter((entry) => filtered.panes.has(entry.pane.pane_id));
    const shells = workspacePanes.filter((candidate) => !agentByPane.has(candidate.pane_id) && (filtered === null || filtered.panes.has(candidate.pane_id)));
    if (shells.length === 0) return agents;
    const tabCount = snapshot?.tabs.length ?? 0;
    const paneCount = snapshot?.panes.length ?? 0;
    return [
      ...agents,
      ...shells.map((candidate): SidebarAgent => {
        const tab = tabById.get(candidate.tab_id);
        return {
          pane: candidate,
          workspace,
          tab: tab?.workspace_id === candidate.workspace_id ? tab : null,
          agent: null,
          canonicalAgent: null,
          agentLabel: null,
        };
      }),
    ].sort((left, right) =>
      (tabOrder.get(left.tab?.tab_id ?? "") ?? tabCount) - (tabOrder.get(right.tab?.tab_id ?? "") ?? tabCount)
      || (paneOrder.get(left.pane.pane_id) ?? paneCount) - (paneOrder.get(right.pane.pane_id) ?? paneCount),
    );
  };

  const closeMenu = useCallback(() => setMenu(null), []);
  // an agent row's menu under its workspace (Agents under workspaces): the tab items of the Agents list's menu
  const [agentMenu, setAgentMenu] = useState<AgentMenuState | null>(null);
  const closeAgentMenu = useCallback(() => setAgentMenu(null), []);
  useEffect(() => {
    if (agentMenu === null) return;
    if (online && agentMenu.anchor.isConnected && snapshot?.panes.some((pane) => pane.pane_id === agentMenu.paneId)) return;
    setAgentMenu(null);
  });
  const agentMenuItems = (state: AgentMenuState): RowMenuItem[] => {
    const pane = snapshot?.panes.find((candidate) => candidate.pane_id === state.paneId);
    if (!pane) return [];
    // Pastir: a marked row's menu acts for every marked row
    if (marked.has(pane.pane_id) && marked.size > 1) {
      const n = marked.size;
      return [
        ...(markedMoveTargets().length === 0 || watching ? [] : [{ id: "move-marked", label: t("Move {n} sessions to workspace…", { n }), icon: FolderInput, run: () => setAgentMenu({ ...state, workspaces: true }) }]),
        { id: "unmark", label: t("Clear selection"), icon: SquareDashed, run: () => sessionMarks.clear() },
        ...(watching ? [] : [{ id: "close-marked", label: t("Close {n} sessions", { n }), icon: X, danger: true, divider: true, run: closeMarked }]),
      ];
    }
    const target = { machineId, paneId: pane.pane_id };
    const tabLocked = snapshot?.panes.some((candidate) => candidate.tab_id === pane.tab_id && paneLocked(candidate.pane_id)) === true;
    const { renameTabOf, closeTabOf, closePaneOf } = actions;
    const own = agentOwnItems?.(pane.pane_id) ?? [];
    const tabPanes = snapshot?.panes.filter((candidate) => candidate.tab_id === pane.tab_id).length ?? 1;
    // Pastir: one pane of a split tab closes on its own, no question asked; a tab of one pane has Close tab for that
    const closePaneItem: RowMenuItem[] = closePaneOf && tabPanes > 1 && !watching && !paneLocked(pane.pane_id)
      ? [{ id: "close-pane", label: t("Close pane"), icon: X, danger: true, divider: true, run: () => closePaneOf(target) }] : [];
    return [...own, ...closePaneItem, ...agentTabMenuItems({
      // the menu closes before an item runs: the second level reopens it from the state it had, as the tab row's does
      move: agentMoveTargets(pane).length === 0 ? null : () => setAgentMenu({ ...state, workspaces: true }),
      newTab: () => {
        tally(() => usageCounters.paneUse("new_tab_by_menu", machineId));
        actions.openNewTab({ machineId, workspaceId: pane.workspace_id });
      },
      rename: renameTabOf === null || !renameOffered ? null : () => renameTabOf(target),
      close: closeTabOf === null || tabLocked ? null : () => closeTabOf(target),
      panes: tabPanes,
      watching,
      divided: own.length > 0 || closePaneItem.length > 0,
      t,
    })];
  };
  const agentMenuMoves = (state: AgentMenuState): RowMenuItem[] => {
    const pane = snapshot?.panes.find((candidate) => candidate.pane_id === state.paneId);
    if (pane !== undefined && marked.has(pane.pane_id) && marked.size > 1) {
      return agentTabMoveItems(markedMoveTargets(), (workspaceId) => { void dropSessions([...marked], workspaceId, null); });
    }
    return pane === undefined ? [] : agentTabMoveItems(agentMoveTargets(pane), (workspaceId) => {
      void actions.moveTabToWorkspace({ machineId, tabId: pane.tab_id, workspaceId, notice: true }).catch(() => undefined);
    });
  };
  // where an agent row's tab can move, as its tab row offers it: a one-pane tab, on a PC whose layout moves tabs
  const agentMoveTargets = (pane: PaneInfo): WorkspaceInfo[] => {
    if (snapshot === null || !moveOffered || snapshot.panes.filter((candidate) => candidate.tab_id === pane.tab_id).length !== 1) return [];
    return moveDestinations(snapshot.workspaces, pane, pane.workspace_id);
  };

  // Pastir: what the marked rows do together (lib/sessionMarks.ts); a locked pane stays out of a close, as its own menu leaves Close out
  const closeMarked = (): void => {
    const plan = closePlan(snapshot?.panes ?? [], new Set([...marked].filter((id) => !paneLocked(id))));
    sessionMarks.clear();
    actions.closeSessionsOf?.({ machineId, tabIds: plan.tabs, paneIds: plan.panes });
  };
  // the workspaces every marked tab can go to: one-pane tabs only, as herdr moves a tab as its one pane
  const markedMoveTargets = (): WorkspaceInfo[] => {
    if (snapshot === null || !moveOffered) return [];
    const panes = snapshot.panes.filter((pane) => marked.has(pane.pane_id));
    if (panes.some((pane) => snapshot.panes.filter((candidate) => candidate.tab_id === pane.tab_id).length !== 1)) return [];
    return snapshot.workspaces.filter((workspace) => panes.every((pane) => moveDestinations(snapshot.workspaces, pane, pane.workspace_id).some((entry) => entry.workspace_id === workspace.workspace_id)));
  };
  // rows dropped on a workspace row, or on a session row (`at`): the tabs of other workspaces move there, one by one,
  // and the tabs already there are put together before or after the row they landed on, in herdr's tab order
  const dropSessions = async (paneIds: readonly string[], workspaceId: string, at: { tabId: string; side: "before" | "after" } | null): Promise<void> => {
    if (snapshot === null) return;
    const tabs = markedTabs(snapshot.panes, new Set(paneIds));
    sessionMarks.clear();
    const here = tabs.filter((tabId) => tabById.get(tabId)?.workspace_id === workspaceId);
    const away = moveOffered ? tabs.filter((tabId) => !here.includes(tabId) && snapshot.panes.filter((pane) => pane.tab_id === tabId).length === 1) : [];
    for (const tabId of away) await actions.moveTabToWorkspace({ machineId, tabId, workspaceId, notice: true }).catch(() => undefined);
    if (at === null || here.length === 0 || !arrange) return;
    const order = snapshot.tabs.filter((tab) => tab.workspace_id === workspaceId).map((tab) => tab.tab_id);
    try {
      for (const move of reorderPlan(order, here, at.tabId, at.side)) await moveTab(move.tabId, move.insertIndex);
    } catch (reason: unknown) {
      const failure = userErrorMessage(reason);
      noteError(t("Reorder failed: {reason}", { reason: failure.message }), workspaceId, failure.detail);
    }
  };
  const sessionDropOk = (event: DragEvent<HTMLElement>): boolean => online && !watching && filtered === null && event.dataTransfer.types.includes(SESSIONS_DRAG_TYPE);
  // a session row as a drop target: the half of the row the pointer is in says before or after; a row being dragged takes nothing
  const rowDragHandlers = (tabId: string, workspaceId: string) => ({
    onDragOver: (event: DragEvent<HTMLElement>): void => {
      if (!sessionDropOk(event)) return;
      event.stopPropagation();
      if (!arrange || (draggedSessions.current !== null && markedTabs(snapshot?.panes ?? [], new Set(draggedSessions.current)).includes(tabId))) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "move";
      const box = event.currentTarget.getBoundingClientRect();
      const side: "before" | "after" = event.clientY < box.top + box.height / 2 ? "before" : "after";
      setRowDrop((current) => current?.tabId === tabId && current.side === side ? current : { tabId, side });
    },
    onDragLeave: (): void => setRowDrop((current) => current?.tabId === tabId ? null : current),
    onDrop: (event: DragEvent<HTMLElement>): void => {
      if (!sessionDropOk(event)) return;
      event.preventDefault();
      event.stopPropagation();
      const side = rowDrop?.tabId === tabId ? rowDrop.side : "after";
      setRowDrop(null);
      const drag = readSessionsDrag(event.dataTransfer.getData(SESSIONS_DRAG_TYPE));
      if (drag !== null && drag.machineId === machineId) void dropSessions(drag.paneIds, workspaceId, { tabId, side });
    },
  });
  // a drag lifts every marked row when it starts on one of them; on an unmarked row it drops the marks and lifts that row alone
  const beginSessionsDrag = (event: DragEvent<HTMLElement>, paneIds: readonly string[]): void => {
    const lifted = paneIds.some((id) => marked.has(id)) ? [...marked] : paneIds;
    if (lifted !== paneIds) { /* the marks go along */ } else if (marked.size > 0) sessionMarks.clear();
    event.dataTransfer.setData(SESSIONS_DRAG_TYPE, sessionsDragData({ machineId, paneIds: lifted }));
    draggedSessions.current = lifted;
  };
  const endSessionsDrag = (): void => { draggedSessions.current = null; setRowDrop(null); setSessionsOver(null); };

  // A close takes the workspace with it, so it asks first, as herdr's ui.confirm_close does.
  const leave = async (close: () => Promise<void>): Promise<void> => {
    await close();
    setConfirm(null);
    focusWorkspaceListToggle();
  };

  const menuItems = (state: MenuState): RowMenuItem[] => {
    const workspace = snapshot?.workspaces.find((candidate) => candidate.workspace_id === state.workspace.workspace_id) ?? state.workspace;
    const panes = snapshot?.panes.filter((pane) => pane.workspace_id === workspace.workspace_id) ?? [];
    const paneCount = Math.max(1, panes.length);
    // a worktree workspace: its checkout can be deleted; the repository's workspace: herdr closes
    // every workspace of the repository with it (any other one on the main checkout too, whatever
    // group it shows under here), and refuses without close_group
    const linked = workspace.worktree?.is_linked_worktree === true;
    const repoKey = workspace.worktree?.repo_key;
    const sameRepo = linked || repoKey === undefined ? [] : (snapshot?.workspaces.filter((candidate) => candidate.workspace_id !== workspace.workspace_id && candidate.worktree?.repo_key === repoKey) ?? []);
    const worktrees = sameRepo.filter((candidate) => candidate.worktree?.is_linked_worktree);
    const otherHeads = sameRepo.length > worktrees.length;
    // making or opening a worktree is a drive feature, and the dialog's checkout list is refused to a watching device
    const worktreeItems: RowMenuItem[] = (workspace.worktree || repositoryWorkspaces.has(workspace.workspace_id)) && !linked && !watching && worktreesOffered ? [
      { id: "new-worktree", label: t("New worktree"), icon: GitBranch, run: () => setWorktreeDialog({ mode: "create", workspace }) },
      { id: "open-worktree", label: t("Open worktree…"), icon: FolderOpen, run: () => setWorktreeDialog({ mode: "open", workspace }) },
    ] : [];
    const closes = [workspace.workspace_id, ...sameRepo.map((candidate) => candidate.workspace_id)];
    const scope = (group: boolean): CloseScope | undefined => closeScope(snapshot, workspace.workspace_id, group) ?? undefined;
    // a snapshot's row, which a herdr-core server draws with its checkout's git identity
    const drawnCheckout: HerdrWorkspaceWorktree | null | undefined = workspace.worktree;
    const confirmedCheckout = drawnCheckout
      ? { expected_checkout: drawnCheckout.checkout_path, ...(drawnCheckout.git_id ? { expected_git_id: drawnCheckout.git_id } : {}) } : {};
    const deleteItems: RowMenuItem[] = linked && worktreesOffered && !holdsLock([workspace.workspace_id]) ? [{
      id: "delete-worktree", label: t("Delete worktree checkout…"), icon: Trash2, danger: true,
      run: () => setConfirm({
        closes: scope(false),
        title: t("Delete the checkout of {name}?", { name: workspace.label }),
        body: t("The folder at {path} is deleted and the workspace closes. The branch stays.", { path: workspace.worktree?.checkout_path ?? "" }),
        action: t("Delete"),
        // the folder this question shows goes with the delete: a server whose workspace names another by now refuses it
        run: () => leave(async () => { await removeWorktree({ workspace_id: workspace.workspace_id, ...confirmedCheckout }); }),
        // git refuses a checkout with unsaved changes: the refusal shows, and the action becomes a forced one
        escalation: { label: t("Delete anyway"), code: "dirty_worktree_requires_force", run: () => leave(async () => { await removeWorktree({ workspace_id: workspace.workspace_id, force: true, ...confirmedCheckout }); }) },
      }),
    }] : [];
    const closeItem: RowMenuItem = { id: "close", label: t("Close workspace"), icon: X, danger: true, divider: true, run: () => setConfirm({
      closes: scope(sameRepo.length > 0),
      title: t("Close workspace {name}?", { name: workspace.label }),
      body: (worktrees.length > 0
        ? t(paneCount === 1
          ? (worktrees.length === 1 ? "{n} pane and {m} worktree workspace close with it; the agents in them stop, and the checkout stays." : "{n} pane and {m} worktree workspaces close with it; the agents in them stop, and the checkouts stay.")
          : (worktrees.length === 1 ? "{n} panes and {m} worktree workspace close with it; the agents in them stop, and the checkout stays." : "{n} panes and {m} worktree workspaces close with it; the agents in them stop, and the checkouts stay."), { n: paneCount, m: worktrees.length })
        : t(paneCount === 1 ? "{n} pane closes with it, and the agent in it stops." : "{n} panes close with it, and the agents in them stop.", { n: paneCount }))
        + (otherHeads ? ` ${t("The other workspaces open on this repository's main checkout close too.")}` : ""),
      run: () => leave(() => closeWorkspace(workspace.workspace_id, sameRepo.length > 0)),
    }) };
    // the fold the row's click works: its worktrees' while it draws them, else its agents' (a group pinned apart, or
    // one the filter keeps without its worktrees, draws none)
    const rowWorktrees = [...visibleGroups.pinned, ...visibleGroups.rest].find((group) => group.workspace.workspace_id === workspace.workspace_id)?.children ?? [];
    const repoFold = repoKey !== undefined && rowWorktrees.length > 0;
    const folded = repoFold && worktreesFolded(repoKey, rowWorktrees);
    const ownWorkers = workspaceWorkers(workspace, roster.filter((candidate) => candidate.workspace_id === workspace.workspace_id));
    const agentsAway = ownWorkers.length > 0 && agentsFolded(workspace.workspace_id, ownWorkers);
    const pinned = pinnedIds.includes(workspace.workspace_id);
    return [
      pinned
        ? { id: "unpin-workspace", label: t("Unpin workspace"), icon: PinOff, run: () => togglePin(state) }
        : { id: "pin-workspace", label: t("Pin workspace"), icon: Pin, run: () => togglePin(state) },
      // a tab is a drive action, so a watching device is not offered it
      ...(online && !watching ? [{ id: "new-tab", label: t("New tab with agent…"), icon: Bot, run: () => {
        if (agentTree) {
          if (repoFold) { if (folded || collapsedWorktrees.has(repoKey)) unfoldForNewAgent(workspace.workspace_id, repoKey); }
          else if (agentsAway || foldedAgents.has(workspace.workspace_id)) unfoldForNewAgent(workspace.workspace_id, undefined);
        }
        tally(() => usageCounters.paneUse("new_tab_by_menu", machineId));
        actions.openNewTab({ machineId, workspaceId: workspace.workspace_id });
      } }] : []),
      ...(!renameOffered || !renamesWorkspace(workspace.workspace_id) ? [] : [{ id: "rename-workspace", label: t("Rename workspace"), icon: Pencil, run: () => beginWorkspaceRename(workspace) }]),
      ...(historyOffered && !watching ? [{ id: "session-history", label: t("Earlier sessions…"), icon: History, run: () => actions.openSessionHistory({ machineId, workspaceId: workspace.workspace_id, agent: (panes.length > 0 ? currentPane(workspace, panes) : null)?.agent ?? null }) }] : []),
      ...(holdsLock(closes) ? [] : [{ ...closeItem, label: t(sameRepo.length > 0 ? "Close group" : "Close workspace"), divider: false }]),
      ...worktreeItems, ...deleteItems,
      ...(repoFold ? [{ id: "fold", label: t(folded ? "Expand" : "Collapse"), icon: folded ? ChevronRight : ChevronDown, run: () => toggleWorktrees(repoKey, folded) }] : []),
      ...(!repoFold && ownWorkers.length > 0 ? [{ id: "fold", label: t(agentsAway ? "Expand" : "Collapse"), icon: agentsAway ? ChevronRight : ChevronDown, run: () => toggleAgents(workspace.workspace_id, agentsAway) }] : []),
    ];
  };

  useEffect(() => {
    if (!menu) return;
    const alive = snapshot?.workspaces.some((workspace) => workspace.workspace_id === menu.workspace.workspace_id);
    if (alive && menu.anchor.isConnected) return;
    setMenu(null);
    focusWorkspaceListToggle();
  });
  const snapshotRef = useRef(snapshot);
  snapshotRef.current = snapshot;
  const editingRef = useRef({ workspace: editingWorkspaceId });
  editingRef.current = { workspace: editingWorkspaceId };
  const editorOpen = (): boolean => editingRef.current.workspace !== null;

  const beginWorkspaceRename = (workspace: WorkspaceInfo): void => {
    setEditingWorkspaceId(workspace.workspace_id);
    setWorkspaceLabel(workspace.label);
  };

  const saveWorkspaceRename = (workspaceId: string): void => {
    const typed = workspaceLabel;
    const label = typed.trim();
    // herdr would keep an empty name, and the row would show none: the editor stays open
    if (label === "") { noteError(t("A workspace needs a name."), workspaceId); return; }
    setEditingWorkspaceId(null);
    // a name herdr set longer than the field allows is not sent back to be refused
    if (label === snapshotRef.current?.workspaces.find((candidate) => candidate.workspace_id === workspaceId)?.label) return;
    void renameWorkspace(workspaceId, label).catch((reason: unknown) => {
      if (!editorOpen() && snapshotRef.current?.workspaces.some((candidate) => candidate.workspace_id === workspaceId)) {
        setEditingWorkspaceId(workspaceId);
        setWorkspaceLabel(typed);
      }
      const failure = userErrorMessage(reason);
      noteError(t("Rename failed: {reason}", { reason: failure.message }), workspaceId, failure.detail);
    });
  };

  const reorderWorkspaces = (next: string[]): void => {
    if (workspaceMoves(workspaceOrder, next).length === 0) return;
    reorder.reorder(machineId, workspaceOrder, next, (move) => moveWorkspace(move.workspaceId, move.insertIndex)).catch((reason: unknown) => {
      const failure = userErrorMessage(reason);
      noteError(t("Reorder failed: {reason}", { reason: failure.message }), undefined, failure.detail);
    });
  };

  const onDragStart = (event: DragEvent<HTMLElement>, workspaceId: string, paneId: string): void => {
    setDragWorkspaceId(workspaceId);
    event.dataTransfer.effectAllowed = "move";
    event.dataTransfer.setData("application/x-herdr-workspace", JSON.stringify({ machine_id: machineId, workspace_id: workspaceId }));
    event.dataTransfer.setData(PANE_DRAG_TYPE, paneDragData({ machineId, paneId }));
  };

  const onDrop = (event: DragEvent<HTMLElement>, targetWorkspaceId: string): void => {
    setSessionsOver(null);
    // a move waits until the filter is cleared, also one dragged in from another window; the Herdr app's order is its own
    if (filtered !== null) return;
    // Pastir: session rows dropped on a workspace row move their tabs into it (lib/sessionMarks.ts)
    if (event.dataTransfer.types.includes(SESSIONS_DRAG_TYPE)) {
      event.preventDefault();
      const drag = readSessionsDrag(event.dataTransfer.getData(SESSIONS_DRAG_TYPE));
      if (drag !== null && drag.machineId === machineId && online && !watching) void dropSessions(drag.paneIds, targetWorkspaceId, null);
      return;
    }
    if (!arrange) return;
    event.preventDefault();
    let payload: { machine_id?: string; workspace_id?: string };
    try { payload = JSON.parse(event.dataTransfer.getData("application/x-herdr-workspace")); } catch { return; }
    if (payload.machine_id !== machineId || typeof payload.workspace_id !== "string") return;
    const sourceId = dragWorkspaceId ?? payload.workspace_id;
    setDragWorkspaceId(null);
    dropVisible(sourceId, targetWorkspaceId);
  };

  // herdr moves only the workspace it is told to, so a group's worktrees
  // (a pinned one too) are moved with it (lib/workspaceOrder.ts).
  const groupIds = (group: (typeof worktreeGroups)[number]): string[] => {
    const whole = worktreeGroups.find((candidate) => candidate.workspace.workspace_id === group.workspace.workspace_id) ?? group;
    return [whole.workspace, ...whole.children].map((workspace) => workspace.workspace_id);
  };
  const moveOrder = (workspaceId: string, direction: -1 | 1): string[] | null => {
    const side = direction === 1 ? "after" : "before";
    const groupIndex = movableGroups.findIndex((group) => group.workspace.workspace_id === workspaceId);
    if (groupIndex >= 0) {
      const target = movableGroups[groupIndex + direction];
      return target && partOf(target) === partOf(movableGroups[groupIndex]!) ? placeBlock(workspaceOrder, groupIds(movableGroups[groupIndex]!), groupIds(target), side) : null;
    }
    const parent = movableGroups.find((group) => group.children.some((child) => child.workspace_id === workspaceId));
    if (!parent) return null;
    const sibling = parent.children[parent.children.findIndex((child) => child.workspace_id === workspaceId) + direction];
    return sibling ? placeBlock(workspaceOrder, [workspaceId], [sibling.workspace_id], side) : null;
  };
  const moveVisible = (workspaceId: string, direction: -1 | 1): void => {
    const pinnedIndex = shownGroups.pinned.findIndex((group) => group.workspace.workspace_id === workspaceId);
    if (pinnedIndex >= 0) {
      const target = shownGroups.pinned[pinnedIndex + direction];
      if (target) setSidebarPins(reorderWorkspacePins(currentSidebarPins(), machineId, workspaceId, target.workspace.workspace_id));
      return;
    }
    const next = moveOrder(workspaceId, direction);
    if (next !== null) reorderWorkspaces(next);
  };

  const pinnedDropTarget = (sourceId: string, targetId: string): WorkspaceGroup<WorkspaceInfo> | undefined =>
    pinnedIds.includes(sourceId) && sourceId !== targetId
      ? shownGroups.pinned.find((group) => group.workspace.workspace_id !== sourceId && (group.workspace.workspace_id === targetId || group.children.some((child) => child.workspace_id === targetId)))
      : undefined;
  const dropVisible = (sourceId: string, targetId: string): void => {
    const target = pinnedDropTarget(sourceId, targetId);
    if (target) {
      setSidebarPins(reorderWorkspacePins(currentSidebarPins(), machineId, sourceId, target.workspace.workspace_id));
      return;
    }
    const next = dropOrder(sourceId, targetId);
    if (next !== null) reorderWorkspaces(next);
  };

  const dropOrder = (sourceId: string, targetId: string): string[] | null => {
    const sourceGroup = movableGroups.find((group) => group.workspace.workspace_id === sourceId);
    if (sourceGroup) {
      const targetGroup = movableGroups.find((group) => group.workspace.workspace_id === targetId || group.children.some((child) => child.workspace_id === targetId));
      if (!targetGroup || targetGroup === sourceGroup || partOf(targetGroup) !== partOf(sourceGroup)) return null;
      const movingDown = workspaceOrder.indexOf(sourceId) < workspaceOrder.indexOf(targetGroup.workspace.workspace_id);
      return placeBlock(workspaceOrder, groupIds(sourceGroup), groupIds(targetGroup), movingDown ? "after" : "before");
    }
    const parent = movableGroups.find((group) => group.children.some((child) => child.workspace_id === sourceId));
    if (!parent || sourceId === targetId || !parent.children.some((child) => child.workspace_id === targetId)) return null;
    const movingDown = workspaceOrder.indexOf(sourceId) < workspaceOrder.indexOf(targetId);
    return placeBlock(workspaceOrder, [sourceId], [targetId], movingDown ? "after" : "before");
  };

  const touchHandlers = useRef<Parameters<typeof watchTouchReorder>[1] | null>(null);
  touchHandlers.current = {
    canLift: (id) => editingWorkspaceId !== id && !fixedIds.has(id) && !stillIds.has(id) && filtered === null && arrange,
    onLift: (id) => { setMenu(null); setTouchDrag({ source: id, over: id }); },
    onOver: (id) => setTouchDrag((current) => current && { ...current, over: id }),
    onDrop: (id, target) => {
      setTouchDrag(null);
      if (target !== null && target !== id) dropVisible(id, target);
    },
    onCancel: () => setTouchDrag(null),
  };
  useEffect(() => {
    const root = workspaceRoot.current;
    if (!root) return;
    return watchTouchReorder(root, {
      canLift: (id) => touchHandlers.current?.canLift(id) ?? false,
      onLift: (id) => touchHandlers.current?.onLift(id),
      onOver: (id) => touchHandlers.current?.onOver(id),
      onDrop: (id, target) => touchHandlers.current?.onDrop(id, target),
      onCancel: () => touchHandlers.current?.onCancel(),
    });
  }, []);

  const dropMark = ((): { id: string; side: "before" | "after"; children: boolean } | null => {
    if (!touchDrag?.over || touchDrag.over === touchDrag.source) return null;
    const pinnedTarget = pinnedDropTarget(touchDrag.source, touchDrag.over);
    if (pinnedTarget) {
      const down = pinnedIds.indexOf(touchDrag.source) < pinnedIds.indexOf(pinnedTarget.workspace.workspace_id);
      return { id: pinnedTarget.workspace.workspace_id, side: down ? "after" : "before", children: down && pinnedTarget.children.length > 0 };
    }
    if (dropOrder(touchDrag.source, touchDrag.over) === null) return null;
    const down = workspaceOrder.indexOf(touchDrag.source) < workspaceOrder.indexOf(touchDrag.over);
    const sourceGroup = movableGroups.some((group) => group.workspace.workspace_id === touchDrag.source);
    const targetGroup = sourceGroup ? movableGroups.find((group) => group.workspace.workspace_id === touchDrag.over || group.children.some((child) => child.workspace_id === touchDrag.over)) : undefined;
    if (targetGroup) {
      const groupDown = workspaceOrder.indexOf(touchDrag.source) < workspaceOrder.indexOf(targetGroup.workspace.workspace_id);
      return { id: targetGroup.workspace.workspace_id, side: groupDown ? "after" : "before", children: groupDown && targetGroup.children.length > 0 };
    }
    return { id: touchDrag.over, side: down ? "after" : "before", children: false };
  })();

  const onRowKeyDown = (event: KeyboardEvent<HTMLDivElement>, workspaceId: string): void => {
    if (filtered !== null || !arrange || !event.altKey || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    moveVisible(workspaceId, event.key === "ArrowUp" ? -1 : 1);
  };

  const renderAgentRow = (entry: SidebarAgent, inSplit = false, depth = 2) => {
    const { pane, agent } = entry;
    const isAgent = agentByPane.has(pane.pane_id);
    const selected = pane.pane_id === selectedPaneId;
    const title = pane.label?.trim() || agent?.title?.trim() || pane.title?.trim() || displayPaneTitle(pane);
    // under a split row the tab is the row above: a pane there names only itself
    const tabName = inSplit ? null : agentTabName(entry.tab, snapshot?.tabs.filter((tab) => tab.workspace_id === pane.workspace_id) ?? [], t);
    const name = agent?.name?.trim() || null;
    const place = [...new Set([name, tabName])].filter((part): part is string => part !== null && part !== title).join(" · ") || null;
    const kind = isAgent ? (entry.agentLabel ?? entry.canonicalAgent) : t("Shell");
    const mark = paneMark(agentByPane.get(pane.pane_id));
    const worked = isAgent && settings.sidebarWorked ? workedLabel(workedMs(pane, minuteNow)) : null;
    const context = filtered !== null && !filtered.matchedPanes.has(pane.pane_id);
    const agentMenuOpen = agentMenu?.paneId === pane.pane_id;
    const toggleAgentMenu = (anchor: HTMLElement, point?: { x: number; y: number }, previousFocus?: HTMLElement | null): void =>
      setAgentMenu(agentMenuOpen ? null : { anchor, point, previousFocus, paneId: pane.pane_id, title, place });
    const treeId = `pane:${machineId}:${pane.pane_id}`;
    const peekTarget = (row: HTMLElement): SessionPeekTarget => {
      const { top, right, bottom } = row.getBoundingClientRect();
      return { machineId, pane, title, kind, place, branch: branches.get(pane.workspace_id)?.branch ?? null, mark, status: activity.status(machineId, pane), anchor: { top, right, bottom } };
    };
    // the keyboard's peek: Space on the row, or Shift and its letter, opens the card; the same again closes it
    if (treeNav.on && online) treeNav.peekers.set(treeId, (row) => {
      if (peek?.pane.pane_id === pane.pane_id) { endPeek(); return; }
      if (peekTimer.current !== null) clearTimeout(peekTimer.current);
      peekTimer.current = null;
      setPeek(peekTarget(row));
      setPeekByKey(true);
    });
    const isMarked = marked.has(pane.pane_id);
    return <li key={pane.pane_id} className={`workspace-agent${selected ? " is-selected" : ""}${isMarked ? " is-marked" : ""}${context ? " is-filter-context" : ""}`} data-agent-pane={pane.pane_id}
      data-drop={!inSplit && rowDrop?.tabId === pane.tab_id ? rowDrop.side : undefined}
      onMouseDownCapture={(event) => { if (online && (event.button === 2 || (event.button === 0 && (event.ctrlKey || event.metaKey || event.shiftKey)))) event.preventDefault(); }}
      onContextMenu={online ? (event) => onRowContextMenu(event, toggleAgentMenu) : undefined}
      {...(inSplit ? {} : rowDragHandlers(pane.tab_id, pane.workspace_id))}>
      <button type="button" className="workspace-agent-select" disabled={!online} aria-current={selected ? "true" : undefined}
        data-tree-row="pane" data-tree-id={treeId} data-tree-name={title} data-tree-depth={depth} data-tree-pane={pane.pane_id}
        title={peekOn ? undefined : [...new Set([title, kind, name, tabName, pane.cwd].filter(Boolean))].join(" — ")}
        draggable={online && !coarsePointer}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(PANE_DRAG_TYPE, paneDragData({ machineId, paneId: pane.pane_id }));
          beginSessionsDrag(event, [pane.pane_id]);
        }}
        onDragEnd={endSessionsDrag}
        onPointerDown={(event) => { endPeek(); if (event.button === 0 && !event.ctrlKey && !event.metaKey && !selected && pane.agent != null) pressPane?.(machineId, pane.pane_id); }}
        onPointerEnter={peekOn ? (event) => {
          if (event.pointerType !== "mouse") return;
          const row = event.currentTarget;
          if (peekTimer.current !== null) clearTimeout(peekTimer.current);
          peekTimer.current = setTimeout(() => {
            peekTimer.current = null;
            if (!row.isConnected) return;
            setPeek(peekTarget(row));
          }, PEEK_DELAY_MS);
        } : undefined}
        onPointerLeave={peekOn ? endPeek : undefined}
        onClick={(event) => {
          if (multiKey(event) || event.shiftKey) { markRows([pane.pane_id], event.shiftKey && !multiKey(event)); return; }
          plainClick(pane.pane_id);
          actions.selectPane(pane.pane_id);
        }}
      >
        <span className="sidebar-mark" aria-hidden="true">{mark !== null ? <AgentMark agent={mark} size={18} /> : <Terminal />}</span>
        <TreeKey id={treeId} />
        {kind && kind !== title && <span className="visually-hidden">{kind}: </span>}
        <span className="workspace-agent-title"><TreeLabel id={treeId} text={title} /></span>
        {place && <span className="workspace-agent-place">{place}</span>}
        {context && selected && <span className="sidebar-filter-note">{t("Selected")}</span>}
        {/* the counts give way before the title in a narrow sidebar: cut at the row's trailing cell, never over it */}
        <span className="workspace-agent-badges">
          <BackgroundBadge count={online ? pane.background_tasks : 0} />
          <PlanBadge plan={online ? pane.plan : undefined} />
          <ContextBadge context={online && settings.sidebarContext ? pane.context : undefined} />
        </span>
        {isAgent && online && settings.sidebarWorked && worked !== null && <span className="workspace-agent-worked" title={peekOn ? undefined : t("Worked {duration}", { duration: worked })}>{worked}</span>}
        {/* a shell wears the mark only while a command holds it (server/shell-busy.ts): at rest it says nothing, as before */}
        <span className="sidebar-pane-meta">{online && pane.restore_error ? <RestoreErrorBadge reason={pane.restore_error} /> : isAgent || (online && activity.status(machineId, pane) === "working") ? <StatusBadge compact status={online ? activity.status(machineId, pane) : undefined} /> : null}</span>
      </button>
      {online && <div className="workspace-agent-actions">
        <button type="button" className="sidebar-row-action row-menu-toggle" aria-label={t("More for {title}", { title })} aria-haspopup={sheet ? "dialog" : "menu"} aria-expanded={agentMenuOpen} onClick={(event) => toggleAgentMenu(event.currentTarget)}>
          <Ellipsis aria-hidden="true" />
        </button>
      </div>}
    </li>;
  };

  /**
   * A tab shown side by side (two or more panes) is one row, named as the tab is, with its panes under it: the
   * split is the session, the panes are what runs in it. A one-pane tab is its pane's row alone.
   */
  const renderSplitRow = (tabId: string, group: readonly SidebarAgent[], depth: number) => {
    const tab = tabById.get(tabId);
    const workspaceId = group[0]!.pane.workspace_id;
    const workspaceTabs = snapshot?.tabs.filter((candidate) => candidate.workspace_id === workspaceId) ?? [];
    const place = tab ? workspaceTabs.findIndex((candidate) => candidate.tab_id === tab.tab_id) + 1 || tab.number : 0;
    const name = tab ? tabLabel(tab, t, place) : t("Split tab");
    const selectedIn = group.some((entry) => entry.pane.pane_id === selectedPaneId);
    const lead = group.find((entry) => entry.pane.pane_id === selectedPaneId) ?? group.find((entry) => entry.pane.focused) ?? group[0]!;
    const agentsIn = group.filter((entry) => agentByPane.has(entry.pane.pane_id));
    const label = t("{name}: {count} panes side by side", { name, count: group.length });
    const treeId = `tab:${machineId}:${tabId}`;
    const groupIds = group.map((entry) => entry.pane.pane_id);
    const groupMarked = groupIds.every((id) => marked.has(id));
    return <li key={`split:${tabId}`} className={`workspace-session${selectedIn ? " has-selected-agent" : ""}${groupMarked ? " is-marked" : ""}`} data-session-tab={tabId}
      data-drop={rowDrop?.tabId === tabId ? rowDrop.side : undefined}
      onMouseDownCapture={(event) => { if (online && event.button === 0 && (event.ctrlKey || event.metaKey || event.shiftKey)) event.preventDefault(); }}
      {...rowDragHandlers(tabId, workspaceId)}>
      <button type="button" className="workspace-session-select" disabled={!online} title={[label, ...group.map((entry) => displayPaneTitle(entry.pane))].join(" — ")}
        onClick={(event) => {
          if (multiKey(event) || event.shiftKey) { markRows(groupIds, event.shiftKey && !multiKey(event)); return; }
          plainClick(lead.pane.pane_id);
          actions.selectPane(lead.pane.pane_id);
        }}
        draggable={online && !coarsePointer}
        onDragStart={(event) => {
          event.dataTransfer.effectAllowed = "move";
          event.dataTransfer.setData(PANE_DRAG_TYPE, paneDragData({ machineId, paneId: lead.pane.pane_id }));
          beginSessionsDrag(event, groupIds);
        }}
        onDragEnd={endSessionsDrag}
        data-tree-row="session" data-tree-id={treeId} data-tree-name={name} data-tree-depth={depth} data-tree-pane={lead.pane.pane_id}>
        <span className="sidebar-mark" aria-hidden="true"><SquareSplitHorizontal /></span>
        <TreeKey id={treeId} />
        <span className="visually-hidden">{t("Split tab")}: </span>
        <span className="workspace-session-title"><TreeLabel id={treeId} text={name} /></span>
        <span className="workspace-session-count" aria-hidden="true">{group.length}</span>
        <span className="sidebar-pane-meta">{agentsIn.length > 0 ? <StatusBadge compact status={online ? rollupStatus(agentsIn.map((entry) => activity.status(machineId, entry.pane))) : undefined} /> : null}</span>
      </button>
      <ul className="workspace-agents workspace-session-panes" aria-label={t("Panes in {name}", { name })}>{group.map((entry) => renderAgentRow(entry, true, depth + 1))}</ul>
    </li>;
  };

  // the session rows of a workspace, in tab then pane order: a tab with one pane is that pane's row, a split tab one row with its panes under it
  const renderSessionRows = (workers: readonly SidebarAgent[], depth: number): ReactNode[] => {
    const rows: ReactNode[] = [];
    for (let start = 0; start < workers.length;) {
      const tabId = workers[start]!.pane.tab_id;
      let end = start;
      while (end < workers.length && workers[end]!.pane.tab_id === tabId) end++;
      const group = workers.slice(start, end);
      rows.push(group.length === 1 ? renderAgentRow(group[0]!, false, depth) : renderSplitRow(tabId, group, depth));
      start = end;
    }
    return rows;
  };

  /**
   * The branch a top-level workspace's sessions hang under, when its checkout's branch is known: a repository's
   * main checkout, or a plain folder that is a git checkout, reads workspace → branch → sessions, as a repository's
   * linked worktrees read workspace → worktree → sessions. A worktree row is that middle level itself, and a folder
   * whose branch is not known (not git, not read yet, or a watching device, which the PC refuses the listing) has none.
   */
  const checkoutName = (nested: boolean, branchTitle: string | null): string | null => agentTree && !nested ? branchTitle : null;

  const renderSessions = (workspace: WorkspaceInfo, rowTitle: string, workers: readonly SidebarAgent[], hasShellWorkers: boolean, more: boolean, checkout: string | null, depth: number) => {
    const list = <ul className="workspace-agents" aria-label={hasShellWorkers ? t("Panes in {name}", { name: rowTitle }) : t("Agents in {name}", { name: rowTitle })} data-more={more && checkout === null ? "" : undefined}>{renderSessionRows(workers, checkout === null ? depth + 1 : depth + 2)}</ul>;
    if (checkout === null) return list;
    const selectedIn = workers.some((entry) => entry.pane.pane_id === selectedPaneId);
    const lead = currentPane(workspace, workers.map((entry) => entry.pane));
    const treeId = `co:${machineId}:${workspace.workspace_id}`;
    return <ul className="workspace-checkouts" data-more={more ? "" : undefined}>
      <li className={`workspace-checkout${selectedIn ? " has-selected-agent" : ""}`} data-checkout={workspace.workspace_id}>
        <button type="button" className="workspace-checkout-select" disabled={!online} title={t("Branch {name}", { name: checkout })} onClick={() => actions.selectPane(lead.pane_id)}
          data-tree-row="checkout" data-tree-id={treeId} data-tree-name={checkout} data-tree-depth={depth + 1} data-tree-pane={lead.pane_id}>
          <span className="sidebar-mark" aria-hidden="true"><GitBranch /></span>
          <TreeKey id={treeId} />
          <span className="visually-hidden">{t("Branch")}: </span>
          <span className="workspace-checkout-title"><TreeLabel id={treeId} text={checkout} /></span>
        </button>
        {list}
      </li>
    </ul>;
  };

  const renderWorkspaceRow = (workspace: WorkspaceInfo, children: WorkspaceInfo[] = [], nested = false, drop?: "before" | "after") => {
    const panes = roster.filter((pane) => pane.workspace_id === workspace.workspace_id);
    if (panes.length === 0) return null;
    const pane = currentPane(workspace, panes);
    const allWorkers = workspaceWorkers(workspace, panes);
    const selected = panes.some((candidate) => candidate.pane_id === selectedPaneId);
    const repoKey = workspace.worktree?.repo_key;
    const linked = workspace.worktree?.is_linked_worktree === true;
    const branch = branches.get(workspace.workspace_id);
    const branchTitle = branch?.branch ?? (branch?.isDetached ? t("Detached HEAD") : null);
    // the row says the workspace's name, the one its owner gave it or herdr made from the branch
    const rowTitle = workspace.label;
    const secondaryBranch = linked && branchTitle && workspace.label !== branchTitle && workspace.label !== worktreeLabel(branchTitle) ? branchTitle : null;
    // the compact rows (the default), as herdr-app's Spaces list: one line, the name without herdr's worktree prefix and
    // hash, and a branch other than the default one dim at its end, unless it only repeats the name
    const compact = !twoLine;
    // only a worktree herdr opened has a name it made: a name the user chose is drawn whole
    const shownTitle = compact && linked ? compactWorktreeName(rowTitle) : rowTitle;
    const tailBranch = compact ? compactBranch(branchTitle) : null;
    // the branch row drawn under this one (renderSessions) says the branch: the tail would only repeat it
    const checkout = checkoutName(nested, branchTitle);
    const branchTail = checkout === null && tailBranch !== null && branchTitle !== null && !sameName(branchTitle, rowTitle) && tailBranch !== worktreeLabel(shownTitle) ? tailBranch : null;
    const branchNote = branchTitle && branchTitle !== workspace.label ? branchTitle : null;
    const paths = [...new Set([workspace.worktree?.checkout_path, pane.cwd].filter((path): path is string => Boolean(path)))];
    const context = filtered !== null && !filtered.matchedWorkspaces.has(workspace.workspace_id);
    const collapsed = children.length > 0 && repoKey !== undefined && worktreesFolded(repoKey, children);
    const repoFold = children.length > 0 && repoKey !== undefined;
    const foldable = allWorkers.length > 0;
    const agentsAway = foldable && (repoFold
      ? collapsed && (filtered === null || filterFolds.has(repoKey) || !allWorkers.some((entry) => filtered.matchedPanes.has(entry.pane.pane_id)))
      : agentsFolded(workspace.workspace_id, allWorkers));
    const workers = agentsAway ? [] : allWorkers;
    // only drop the workspace header's selection fill when the selected child row is actually drawn under it (#3884)
    const workerSelected = workers.some((entry) => entry.pane.pane_id === selectedPaneId);
    const hasShellWorkers = workers.some((entry) => !agentByPane.has(entry.pane.pane_id));
    const toggleFold = (): void => { if (repoFold) toggleWorktrees(repoKey, collapsed); else toggleAgents(workspace.workspace_id, agentsAway); };
    // a folded group's parent stands for its worktrees too, as herdr's collapsed parent does:
    // a checkout that waits or has finished must not hide behind the fold
    const statusPanes = collapsed ? [...panes, ...children.flatMap((child) => roster.filter((candidate) => candidate.workspace_id === child.workspace_id))] : panes;
    // Two lines lead with the workspace's name, as herdr's sidebar does, and say under it what the pane it opens is on;
    // a shell's "~" (its home folder) names nothing, nor does the pane id a pane without a title falls back to
    const shownPaneTitle = displayPaneTitle(pane);
    const saysPane = shownPaneTitle !== pane.pane_id && (Boolean(pane.label?.trim()) || !isHomeTitle(shownPaneTitle));
    const place = twoLine ? unsaidLine(rowTitle, [saysPane ? shownPaneTitle : null, secondaryBranch, pane.cwd ? folderName(pane.cwd) : null]) : null;
    const foldedCount = (collapsed ? children.filter((child) => !roster.some((candidate) => candidate.workspace_id === child.workspace_id && candidate.pane_id === selectedPaneId)).length : 0)
      + (agentsAway ? allWorkers.length : 0);
    const editingWorkspace = editingWorkspaceId === workspace.workspace_id;
    // a row that cannot move still drags its pane into half of the pane area; on herdr-core only the move is off
    const placed = fixedIds.has(workspace.workspace_id) || stillIds.has(workspace.workspace_id) || filtered !== null;
    const fixed = placed || !arrange;
    const filterNote = context && selected ? <span className="sidebar-filter-note">{t("Selected")}</span> : null;
    const menuOpen = menu?.workspace.workspace_id === workspace.workspace_id;
    const contentsId = `${rosterId}-worktrees-${encodeURIComponent(workspace.workspace_id)}`;
    const unfolded = children.length > 0 && repoKey !== undefined && !collapsed;
    const face = <WorkspaceFavicon root={workspace.worktree?.checkout_path ?? pane.cwd ?? null} fallback={<span className="sidebar-mark workspace-folder" aria-hidden="true">{unfolded ? <FolderOpen /> : <Folder />}</span>} />;
    const toggleMenu = (anchor: HTMLElement, point?: { x: number; y: number }, previousFocus?: HTMLElement | null): void => setMenu(menuOpen ? null : { anchor, point, previousFocus, workspace, title: rowTitle, place: [branchNote, ...paths].filter(Boolean).join(" · ") || workspace.label });
    const tabDrop = online && !watching && (tabDropWorkspaceId === workspace.workspace_id || sessionsOver === workspace.workspace_id);
    const treeDepth = nested ? 2 : 1;
    const treeId = `ws:${machineId}:${workspace.workspace_id}`;
    return <li
      className={`workspace workspace-group pane-item${selected ? " is-selected" : ""}${workerSelected ? " has-selected-agent" : ""}${collapsed ? " is-collapsed" : ""}${context ? " is-filter-context" : ""}${dragWorkspaceId === workspace.workspace_id ? " is-dragging" : ""}${touchDrag?.source === workspace.workspace_id ? " is-lifted" : ""}${tabDrop ? " is-tab-drop" : ""}`}
      key={workspace.workspace_id}
      data-workspace={workspace.workspace_id}
      data-branch={branchTitle ?? undefined}
      data-drop={drop}
      onDragOver={(event) => {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
        if (event.dataTransfer.types.includes(SESSIONS_DRAG_TYPE)) setSessionsOver(workspace.workspace_id);
      }}
      onDragLeave={() => setSessionsOver((current) => current === workspace.workspace_id ? null : current)}
      onDrop={(event) => onDrop(event, workspace.workspace_id)}
    >
      <div className="workspace-header"
        onMouseDownCapture={(event) => { if ((event.button === 2 || (event.button === 0 && event.ctrlKey)) && !(event.target as HTMLElement).closest("input")) event.preventDefault(); }}
        onContextMenu={(event) => onRowContextMenu(event, toggleMenu)}>
        {/* a workspace leads with its own face, the project's icon or else a folder; when linked
            worktrees sit under it, that face is also the fold, and turns to an open or closed folder under a pointer */}
        {nested ? null : children.length > 0 && repoKey !== undefined ? <button
          type="button"
          className="sidebar-row-action workspace-toggle"
          aria-label={collapsed ? t("Expand worktrees of {name}", { name: workspace.label }) : t("Collapse worktrees of {name}", { name: workspace.label })}
          title={collapsed ? t("Expand worktrees of {name}", { name: workspace.label }) : t("Collapse worktrees of {name}", { name: workspace.label })}
          aria-expanded={!collapsed}
          aria-controls={contentsId}
          onClick={() => toggleWorktrees(repoKey, collapsed)}
        >{face}<span className="workspace-toggle-fold" aria-hidden="true">{collapsed ? <Folder /> : <FolderOpen />}</span></button> : face}
        <div
          className="pane-select workspace-select"
          role="button"
          tabIndex={0}
          draggable={!coarsePointer && !editingWorkspace && !placed}
          onDragStart={(event) => { if (!editingWorkspace) onDragStart(event, workspace.workspace_id, pane.pane_id); }}
          onDragEnd={() => setDragWorkspaceId(null)}
          aria-keyshortcuts={fixed ? undefined : "Alt+ArrowUp Alt+ArrowDown"}
          aria-description={fixed ? undefined : `${t("Reorder workspace {name}", { name: workspace.label })} · ${t("Drag to reorder · Alt+↑/↓")}`}
          data-pane={pane.pane_id}
          data-tree-row="workspace" data-tree-id={treeId} data-tree-name={rowTitle} data-tree-depth={treeDepth} data-tree-pane={pane.pane_id}
          aria-current={selected ? "true" : undefined}
          aria-expanded={foldable ? !agentsAway : undefined}
          title={[`${pane.pane_id} — ${rowTitle}`, branchNote, ...paths, paneTitle(pane), agentsTitle(workspace)].filter(Boolean).join(" — ")}
          onPointerDown={(event) => { if (!foldable && event.button === 0 && !event.ctrlKey && !selected && pane.agent != null) pressPane?.(machineId, pane.pane_id); }}
          onClick={() => { if (foldable) toggleFold(); else actions.selectPane(pane.pane_id); }}
          onKeyDown={(event) => {
            onRowKeyDown(event, workspace.workspace_id);
            if (event.defaultPrevented) return;
            if (foldable && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
              // with the keyboard in the tree (TreeNav.tsx) a key the fold has no use for is the shell's: → steps into
              // the open row, ← steps out of the folded one
              if (treeNav.on && (event.key === "ArrowLeft") === agentsAway) return;
              event.preventDefault();
              // judged by what the row says (its agents shown or not): under a filter a folded repository can show its
              // agents, and then ArrowLeft folds them away again rather than opening the worktrees
              if ((event.key === "ArrowLeft") === agentsAway) return;
              if (repoFold) toggleWorktrees(repoKey, event.key === "ArrowRight");
              else toggleFold();
              return;
            }
            if (event.key !== "Enter" && event.key !== " ") return;
            // with the keyboard in the tree (TreeNav.tsx) Enter opens the row, folded or not, and Space peeks: the shell's
            if (treeNav.on) return;
            event.preventDefault();
            if (foldable) toggleFold(); else actions.selectPane(pane.pane_id);
          }}
        >
          {/* a compact top-level row keeps its face alone; a worktree, which has none, keeps its mark */}
          {(!compact || nested) && rowMark(pane, workspace.worktree?.is_linked_worktree === true)}
          <TreeKey id={treeId} />
          {editingWorkspace ? <input
            className="input workspace-rename-input"
            aria-label={t("Workspace name")}
            autoFocus
            maxLength={MAX_LABEL_CHARS}
            value={workspaceLabel}
            onClick={(event) => event.stopPropagation()}
            onChange={(event) => setWorkspaceLabel(event.target.value)}
            onBlur={() => setEditingWorkspaceId(null)}
            onKeyDown={(event) => {
              event.stopPropagation();
              if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
              if (event.key === "Enter") saveWorkspaceRename(workspace.workspace_id);
              if (event.key === "Escape") setEditingWorkspaceId(null);
            }}
          /> : place !== null ? <span className="workspace-copy is-two-line">
            <span className="workspace-line">
              <span className="workspace-name"><TreeLabel id={treeId} text={rowTitle} /></span>
              {foldedCount > 0 && <span className="workspace-fold-count" aria-hidden="true">+{foldedCount}</span>}
              {filterNote}
            </span>
            {place && <span className="workspace-place">{place}</span>}
          </span> : <span className="workspace-copy">
            <span className="workspace-name"><TreeLabel id={treeId} text={shownTitle} /></span>
            {!compact && secondaryBranch && <span className="worktree-workspace-label">{secondaryBranch}</span>}
            {branchTail && <span className="workspace-branch-tail">{branchTail}</span>}
            {foldedCount > 0 && <span className="workspace-fold-count" aria-hidden="true">+{foldedCount}</span>}
            {filterNote}
          </span>}
          <span className="sidebar-pane-meta">
            <span className="visually-hidden">{markName(pane)}</span>
            {online && pane.restore_error ? <RestoreErrorBadge reason={pane.restore_error} /> : <StatusBadge compact status={online ? rollupStatus(statusPanes.map((candidate) => activity.status(machineId, candidate))) : undefined} />}
          </span>
        </div>
        <div className="workspace-actions">
          <button type="button" className="sidebar-row-action row-menu-toggle" aria-label={t("More for {title}", { title: rowTitle })} aria-haspopup={sheet ? "dialog" : "menu"} aria-expanded={menuOpen} onClick={(event) => toggleMenu(event.currentTarget)}>
            <Ellipsis aria-hidden="true" />
          </button>
        </div>
      </div>
      {inlineError?.workspaceId === workspace.workspace_id && <p className="sidebar-inline-error" role="alert">{inlineError.message}{inlineError.detail !== null && <><br /><code>{inlineError.detail}</code></>}</p>}
      {/* the worktrees drawn under it go on from the same branch: the last agent is a tee, not an elbow */}
      {workers.length > 0 && renderSessions(workspace, rowTitle, workers, hasShellWorkers, children.some((child) => !collapsed || roster.some((candidate) => candidate.workspace_id === child.workspace_id && candidate.pane_id === selectedPaneId)), checkout, treeDepth)}
    </li>;
  };

  const renderGroup = ({ workspace, children }: WorkspaceGroup<WorkspaceInfo>) => {
    const selectedIn = (child: WorkspaceInfo): boolean => roster.some((pane) => pane.workspace_id === child.workspace_id && pane.pane_id === selectedPaneId);
    const folded = worktreesFolded(workspace.worktree?.repo_key ?? "", children);
    const shownChildren = children.filter((child) => !folded || selectedIn(child));
    const childrenHidden = shownChildren.length === 0;
    const afterChildren = dropMark?.id === workspace.workspace_id && dropMark.children;
    return <Fragment key={workspace.workspace_id}>
      {renderWorkspaceRow(workspace, children, false, dropMark?.id === workspace.workspace_id && (!dropMark.children || childrenHidden) ? dropMark.side : undefined)}
      {children.length > 0 && <li
        className="worktree-children"
        id={`${rosterId}-worktrees-${encodeURIComponent(workspace.workspace_id)}`}
        hidden={childrenHidden}
        data-drop={afterChildren && !childrenHidden ? "after" : undefined}
      ><ul className="workspace-list">
        {shownChildren.map((child) => renderWorkspaceRow(child, [], true, dropMark?.id === child.workspace_id ? dropMark.side : undefined))}
      </ul></li>}
    </Fragment>;
  };

  return (
    <div className={`machine-workspaces${twoLine ? " is-two-line" : ""}`} data-machine={online && !watching ? machineId : undefined} data-tree-machine={machineId} ref={workspaceRoot}>
      <nav className="sidebar-list" aria-label={t("Herdr workspaces")} onKeyDown={(event) => { if (event.key === "Escape" && marked.size > 0) sessionMarks.clear(); }}>
        <>
          <p className={loadingWords === null ? "visually-hidden" : "tree-state"} role="status">{loadingWords}</p>
          {snapshot && snapshot.workspaces.length === 0 && (
            <div className="tree-state-empty">
              <p className="tree-state" role="status">{t("No workspaces yet")}</p>
              <button type="button" className="btn" onClick={() => { tally(() => actions.counted?.("new_workspace", "button")); actions.openNewSession(); }}><Plus aria-hidden="true" />{t("New workspace")}</button>
            </div>
          )}
          {visibleGroups.pinned.some(({ workspace }) => roster.some((pane) => pane.workspace_id === workspace.workspace_id)) && <>
            <p className="sidebar-pinned-label" aria-hidden="true"><span><Pin />{t("Pinned")}</span></p>
            <ul className="workspace-list workspace-list-pinned sidebar-pinned" aria-label={t("Pinned")}>{visibleGroups.pinned.map(renderGroup)}</ul>
          </>}
          <ul className="workspace-list">{visibleParts.people.map(renderGroup)}</ul>
          {visibleParts.background.length > 0 && <>
            <button type="button" className="workspace-background-toggle" aria-expanded={!backgroundFolded} aria-controls={`${rosterId}-background`} onClick={toggleBackground}>
              {backgroundFolded ? <ChevronRight className="workspace-background-caret" aria-hidden="true" /> : <ChevronDown className="workspace-background-caret" aria-hidden="true" />}
              <span>{t("Background workspaces")}</span><span className="workspace-background-count">{visibleParts.background.length}</span>
            </button>
            <ul className="workspace-list workspace-list-background" id={`${rosterId}-background`} aria-label={t("Background workspaces")}>{visibleParts.shown.map(renderGroup)}</ul>
          </>}
          {inlineError && inlineError.workspaceId === undefined && (
            <p className="sidebar-inline-error" role="alert">{inlineError.message}{inlineError.detail !== null && <><br /><code>{inlineError.detail}</code></>}</p>
          )}
        </>
      </nav>
      {/* the menu names the workspace it is for above its items (G-022): the popover covers the row */}
      {menu && <RowMenu anchor={menu.anchor} point={menu.point} restoreFocusTo={menu.previousFocus} title={menu.title} subtitle={menu.place} items={menuItems(menu)} onClose={closeMenu}
        header={<span className="row-menu-target"><span className="row-menu-target-name" title={menu.title}>{menu.title}</span>{menu.place && <span className={`row-menu-target-place${menu.place === menu.workspace.label ? "" : " is-literal"}`} title={menu.place}>{menu.place}</span>}</span>} />}
      {agentMenu?.workspaces && <RowMenu key="workspaces" anchor={agentMenu.anchor} point={agentMenu.point} restoreFocusTo={agentMenu.previousFocus} title={t("Move {tab} to", { tab: agentMenu.title })} onClose={closeAgentMenu}
        header={<span className="row-menu-target"><span className="row-menu-target-name">{t("Move {tab} to", { tab: agentMenu.title })}</span></span>}
        items={agentMenuMoves(agentMenu)} />}
      {agentMenu && !agentMenu.workspaces && <RowMenu key="agent" anchor={agentMenu.anchor} point={agentMenu.point} restoreFocusTo={agentMenu.previousFocus} title={agentMenu.title} subtitle={agentMenu.place ?? undefined} items={agentMenuItems(agentMenu)} onClose={closeAgentMenu}
        header={<span className="row-menu-target"><span className="row-menu-target-name" title={agentMenu.title}>{agentMenu.title}</span>{agentMenu.place && <span className="row-menu-target-place" title={agentMenu.place}>{agentMenu.place}</span>}</span>} />}
      {confirm && <ConfirmDialog title={confirm.title} body={confirm.body} confirmLabel={confirm.action ?? t("Close")} onConfirm={confirm.run} escalation={confirm.escalation} onClose={() => setConfirm(null)} />}
      {worktreeDialog && <WorktreeDialog mode={worktreeDialog.mode} workspace={worktreeDialog.workspace} onClose={() => setWorktreeDialog(null)} onOpenPane={(paneId) => { setWorktreeDialog(null); actions.selectPane(paneId); }} onOpened={(opened) => {
        rememberOpened(opened);
        revealOpenedWorkspace.current = opened.workspace_id;
        const repoKey = worktreeDialog.workspace.worktree?.repo_key;
        if (repoKey) toggleWorktrees(repoKey, true);
        setWorktreeDialog(null);
        if (opened.agent_started === true) actions.agentStarted(machineId, opened.pane_id);
        actions.selectPane(opened.pane_id);
      }} />}
      {peek !== null && (peekOn || peekByKey) && <SessionPeek target={peek} />}
    </div>
  );
}
