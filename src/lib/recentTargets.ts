/**
 * The sessions this device went to, newest first, shared by the command palette's Recent section and the recent
 * sessions switcher (lib/recentSwitcher.ts). One list for every PC, kept in localStorage under RECENT_KEY as the
 * palette always kept it (machinePalette.ts reads and writes the same rows), and told to every reader at once.
 */
import { useSyncExternalStore } from "react";

import { loadRecentTargets, rememberTarget, RECENT_KEY, targetKey, type RecentPane } from "./machinePalette.ts";

const listeners = new Set<() => void>();
let loaded: RecentPane[] | null = null;

function read(key: string): string | null {
  try { return window.localStorage.getItem(key); } catch { return null; }
}

function store(recent: RecentPane[]): RecentPane[] {
  try { window.localStorage.setItem(RECENT_KEY, JSON.stringify(recent)); } catch { /* private mode: keep this page's history */ }
  return recent;
}

/** The list as last loaded; the PC ids only matter the first time, for the legacy per-PC histories. */
export function recentTargetsNow(machineIds: readonly string[] = []): RecentPane[] {
  loaded ??= loadRecentTargets(read, machineIds);
  return loaded;
}

export function subscribeRecentTargets(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

function publish(next: RecentPane[]): void {
  loaded = next;
  for (const listener of listeners) listener();
}

/** Another tab, or the palette of a page before this store, wrote the list: read it again. */
export function reloadRecentTargets(machineIds: readonly string[] = []): RecentPane[] {
  publish(loadRecentTargets(read, machineIds));
  return loaded!;
}

export function rememberRecentTarget(target: RecentPane, machineIds: readonly string[] = []): RecentPane[] {
  const current = recentTargetsNow(machineIds);
  if (current[0] !== undefined && targetKey(current[0]) === targetKey(target)) return current;
  publish(store(rememberTarget(target, current)));
  return loaded!;
}

/** Tests: forget what was loaded, so the next read goes to storage. */
export function resetRecentTargets(): void {
  loaded = null;
}

export function useRecentTargets(machineIds: readonly string[] = []): RecentPane[] {
  const snapshot = () => recentTargetsNow(machineIds);
  return useSyncExternalStore(subscribeRecentTargets, snapshot, snapshot);
}
