/**
 * The Omarchy theme of the PC this server runs on (shared/omarchy.ts): `~/.config/omarchy/current/theme/`,
 * which `omarchy-theme-set` builds beside it and swaps in whole. `GET /api/omarchy` says what it is now
 * and `GET /api/omarchy/events` keeps saying so, within a second of a change, so a window follows a theme
 * switch without a reload. A PC with no `~/.config/omarchy` answers null.
 */
import { existsSync, readFileSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { OMARCHY_FILE_MAX, OMARCHY_NAME_MAX, parseOmarchyColors, type OmarchyTheme } from "../shared/omarchy.ts";
import { jsonResponse } from "./http.ts";

export const OMARCHY_PATH = "/api/omarchy";
export const OMARCHY_EVENTS_PATH = "/api/omarchy/events";
/** a swap is several file operations; one reading once the poll has seen them settle */
export const OMARCHY_SETTLE_MS = 150;
export const OMARCHY_HEARTBEAT_MS = 25_000;

export function defaultOmarchyDir(env: NodeJS.ProcessEnv = process.env): string {
  return env["PASTIR_OMARCHY_DIR"] || join(env["XDG_CONFIG_HOME"] || join(homedir(), ".config"), "omarchy");
}

function textOf(path: string, max: number): string | null {
  try {
    if (statSync(path).size > max) return null;
    return readFileSync(path, "utf8");
  } catch { return null; }
}

/** What `current/theme` holds now, or null where this PC has no Omarchy theme. */
export function readOmarchyTheme(configDir: string): OmarchyTheme | null {
  const theme = join(configDir, "current", "theme");
  const colorsText = textOf(join(theme, "colors.toml"), OMARCHY_FILE_MAX);
  const file = textOf(join(theme, "pastir.json"), OMARCHY_FILE_MAX);
  if (colorsText === null && file === null) return null;
  const colors = colorsText === null ? {} : parseOmarchyColors(colorsText);
  if (Object.keys(colors).length === 0 && file === null) return null;
  const name = textOf(join(configDir, "current", "theme.name"), 4096)?.split("\n")[0]?.trim().slice(0, OMARCHY_NAME_MAX) ?? "";
  return { name: name === "" ? null : name, light: existsSync(join(theme, "light.mode")), colors, file };
}

/** how often the theme's files are looked at: a swap is seen within this, about as fast as the desktop redraws */
export const OMARCHY_POLL_MS = 1_000;

/**
 * What the stat of the theme's files says, so a change is noticed without reading them: the name file
 * `omarchy-theme-set` rewrites last, and the three files in the folder it swaps in.
 */
function themeStamp(configDir: string): string {
  const current = join(configDir, "current");
  return [join(current, "theme.name"), join(current, "theme", "colors.toml"), join(current, "theme", "pastir.json"), join(current, "theme", "light.mode")].map((path) => {
    try { const stat = statSync(path); return `${stat.ino}:${stat.mtimeMs}:${stat.size}`; } catch { return "-"; }
  }).join("|");
}

/**
 * Polls rather than `fs.watch`: the theme folder is removed and renamed into place on every swap, so a
 * watch on it dies each time and one on `current/` misses an edit inside the new folder. Four stats a
 * second cost nothing, and a swap is seen about as fast as the desktop redraws.
 */
export class OmarchyWatcher {
  private readonly listeners = new Set<(theme: OmarchyTheme | null) => void>();
  private poll: ReturnType<typeof setInterval> | undefined;
  private settle: ReturnType<typeof setTimeout> | undefined;
  private last: string | undefined;
  private stamp = "";
  private stopped = false;

  constructor(private readonly configDir: string = defaultOmarchyDir()) {}

  current(): OmarchyTheme | null {
    return readOmarchyTheme(this.configDir);
  }

  /** `listener` hears every change after the reading it was handed at subscription; the files are looked at while anyone listens. */
  subscribe(listener: (theme: OmarchyTheme | null) => void): () => void {
    if (this.stopped) return () => undefined;
    this.listeners.add(listener);
    if (this.listeners.size === 1) {
      this.last = JSON.stringify(this.current());
      this.stamp = themeStamp(this.configDir);
      this.poll = setInterval(() => {
        if (themeStamp(this.configDir) !== this.stamp) this.changed();
      }, OMARCHY_POLL_MS);
    }
    return () => {
      this.listeners.delete(listener);
      if (this.listeners.size === 0) this.disarm();
    };
  }

  stop(): void {
    this.stopped = true;
    this.listeners.clear();
    this.disarm();
  }

  /** a swap is several file operations: one reading once they have settled */
  private changed(): void {
    clearTimeout(this.settle);
    this.settle = setTimeout(() => {
      this.settle = undefined;
      if (this.listeners.size === 0) return;
      const theme = this.current();
      const key = JSON.stringify(theme);
      this.stamp = themeStamp(this.configDir);
      if (key === this.last) return;
      this.last = key;
      for (const listener of [...this.listeners]) listener(theme);
    }, OMARCHY_SETTLE_MS);
  }

  private disarm(): void {
    clearTimeout(this.settle);
    this.settle = undefined;
    clearInterval(this.poll);
    this.poll = undefined;
  }
}

export function handleOmarchyRequest(request: Request, pathname: string, watcher: OmarchyWatcher | null): Response {
  if (request.method !== "GET" && request.method !== "HEAD") {
    return jsonResponse({ error: { code: "method_not_allowed", message: "Use GET" } }, 405);
  }
  if (pathname === OMARCHY_PATH) return jsonResponse({ omarchy: watcher?.current() ?? null }, 200, { "cache-control": "no-store" });
  const encoder = new TextEncoder();
  let cleanup = (): void => undefined;
  // the client going away is the stream's own `cancel` or a write that fails; the heartbeat is the write that
  // finds a client gone quietly, so nothing stays subscribed to the watcher for long

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      let closed = false;
      const close = (): void => {
        if (closed) return;
        closed = true;
        clearInterval(heartbeat);
        unsubscribe();
        try { controller.close(); } catch { /* already closed */ }
      };
      const send = (text: string): void => {
        if (closed) return;
        try { controller.enqueue(encoder.encode(text)); } catch { close(); }
      };
      const tell = (theme: OmarchyTheme | null): void => send(`data: ${JSON.stringify({ omarchy: theme })}\n\n`);
      const heartbeat = setInterval(() => send("event: heartbeat\ndata: {}\n\n"), OMARCHY_HEARTBEAT_MS);
      const unsubscribe = watcher?.subscribe(tell) ?? ((): void => undefined);
      cleanup = close;
      tell(watcher?.current() ?? null);
    },
    cancel() { cleanup(); },
  });
  return new Response(stream, { headers: { "content-type": "text/event-stream", "cache-control": "no-store", "x-accel-buffering": "no" } });
}
