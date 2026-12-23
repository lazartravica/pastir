/**
 * The recent sessions switcher's state: opened by the first press of its shortcut (App's switchRecent action, from
 * useShortcuts), walked by every press after, landed by the modifier's keyup — or by Enter, where the setting says so
 * or nothing was held — and dropped by Escape, a click outside, or the page losing the keyboard (a modifier released
 * in another window never reaches this one).
 */
import { useCallback, useEffect, useRef, useState } from "react";

import type { Machine } from "../../shared/machines.ts";
import type { MachinePane, RecentPane } from "./machinePalette.ts";
import { recentTargetsNow } from "./recentTargets.ts";
import { holdsAModifier, NO_MODIFIERS, openingIndex, releasesHold, stepIndex, switcherEntries, type HeldModifiers, type SwitcherCommit, type SwitcherScope } from "./recentSwitcher.ts";

export interface SwitcherState {
  entries: MachinePane[];
  index: number;
  /** the walk lands on the modifier's keyup; false when Enter lands it (the setting, or nothing was held) */
  onRelease: boolean;
}

export interface RecentSwitcherController {
  state: SwitcherState | null;
  /** a press of the shortcut: opens the walk, or moves it; `held` says which modifiers the press came with */
  step(direction: -1 | 1, held?: HeldModifiers): void;
  /** the pointer over a row */
  point(index: number): void;
  commit(index?: number): void;
  cancel(): void;
}

export function useRecentSwitcher({ machines, selected, scope, commit: landing, onPick }: {
  machines: readonly Machine[];
  selected: RecentPane | null;
  scope: SwitcherScope;
  commit: SwitcherCommit;
  onPick(machineId: string, paneId: string): void;
}): RecentSwitcherController {
  const [state, setState] = useState<SwitcherState | null>(null);
  const held = useRef<HeldModifiers>(NO_MODIFIERS);
  const latest = useRef({ machines, selected, scope, landing, onPick });
  latest.current = { machines, selected, scope, landing, onPick };

  const cancel = useCallback((): void => setState(null), []);
  const commit = useCallback((index?: number): void => {
    setState((current) => {
      if (current === null) return null;
      const entry = current.entries[index ?? current.index];
      // after this render: a pick moves the selection, which must not land inside this state update
      if (entry) queueMicrotask(() => latest.current.onPick(entry.machineId, entry.paneId));
      return null;
    });
  }, []);
  const step = useCallback((direction: -1 | 1, pressed: HeldModifiers = NO_MODIFIERS): void => {
    setState((current) => {
      if (current !== null) return { ...current, index: stepIndex(current.entries.length, current.index, direction) };
      const { machines, selected, scope, landing } = latest.current;
      const machineIds = machines.map((machine) => machine.id);
      const entries = switcherEntries(machines, recentTargetsNow(machineIds), selected, scope);
      if (entries.length < 2) return null;
      held.current = pressed;
      return { entries, index: openingIndex(entries.length, direction), onRelease: landing === "release" && holdsAModifier(pressed) };
    });
  }, []);
  const point = useCallback((index: number): void => {
    setState((current) => current === null || current.index === index ? current : { ...current, index });
  }, []);

  const open = state !== null;
  const onRelease = state?.onRelease ?? false;
  useEffect(() => {
    if (!open) return;
    const onKeyUp = (event: KeyboardEvent): void => {
      if (onRelease && releasesHold(event.key, held.current)) commit();
    };
    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.isComposing || event.keyCode === 229) return;
      const bare = !event.ctrlKey && !event.altKey && !event.metaKey;
      // the shortcut itself walks the list through useShortcuts; the arrows walk it too, Enter lands, Escape drops
      const direction = event.key === "ArrowDown" || event.key === "ArrowRight" ? 1 : event.key === "ArrowUp" || event.key === "ArrowLeft" ? -1 : null;
      if (direction !== null) step(direction);
      else if (event.key === "Enter" && bare) commit();
      else if (event.key === "Escape") cancel();
      else return;
      event.preventDefault();
      event.stopPropagation();
    };
    const onBlur = (): void => cancel();
    const onHidden = (): void => { if (document.visibilityState === "hidden") cancel(); };
    window.addEventListener("keyup", onKeyUp, true);
    window.addEventListener("keydown", onKeyDown, true);
    window.addEventListener("blur", onBlur);
    document.addEventListener("visibilitychange", onHidden);
    return () => {
      window.removeEventListener("keyup", onKeyUp, true);
      window.removeEventListener("keydown", onKeyDown, true);
      window.removeEventListener("blur", onBlur);
      document.removeEventListener("visibilitychange", onHidden);
    };
  }, [open, onRelease, commit, cancel, step]);

  return { state, step, point, commit, cancel };
}
