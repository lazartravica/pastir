/**
 * How long an agent has worked (HerdrPane.worked_ms, the hub's sum of its ended working stretches) with the stretch
 * under way on top, read off the hub's changed_at against this device's clock — a skew between the two shows as
 * a few seconds, never a negative number — and the short label the sidebar and the session peek draw for it.
 */
import { useEffect, useState } from "react";

import type { HerdrPane } from "../../shared/protocol.ts";

type WorkedPane = Pick<HerdrPane, "agent_status" | "worked_ms" | "changed_at">;

export function workedMs(pane: WorkedPane, now: number): number | null {
  const settled = pane.worked_ms;
  const underWay = pane.agent_status === "working" && pane.changed_at !== undefined;
  if (settled === undefined && !underWay) return null;
  return (settled ?? 0) + (underWay ? Math.max(0, now - pane.changed_at!) : 0);
}

/** "3m", "1h 05m", "2d 3h"; null under a minute, where a figure would say nothing yet */
export function workedLabel(ms: number | null): string | null {
  if (ms === null || ms < 60_000) return null;
  const minutes = Math.floor(ms / 60_000);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${String(minutes % 60).padStart(2, "0")}m`;
  const days = Math.floor(hours / 24);
  return `${days}d ${hours % 24}h`;
}

/** How long ago `at` was, in the same short words: "12m", "1h 05m", "2d 3h"; "now" under a minute. */
export function agoLabel(at: number | undefined, now: number): string | null {
  if (at === undefined) return null;
  return workedLabel(Math.max(0, now - at)) ?? "<1m";
}

/** The clock the labels tick on: once a minute is as often as a minute figure changes. */
export function useMinuteNow(enabled = true): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!enabled) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [enabled]);
  return now;
}

/** The last lines of a pane's screen worth showing: trimmed on the right, a run of blank lines one, trailing blanks cut, at most `count`. */
export function peekLines(text: string, count: number): string[] {
  const lines: string[] = [];
  for (const raw of text.replace(/\r/g, "").split("\n")) {
    const line = raw.replace(/\s+$/u, "");
    if (line === "" && lines[lines.length - 1] === "") continue;
    lines.push(line);
  }
  while (lines.length > 0 && lines[lines.length - 1] === "") lines.pop();
  return lines.slice(-count);
}
