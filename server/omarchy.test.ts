import { afterEach, describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { handleOmarchyRequest, OMARCHY_EVENTS_PATH, OMARCHY_PATH, OMARCHY_POLL_MS, OmarchyWatcher, readOmarchyTheme } from "./omarchy.ts";

const roots: string[] = [];
const root = (): string => { const dir = mkdtempSync(join(tmpdir(), "pastir-omarchy-")); roots.push(dir); return dir; };
const watchers: OmarchyWatcher[] = [];
afterEach(() => {
  for (const watcher of watchers.splice(0)) watcher.stop();
  for (const dir of roots.splice(0)) rmSync(dir, { recursive: true, force: true });
});

const COLORS = 'background = "#1a1b26"\nforeground = "#a9b1d6"\naccent = "#7aa2f7"\n';

function omarchyDir(theme = COLORS, name = "tokyo-night", light = false): string {
  const dir = root();
  mkdirSync(join(dir, "current", "theme"), { recursive: true });
  writeFileSync(join(dir, "current", "theme", "colors.toml"), theme);
  writeFileSync(join(dir, "current", "theme.name"), `${name}\n`);
  if (light) writeFileSync(join(dir, "current", "theme", "light.mode"), "");
  return dir;
}

/** a theme swap as omarchy-theme-set does it: the next theme built beside, the old removed, the new renamed over */
function swapTheme(dir: string, theme: string, name: string, light = false): void {
  mkdirSync(join(dir, "current", "next-theme"), { recursive: true });
  writeFileSync(join(dir, "current", "next-theme", "colors.toml"), theme);
  if (light) writeFileSync(join(dir, "current", "next-theme", "light.mode"), "");
  rmSync(join(dir, "current", "theme"), { recursive: true, force: true });
  renameSync(join(dir, "current", "next-theme"), join(dir, "current", "theme"));
  writeFileSync(join(dir, "current", "theme.name"), `${name}\n`);
}

const until = async (condition: () => boolean, ms = 6000): Promise<void> => {
  const end = Date.now() + ms;
  while (!condition()) {
    if (Date.now() > end) throw new Error("timed out");
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
};

describe("readOmarchyTheme", () => {
  it("reads the colours, the slug and the side of the current theme", () => {
    expect(readOmarchyTheme(omarchyDir(COLORS, "tokyo-night"))).toEqual({ name: "tokyo-night", light: false, colors: { background: "#1a1b26", foreground: "#a9b1d6", accent: "#7aa2f7" }, file: null });
    expect(readOmarchyTheme(omarchyDir(COLORS, "rose-pine-dawn", true))!.light).toBe(true);
  });

  it("is null without an Omarchy folder, a theme or any colour, and carries a pastir.json", () => {
    expect(readOmarchyTheme(join(root(), "none"))).toBeNull();
    expect(readOmarchyTheme(omarchyDir("# nothing here\n"))).toBeNull();
    const dir = omarchyDir();
    writeFileSync(join(dir, "current", "theme", "pastir.json"), '{"name":"Mine"}');
    expect(readOmarchyTheme(dir)!.file).toBe('{"name":"Mine"}');
    const only = omarchyDir("");
    writeFileSync(join(only, "current", "theme", "pastir.json"), "{}");
    expect(readOmarchyTheme(only)).toEqual({ name: "tokyo-night", light: false, colors: {}, file: "{}" });
    // a file past the cap is not read
    writeFileSync(join(only, "current", "theme", "pastir.json"), "x".repeat(70_000));
    expect(readOmarchyTheme(only)).toBeNull();
  });
});

describe("OmarchyWatcher", () => {
  it("tells its listeners a swapped theme once, with the new slug and side, and nothing for a swap to the same colours", async () => {
    const dir = omarchyDir();
    const watcher = new OmarchyWatcher(dir);
    watchers.push(watcher);
    const heard: (string | null)[] = [];
    const stop = watcher.subscribe((theme) => heard.push(theme === null ? null : `${theme.name}:${theme.light}:${theme.colors["background"]}`));
    swapTheme(dir, 'background = "#faf4ed"\nforeground = "#575279"\n', "rose-pine-dawn", true);
    await until(() => heard.length >= 1);
    expect(heard).toEqual(["rose-pine-dawn:true:#faf4ed"]);
    // an edit in place inside the new folder is heard too
    writeFileSync(join(dir, "current", "theme", "colors.toml"), 'background = "#000000"\nforeground = "#ffffff"\n');
    await until(() => heard.length >= 2, OMARCHY_POLL_MS * 4);
    expect(heard[1]).toBe("rose-pine-dawn:true:#000000");
    // the theme going away is heard as none
    rmSync(join(dir, "current", "theme"), { recursive: true, force: true });
    await until(() => heard.length >= 3);
    expect(heard[2]).toBeNull();
    // the last listener leaving takes the poll down with it
    stop();
    expect((watcher as unknown as { poll: unknown }).poll).toBeUndefined();
  });

  it("answers null on a PC without Omarchy, and hears the theme appearing there", async () => {
    const dir = join(root(), "none");
    const watcher = new OmarchyWatcher(dir);
    watchers.push(watcher);
    expect(watcher.current()).toBeNull();
    const heard: (string | null)[] = [];
    const stop = watcher.subscribe((theme) => heard.push(theme?.name ?? null));
    mkdirSync(join(dir, "current", "theme"), { recursive: true });
    writeFileSync(join(dir, "current", "theme", "colors.toml"), COLORS);
    writeFileSync(join(dir, "current", "theme.name"), "tokyo-night\n");
    await until(() => heard.length >= 1, OMARCHY_POLL_MS * 4);
    expect(heard).toEqual(["tokyo-night"]);
    stop();
  });
});

describe("handleOmarchyRequest", () => {
  it("answers GET /api/omarchy with the theme, uncached, and null without one", async () => {
    const watcher = new OmarchyWatcher(omarchyDir());
    watchers.push(watcher);
    const response = handleOmarchyRequest(new Request(`http://x${OMARCHY_PATH}`), OMARCHY_PATH, watcher);
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(((await response.json()) as { omarchy: { name: string } }).omarchy.name).toBe("tokyo-night");
    expect(await handleOmarchyRequest(new Request(`http://x${OMARCHY_PATH}`), OMARCHY_PATH, null).json()).toEqual({ omarchy: null });
    expect(handleOmarchyRequest(new Request(`http://x${OMARCHY_PATH}`, { method: "POST" }), OMARCHY_PATH, watcher).status).toBe(405);
  });

  it("streams the theme now and each change on /api/omarchy/events, and lets go of the watcher when the stream is cancelled", async () => {
    const dir = omarchyDir();
    const watcher = new OmarchyWatcher(dir);
    watchers.push(watcher);
    const listening = (): number => (watcher as unknown as { listeners: Set<unknown> }).listeners.size;
    const response = handleOmarchyRequest(new Request(`http://x${OMARCHY_EVENTS_PATH}`), OMARCHY_EVENTS_PATH, watcher);
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    const reader = response.body!.getReader();
    const decoder = new TextDecoder();
    let text = "";
    const read = async (): Promise<void> => { const { value } = await reader.read(); text += decoder.decode(value); };
    await read();
    expect(text).toContain('"name":"tokyo-night"');
    swapTheme(dir, 'background = "#faf4ed"\nforeground = "#575279"\n', "rose-pine-dawn", true);
    while (!text.includes('"name":"rose-pine-dawn"')) await read();
    expect(text.match(/^data: /gm)).toHaveLength(2);
    expect(listening()).toBe(1);
    // the client going away cancels the stream (what Bun does for a closed connection): the watcher is let go
    await reader.cancel();
    expect(listening()).toBe(0);
  });
});
