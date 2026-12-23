import { afterEach, beforeEach, describe, expect, it } from "bun:test";
import { act, createElement, type MutableRefObject } from "react";

import type { Machine } from "../../shared/machines.ts";
import type { HerdrPane, SessionSnapshot, WorkspaceInfo } from "../../shared/protocol.ts";
import { openPage, type Page } from "../lib/page.fixture.ts";
import { rememberRecentTarget, resetRecentTargets } from "../lib/recentTargets.ts";
import type { SwitcherCommit } from "../lib/recentSwitcher.ts";
import { useRecentSwitcher, type RecentSwitcherController } from "../lib/useRecentSwitcher.ts";
import { SettingsProvider } from "../lib/settings.ts";
import { RecentSwitcher } from "./RecentSwitcher.tsx";

const pane = (id: string, label: string): HerdrPane => ({ pane_id: id, workspace_id: "w1", tab_id: `t-${id}`, terminal_id: `term-${id}`, revision: 1, focused: false, label, agent_status: "idle" });
const workspace: WorkspaceInfo = { workspace_id: "w1", label: "shed", active_tab_id: "t-a", focused: false, number: 1, pane_count: 3, tab_count: 3, agent_status: "idle" };
const local: Machine = { id: "local", name: "Laptop", kind: "local", enabled: true, state: "connected", error: null,
  snapshot: { panes: [pane("a", "Alpha"), pane("b", "Bravo"), pane("c", "Charlie")], workspaces: [workspace], tabs: [], agents: [], layouts: [] } as unknown as SessionSnapshot };
const machines = [local];

function Harness({ controller, commit, picks }: { controller: MutableRefObject<RecentSwitcherController | null>; commit: SwitcherCommit; picks: string[] }) {
  const switcher = useRecentSwitcher({ machines, selected: { machineId: "local", paneId: "a" }, scope: "everywhere", commit, onPick: (machineId, paneId) => { picks.push(`${machineId}/${paneId}`); } });
  controller.current = switcher;
  return createElement(RecentSwitcher, { controller: switcher, machines });
}

describe("the recent sessions switcher", () => {
  let page: Page;
  const controller: MutableRefObject<RecentSwitcherController | null> = { current: null };
  let picks: string[];
  const held = { ctrl: true, alt: false, shift: false, meta: false };
  const key = (type: "keydown" | "keyup", key: string) => act(async () => { page.window.dispatchEvent(new page.window.KeyboardEvent(type, { key, bubbles: true, cancelable: true })); });
  const rows = () => [...page.container.querySelectorAll<HTMLElement>(".recent-switcher-row")].map((row) => `${row.dataset["pane"]}${row.getAttribute("aria-selected") === "true" ? "*" : ""}`);

  beforeEach(async () => {
    page = openPage("http://localhost:7317/");
    Object.defineProperty(page.window, "matchMedia", { configurable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
    picks = [];
    resetRecentTargets();
    // went to c, then b, and is on a now
    rememberRecentTarget({ machineId: "local", paneId: "c" }, ["local"]);
    rememberRecentTarget({ machineId: "local", paneId: "b" }, ["local"]);
    rememberRecentTarget({ machineId: "local", paneId: "a" }, ["local"]);
  });
  afterEach(async () => {
    await page.close();
    resetRecentTargets();
  });

  const open = async (commit: SwitcherCommit = "release") => {
    await page.render(createElement(SettingsProvider, null, createElement(Harness, { controller, commit, picks })));
    expect(page.container.querySelector(".recent-switcher")).toBeNull();
  };

  it("opens on the session before this one, walks on every press, and lands when the modifier is released", async () => {
    await open();
    await act(async () => controller.current!.step(1, held));
    expect(rows()).toEqual(["a", "b*", "c"]);
    expect(page.container.querySelector(".recent-switcher-row[aria-current='true']")?.textContent).toContain("Alpha");
    await act(async () => controller.current!.step(1, held));
    expect(rows()).toEqual(["a", "b", "c*"]);
    // Shift let go only reverses the walk; Control let go lands
    await key("keyup", "Shift");
    expect(page.container.querySelector(".recent-switcher")).not.toBeNull();
    await key("keyup", "Control");
    await act(async () => {});
    expect(picks).toEqual(["local/c"]);
    expect(page.container.querySelector(".recent-switcher")).toBeNull();
  });

  it("swaps to the last session on a press and release at once", async () => {
    await open();
    await act(async () => controller.current!.step(1, held));
    await key("keyup", "Control");
    await act(async () => {});
    expect(picks).toEqual(["local/b"]);
  });

  it("walks backwards from the oldest, follows the arrows, and drops on Escape", async () => {
    await open();
    await act(async () => controller.current!.step(-1, held));
    expect(rows()).toEqual(["a", "b", "c*"]);
    await key("keydown", "ArrowUp");
    expect(rows()).toEqual(["a", "b*", "c"]);
    await key("keydown", "Escape");
    expect(page.container.querySelector(".recent-switcher")).toBeNull();
    expect(picks).toEqual([]);
  });

  it("stays until Enter when nothing was held, or when the setting says so", async () => {
    await open();
    await act(async () => controller.current!.step(1));
    expect(page.container.querySelector(".recent-switcher")?.getAttribute("data-lands")).toBe("enter");
    await key("keyup", "Control");
    expect(page.container.querySelector(".recent-switcher")).not.toBeNull();
    await key("keydown", "Enter");
    await act(async () => {});
    expect(picks).toEqual(["local/b"]);
    await page.close();
    page = openPage("http://localhost:7317/");
    Object.defineProperty(page.window, "matchMedia", { configurable: true, value: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }) });
    picks = [];
    await open("enter");
    await act(async () => controller.current!.step(1, held));
    expect(page.container.querySelector(".recent-switcher")?.getAttribute("data-lands")).toBe("enter");
    await key("keyup", "Control");
    expect(page.container.querySelector(".recent-switcher")).not.toBeNull();
  });

  it("lands on a clicked row", async () => {
    await open();
    await act(async () => controller.current!.step(1, held));
    await act(async () => { page.container.querySelectorAll<HTMLElement>(".recent-switcher-row")[2]!.click(); });
    await act(async () => {});
    expect(picks).toEqual(["local/c"]);
  });
});
