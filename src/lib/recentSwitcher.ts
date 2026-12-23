/**
 * The recent sessions switcher: hold the modifier, press the key to walk the sessions this device went to, newest
 * first, release to land on the one shown (IntelliJ's Ctrl+Tab). A press and release at once lands on the last one,
 * so the key alone swaps between two sessions. Pure here; the hook (useRecentSwitcher.ts) keeps the state and the
 * component (components/RecentSwitcher.tsx) draws it.
 */
import type { Machine } from "../../shared/machines.ts";
import { availableTarget, targetKey, type MachinePane, type RecentPane } from "./machinePalette.ts";

export const SWITCHER_SCOPES = ["everywhere", "pc", "workspace"] as const;
export type SwitcherScope = (typeof SWITCHER_SCOPES)[number];
export const SWITCHER_COMMITS = ["release", "enter"] as const;
export type SwitcherCommit = (typeof SWITCHER_COMMITS)[number];
/** rows the switcher lists at most: enough to see where a session is, few enough to read at a glance */
export const SWITCHER_ROWS = 12;

export interface HeldModifiers { ctrl: boolean; alt: boolean; shift: boolean; meta: boolean }
export const NO_MODIFIERS: HeldModifiers = { ctrl: false, alt: false, shift: false, meta: false };

export function heldModifiersOf(event: { ctrlKey: boolean; altKey: boolean; shiftKey: boolean; metaKey: boolean }): HeldModifiers {
  return { ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey };
}

/** Shift only reverses the walk; a chord whose other modifiers are all up is one with nothing to release. */
export function holdsAModifier(held: HeldModifiers): boolean {
  return held.ctrl || held.alt || held.meta;
}

/**
 * The keyup that lands: a held modifier other than Shift let go. `Control` and `Meta` are the keys' names; a Mac's
 * ⌘ arrives as Meta. AltGraph is Alt's right-hand twin on some layouts, held as Alt.
 */
export function releasesHold(key: string, held: HeldModifiers): boolean {
  return (key === "Control" && held.ctrl) || (key === "Meta" && held.meta) || ((key === "Alt" || key === "AltGraph") && held.alt);
}

function inScope(entry: MachinePane, selected: MachinePane | null, scope: SwitcherScope): boolean {
  if (scope === "everywhere" || selected === null) return true;
  if (entry.machineId !== selected.machineId) return false;
  return scope === "pc" || entry.pane.workspace_id === selected.pane.workspace_id;
}

/**
 * What the switcher lists: the session shown first, then the recent ones, newest first, then every other session
 * in the PCs' own order, so the list is complete up to `limit` and the walk reaches a session never visited too.
 * Only sessions a connected PC still has; `scope` keeps the walk on this PC or in this workspace.
 */
export function switcherEntries(machines: readonly Machine[], recent: readonly RecentPane[], selected: RecentPane | null, scope: SwitcherScope, limit = SWITCHER_ROWS): MachinePane[] {
  const shown = selected === null ? null : availableTarget(machines, selected);
  const seen = new Set<string>();
  const rows: MachinePane[] = [];
  const add = (entry: MachinePane | null): void => {
    if (entry === null || rows.length >= limit) return;
    const key = targetKey(entry);
    if (seen.has(key) || !inScope(entry, shown, scope)) return;
    seen.add(key);
    rows.push(entry);
  };
  add(shown);
  for (const target of recent) add(availableTarget(machines, target));
  for (const machine of machines) {
    if (rows.length >= limit) break;
    for (const pane of machine.snapshot?.panes ?? []) add(availableTarget(machines, { machineId: machine.id, paneId: pane.pane_id }));
  }
  return rows;
}

export function stepIndex(count: number, index: number, direction: -1 | 1): number {
  if (count === 0) return 0;
  return (index + direction + count) % count;
}

/** Where a fresh press opens the walk: the one before the shown session forwards, the oldest listed backwards. */
export function openingIndex(count: number, direction: -1 | 1): number {
  return direction > 0 ? Math.min(1, count - 1) : Math.max(0, count - 1);
}

export function sanitizeSwitcherScope(value: unknown, fallback: SwitcherScope): SwitcherScope {
  return SWITCHER_SCOPES.includes(value as SwitcherScope) ? (value as SwitcherScope) : fallback;
}

export function sanitizeSwitcherCommit(value: unknown, fallback: SwitcherCommit): SwitcherCommit {
  return SWITCHER_COMMITS.includes(value as SwitcherCommit) ? (value as SwitcherCommit) : fallback;
}
