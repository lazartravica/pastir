import type { PaneInfo } from "../../shared/protocol.ts";
import { movedTabOrder } from "./tabOrder.ts";

/**
 * Pastir: the sessions marked in the sidebar with Ctrl+click (Cmd on a Mac), so several close together or move
 * together. One PC's marks at a time; a plain click, or a mark on another PC's row, drops them. Kept out of React
 * so the Close tab shortcut (App.tsx) sees what the sidebar marked.
 */
export interface SessionMarks { machineId: string; paneIds: readonly string[] }

export const SESSIONS_DRAG_TYPE = "application/x-pastir-sessions";

/** what a drag of marked rows carries: the PC and every marked pane */
export function sessionsDragData(marks: SessionMarks): string {
  return JSON.stringify({ machine_id: marks.machineId, pane_ids: marks.paneIds });
}

export function readSessionsDrag(data: string): SessionMarks | null {
  try {
    const payload = JSON.parse(data) as { machine_id?: unknown; pane_ids?: unknown };
    if (typeof payload.machine_id !== "string" || !Array.isArray(payload.pane_ids)) return null;
    const paneIds = payload.pane_ids.filter((id): id is string => typeof id === "string");
    return paneIds.length === 0 ? null : { machineId: payload.machine_id, paneIds };
  } catch {
    return null;
  }
}

/**
 * The marks after Ctrl+click on `paneIds` (one row's pane, or a split row's panes): on another PC, or with none
 * marked, the row joins beside `seed` (the pane shown, so the first Ctrl+click already names two); a row whose
 * panes are all marked leaves; otherwise it joins. null when nothing is left marked.
 */
export function toggledMarks(current: SessionMarks | null, machineId: string, paneIds: readonly string[], seed: string | null): SessionMarks | null {
  const had = current?.machineId === machineId ? current.paneIds : [];
  const base = had.length === 0 && seed !== null && !paneIds.includes(seed) ? [seed] : had;
  const all = paneIds.length > 0 && paneIds.every((id) => base.includes(id));
  const next = all ? base.filter((id) => !paneIds.includes(id)) : [...base, ...paneIds.filter((id) => !base.includes(id))];
  return next.length === 0 ? null : { machineId, paneIds: next };
}

/**
 * The marks after Shift+click: `base` (the marks as they stood when the anchor was set) plus every pane of `order`
 * (the rows as drawn, top to bottom) between the anchor and the clicked row's panes, both ends in. An anchor not
 * drawn any more makes the clicked row the whole range.
 */
export function rangedMarks(machineId: string, base: readonly string[], order: readonly string[], anchor: string | null, targets: readonly string[]): SessionMarks | null {
  const ends = [anchor, ...targets].map((id) => id === null ? -1 : order.indexOf(id)).filter((index) => index >= 0);
  const span = ends.length === 0 ? [] : order.slice(Math.min(...ends), Math.max(...ends) + 1);
  const next = [...base, ...span.filter((id) => !base.includes(id))];
  return next.length === 0 ? null : { machineId, paneIds: next };
}

/** the marks without panes the PC no longer lists; null when none are left */
export function prunedMarks(current: SessionMarks | null, machineId: string, panes: readonly Pick<PaneInfo, "pane_id">[]): SessionMarks | null {
  if (current === null || current.machineId !== machineId) return current;
  const kept = current.paneIds.filter((id) => panes.some((pane) => pane.pane_id === id));
  if (kept.length === current.paneIds.length) return current;
  return kept.length === 0 ? null : { machineId, paneIds: kept };
}

/**
 * What a close of the marked panes sends: a tab whose every pane is marked closes as a tab; a marked pane in a
 * tab that keeps another pane closes alone. Tabs in the PC's tab order, panes in its pane order.
 */
export function closePlan(panes: readonly Pick<PaneInfo, "pane_id" | "tab_id">[], marked: ReadonlySet<string>): { tabs: string[]; panes: string[] } {
  const tabs: string[] = [];
  const loose: string[] = [];
  for (const pane of panes) {
    if (!marked.has(pane.pane_id)) continue;
    const mates = panes.filter((candidate) => candidate.tab_id === pane.tab_id);
    if (mates.every((mate) => marked.has(mate.pane_id))) { if (!tabs.includes(pane.tab_id)) tabs.push(pane.tab_id); } else loose.push(pane.pane_id);
  }
  return { tabs, panes: loose };
}

/** the tabs the marked panes belong to, in order of first appearance among `panes` */
export function markedTabs(panes: readonly Pick<PaneInfo, "pane_id" | "tab_id">[], marked: ReadonlySet<string>): string[] {
  const tabs: string[] = [];
  for (const pane of panes) if (marked.has(pane.pane_id) && !tabs.includes(pane.tab_id)) tabs.push(pane.tab_id);
  return tabs;
}

/**
 * The tab moves (herdr's tab.move, one at a time, each against the order the one before left) that put `moved`
 * together before or after `target`, in the order they had. `order` is the workspace's tabs as they stand.
 * Empty when the target is among the moved or nothing changes.
 */
export function reorderPlan(order: readonly string[], moved: readonly string[], target: string, side: "before" | "after"): { tabId: string; insertIndex: number }[] {
  const block = order.filter((id) => moved.includes(id));
  if (block.length === 0 || block.includes(target) || !order.includes(target)) return [];
  const rest = order.filter((id) => !block.includes(id));
  const at = rest.indexOf(target) + (side === "after" ? 1 : 0);
  const final = [...rest.slice(0, at), ...block, ...rest.slice(at)];
  const moves: { tabId: string; insertIndex: number }[] = [];
  let running = [...order];
  final.forEach((tabId, index) => {
    if (running[index] === tabId) return;
    const next = movedTabOrder(running, tabId, index);
    if (next === null) return;
    moves.push({ tabId, insertIndex: index });
    running = next;
  });
  return moves;
}

let current: SessionMarks | null = null;
const listeners = new Set<() => void>();
const set = (next: SessionMarks | null): void => {
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
};

export const sessionMarks = {
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  },
  snapshot: (): SessionMarks | null => current,
  set,
  clear(): void { set(null); },
  toggle(machineId: string, paneIds: readonly string[], seed: string | null): void { set(toggledMarks(current, machineId, paneIds, seed)); },
  prune(machineId: string, panes: readonly Pick<PaneInfo, "pane_id">[]): void { set(prunedMarks(current, machineId, panes)); },
};
