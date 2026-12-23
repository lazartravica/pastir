/**
 * What the PC says its Omarchy theme is (server/omarchy.ts), kept for the page: read once when the first
 * reader comes (Settings → Appearance opening, or the switch being on), and then followed on
 * `/api/omarchy/events` while the PC has one, so a theme switched on the PC changes the page at once. A
 * PC that answers null (no `~/.config/omarchy`) is asked again only when a reader comes anew, and never
 * streamed. `undefined` is "not asked yet"; a read that failed reads as none.
 */
import { useSyncExternalStore } from "react";
import type { OmarchyTheme } from "../../shared/omarchy.ts";
import { apiFetch } from "./api-request-id.ts";
import { keepEventStream } from "./eventStream.ts";
import { sanitizeOmarchy } from "./omarchyTheme.ts";

let value: OmarchyTheme | null | undefined;
const listeners = new Set<() => void>();
let stopStream: (() => void) | undefined;
let readers = 0;
let reading = false;

function set(next: OmarchyTheme | null): void {
  if (JSON.stringify(next) === JSON.stringify(value)) return;
  value = next;
  for (const listener of [...listeners]) listener();
}

function openStream(): void {
  stopStream ??= keepEventStream("/api/omarchy/events", {
    opened() {},
    lost() {},
    closed() {},
    message(event) {
      try { set(sanitizeOmarchy((JSON.parse(event.data) as { omarchy?: unknown }).omarchy)); } catch { /* not a reading */ }
    },
  });
}

function start(): void {
  if (value) { openStream(); return; }
  if (reading) return;
  reading = true;
  void apiFetch("/api/omarchy", { cache: "no-store" })
    .then(async (response) => response.ok ? sanitizeOmarchy(((await response.json()) as { omarchy?: unknown }).omarchy) : null)
    .catch(() => null)
    .then((theme) => {
      reading = false;
      set(theme);
      if (theme && readers > 0) openStream();
    });
}

export function subscribeOmarchy(listener: () => void): () => void {
  listeners.add(listener);
  readers++;
  if (readers === 1) start();
  return () => {
    listeners.delete(listener);
    readers--;
    if (readers === 0) { stopStream?.(); stopStream = undefined; }
  };
}

export const currentOmarchy = (): OmarchyTheme | null | undefined => value;

const subscribeNothing = (): (() => void) => () => undefined;

/** The PC's Omarchy theme while `on`; undefined before the first answer, null for a PC without one. */
export function useOmarchyTheme(on: boolean): OmarchyTheme | null | undefined {
  return useSyncExternalStore(on ? subscribeOmarchy : subscribeNothing, currentOmarchy, currentOmarchy);
}

/** tests: forget what was read */
export function resetOmarchyFeed(): void {
  stopStream?.();
  stopStream = undefined;
  value = undefined;
  reading = false;
}
