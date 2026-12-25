import { afterEach, beforeEach, describe, expect, it, jest, spyOn } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { act, createElement } from "react";
import { openPage, type Page } from "../lib/page.fixture.ts";

import { HC_OTHER_WORKSPACE_ID, type Machine } from "../../shared/machines.ts";
import type { SessionSnapshot, WorkspaceInfo } from "../../shared/protocol.ts";
import type { AppActions } from "../lib/actions.ts";
import { AppLayoutContext, appLayoutOf, type LayoutOffer, ReorderContext } from "../lib/machineContext.tsx";
import { PanePressContext } from "../lib/paneSubmitContext.ts";
import { SettingsProvider } from "../lib/settings.ts";
import { usageCounters } from "../lib/usageCounters.ts";
import { inactiveSidebarFilter, type SidebarFilter } from "../lib/sidebarFilter.ts";
import { SidebarFilterProvider } from "../lib/sidebarFilterContext.ts";
import { currentSidebarPins, setSidebarPins } from "../lib/sidebarPins.ts";
import { ReorderCoordinator } from "../lib/workspaceOrder.ts";
import { MachineSidebar } from "./MachineSidebar.tsx";
import { Sidebar } from "./Sidebar.tsx";

const TUI = appLayoutOf({ version: "0.9.5", protocol: 22 });
const APP_CORE = appLayoutOf({ version: "0.1.17", protocol: 22, runtime: "herdr-core" });
const PASTIR_CORE = appLayoutOf({ version: "0.1.17", protocol: 22, runtime: "herdr-core", layout: { rename: true, split: true, move: true, arrange: true, worktrees: true } });

const worktree = (linked: boolean) => ({ is_linked_worktree: linked, repo_key: "r", repo_name: "r", checkout_path: "/test-project" }) as WorkspaceInfo["worktree"];
const workspace = (id: string, tree: WorkspaceInfo["worktree"] = null): WorkspaceInfo =>
  ({ workspace_id: id, label: id, active_tab_id: `${id}:t`, number: 1, tab_count: 1, pane_count: 1, focused: false, agent_status: "idle", worktree: tree });
const roster = (workspaces: WorkspaceInfo[]): SessionSnapshot => ({
  protocol: 22, version: "test", workspaces, layouts: [], agents: [],
  tabs: workspaces.map((w) => ({ tab_id: w.active_tab_id, workspace_id: w.workspace_id, label: w.label, number: 1, pane_count: 1, focused: false, agent_status: "idle" })),
  panes: workspaces.map((w) => ({ pane_id: `${w.workspace_id}:p`, workspace_id: w.workspace_id, tab_id: w.active_tab_id, terminal_id: `${w.workspace_id}:term`, revision: 1, focused: false, agent_status: "idle" })),
});
const actions = new Proxy({}, { get: () => () => {} }) as AppActions;
describe("the sidebar on a PC the Herdr app lays out", () => {
  let page: Page;
  const browserGlobals = ["HTMLElement", "Element", "Node", "Event", "CustomEvent", "localStorage"] as const;
  const savedBrowserGlobals = new Map(browserGlobals.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  let pinsBefore: string[];
  let requested: string[];

  beforeEach(() => {
    page = openPage();
    Object.defineProperties(page.window, {
      innerWidth: { configurable: true, value: 1280 },
      innerHeight: { configurable: true, value: 800 },
      requestAnimationFrame: { configurable: true, value: () => 1 },
      cancelAnimationFrame: { configurable: true, value: () => {} },
    });
    Object.defineProperty(page.window.navigator, "platform", { configurable: true, value: "Linux" });
    Object.defineProperty(page.window.document, "visibilityState", { configurable: true, value: "visible" });
    for (const key of browserGlobals) Object.defineProperty(globalThis, key, { configurable: true, writable: true, value: page.window[key] });
    requested = [];
    pinsBefore = currentSidebarPins();
    setSidebarPins([]);
    // the fork draws the tree by default; these tests are of the flat rows unless one turns the tree on itself
    page.window.localStorage.setItem("pastir:sidebar-agent-tree", "false");
  });

  afterEach(async () => {
    await page.close();
    setSidebarPins(pinsBefore);
    for (const [key, descriptor] of savedBrowserGlobals) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });

  async function draw(snapshot: SessionSnapshot, offer: LayoutOffer, online = false, given: { actions?: AppActions; watching?: boolean; filter?: SidebarFilter; selectedPaneId?: string | null; pressPane?: (machineId: string, paneId: string) => void } = {}): Promise<ReorderCoordinator> {
    const coordinator = new ReorderCoordinator();
    const selectedPaneId = given.selectedPaneId !== undefined ? given.selectedPaneId : `${snapshot.workspaces[0]!.workspace_id}:p`;
    const sidebar = createElement(Sidebar, { snapshot, online, selectedPaneId, actions: given.actions ?? actions, watching: given.watching });
    const tree = given.pressPane ? createElement(PanePressContext.Provider, { value: given.pressPane }, sidebar) : sidebar;
    await page.render(createElement(SettingsProvider, null, createElement(SidebarFilterProvider, { value: { filter: given.filter ?? inactiveSidebarFilter(), reportBranches: () => {} } },
        createElement(AppLayoutContext.Provider, { value: offer }, createElement(ReorderContext.Provider, { value: coordinator }, tree)))));
    return coordinator;
  }
  const menuButtons = () => [...document.querySelectorAll<HTMLButtonElement>(".row-menu button[data-item]")];
  const menuItem = (id: string) => {
    const item = menuButtons().find((button) => button.getAttribute("data-item") === id);
    if (!item) throw new Error(`Missing menu item ${id}`);
    return item;
  };
  const pressMenu = (id: string) => act(async () => { menuItem(id).click(); });
  const menuOf = async (label: string): Promise<(string | null)[]> => {
    await act(async () => { page.one(`[aria-label="More for ${label}"]`).click(); });
    return menuButtons().map((item) => item.getAttribute("data-item"));
  };
  const row = (id: string) => page.one(`[data-pane="${id}:p"]`);
  const keyPress = (key: string, altKey: boolean) => new window.KeyboardEvent("keydown", { key, altKey, bubbles: true, cancelable: true });
  const confirmButton = () => document.querySelector<HTMLButtonElement>(".confirm-dialog .btn-danger");
  const confirm = () => act(async () => {
    const button = confirmButton();
    if (!button) throw new Error("Missing confirmation action");
    button.click();
  });
  const confirmError = () => document.querySelector(".confirm-dialog [role=alert]")?.textContent;

  it("offers a TUI PC's rows their rename, worktree and delete items", async () => {
    await draw(roster([workspace("root", worktree(false)), workspace("child", worktree(true))]), TUI);
    expect(await menuOf("root")).toEqual(["pin-workspace", "rename-workspace", "session-history", "close", "new-worktree", "open-worktree", "fold"]);
    expect(await menuOf("child")).toEqual(["pin-workspace", "rename-workspace", "session-history", "close", "delete-worktree"]);
  });

  it("offers no close or delete for a workspace, or its repository's group, holding a locked pinned agent (#2432)", async () => {
    page.window.localStorage.setItem("pastir:settings", JSON.stringify({ agentLocks: true, lockedAgents: ["local:child:p"] }));
    setSidebarPins(["local:child:p"]);
    await draw(roster([workspace("root", worktree(false)), workspace("child", worktree(true)), workspace("other")]), TUI);
    expect(await menuOf("root")).toEqual(["pin-workspace", "rename-workspace", "session-history", "new-worktree", "open-worktree", "fold"]);
    expect(await menuOf("child")).toEqual(["pin-workspace", "rename-workspace", "session-history"]);
    expect(await menuOf("other")).toContain("close");
  });

  it("sends Close group only for the group the confirmation was opened over (#2432)", async () => {
    const view = (shown: SessionSnapshot) => createElement(SettingsProvider, null, createElement(SidebarFilterProvider, { value: { filter: inactiveSidebarFilter(), reportBranches: () => {} } },
      createElement(AppLayoutContext.Provider, { value: TUI }, createElement(ReorderContext.Provider, { value: new ReorderCoordinator() },
        createElement(Sidebar, { snapshot: shown, online: false, selectedPaneId: "root:p", actions })))));
    const group = [workspace("root", worktree(false)), workspace("child", worktree(true))];
    const closes: unknown[] = [];
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith("/workspace/close")) closes.push(JSON.parse(String(init?.body)));
      return Response.json({ ok: true });
    }, { preconnect: globalThis.fetch.preconnect }));
    const confirmAfter = async (shown: SessionSnapshot): Promise<void> => {
      await draw(roster(group), TUI);
      await menuOf("root");
      await pressMenu("close");
      await page.render(view(shown));
      if (confirmButton()) await confirm();
      await page.render(null);
    };
    try {
      await confirmAfter(roster(group));
      expect(closes).toEqual([{ workspace_id: "root", close_group: true }]);
      closes.length = 0;
      page.window.localStorage.setItem("pastir:settings", JSON.stringify({ agentLocks: true, lockedAgents: ["local:late:p"] }));
      setSidebarPins(["local:late:p"]);
      await confirmAfter(roster([...group, workspace("late", worktree(true))]));
      page.window.localStorage.setItem("pastir:settings", JSON.stringify({}));
      setSidebarPins([]);
      await confirmAfter(roster([...group, workspace("late", worktree(true))]));
      expect(closes).toEqual([]);
    } finally {
      fetch.mockRestore();
    }
  });

  it("deletes the checkout the confirmation named, even when a later snapshot draws the workspace on another (#4211)", async () => {
    const at = (path: string, git_id: string) => ({ is_linked_worktree: true, repo_key: "r", repo_name: "r", repo_root: "/repo", checkout_path: path, git_id }) as WorkspaceInfo["worktree"];
    const view = (shown: SessionSnapshot) => createElement(SettingsProvider, null, createElement(SidebarFilterProvider, { value: { filter: inactiveSidebarFilter(), reportBranches: () => {} } },
      createElement(AppLayoutContext.Provider, { value: PASTIR_CORE }, createElement(ReorderContext.Provider, { value: new ReorderCoordinator() },
        createElement(Sidebar, { snapshot: shown, online: false, selectedPaneId: "root:p", actions })))));
    const removes: unknown[] = [];
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: string | URL | Request, init?: RequestInit) => {
      if (String(input).endsWith("/worktree/remove")) {
        removes.push(JSON.parse(String(init?.body)));
        return Response.json({ error: { code: "dirty_worktree_requires_force", message: "contains modified or untracked files" } }, { status: 404 });
      }
      return Response.json({ ok: true });
    }, { preconnect: globalThis.fetch.preconnect }));
    try {
      await draw(roster([workspace("root", worktree(false)), workspace("child", at("/checkouts/a", "1:2:3"))]), PASTIR_CORE);
      await menuOf("child");
      await pressMenu("delete-worktree");
      await page.render(view(roster([workspace("root", worktree(false)), workspace("child", at("/checkouts/b", "1:2:4"))])));
      await confirm();
      expect({ error: confirmError(), action: confirmButton()?.textContent }).toEqual({ error: "contains modified or untracked files", action: "Delete anyway" });
      // git refused a dirty checkout: Delete anyway names the same folder
      await confirm();
      expect(confirmError()).toBe("contains modified or untracked files");
      expect(removes).toEqual([{ workspace_id: "child", expected_checkout: "/checkouts/a", expected_git_id: "1:2:3" }, { workspace_id: "child", force: true, expected_checkout: "/checkouts/a", expected_git_id: "1:2:3" }]);
    } finally {
      fetch.mockRestore();
    }
  });

  it("leaves rename, the worktree actions and the checkout's delete out on a core PC, and keeps pin, earlier sessions, close and the fold", async () => {
    await draw(roster([workspace("root", worktree(false)), workspace("child", worktree(true))]), APP_CORE);
    expect(await menuOf("root")).toEqual(["pin-workspace", "session-history", "close", "fold"]);
    expect(await menuOf("child")).toEqual(["pin-workspace", "session-history", "close"]);
  });

  it("offers a core PC's rows their rename and worktree items where Pastir keeps its layout", async () => {
    await draw(roster([workspace("root", worktree(false)), workspace("child", worktree(true))]), PASTIR_CORE);
    expect(await menuOf("root")).toEqual(["pin-workspace", "rename-workspace", "session-history", "close", "new-worktree", "open-worktree", "fold"]);
    expect(await menuOf("child")).toEqual(["pin-workspace", "rename-workspace", "session-history", "close", "delete-worktree"]);
  });

  it("offers no rename for a core's Other terminals, which has no name to change (#2806)", async () => {
    await draw(roster([workspace("root"), { ...workspace(HC_OTHER_WORKSPACE_ID), label: "Other terminals" }]), PASTIR_CORE);
    expect(await menuOf("root")).toEqual(["pin-workspace", "rename-workspace", "session-history", "close"]);
    expect(await menuOf("Other terminals")).toEqual(["pin-workspace", "session-history", "close"]);
  });

  it("counts the empty list's New workspace as a button, and starts one even when the count fails", async () => {
    for (const failing of [false, true]) {
      const told: string[] = [];
      const started: string[] = [];
      const counting = new Proxy({}, { get: (_, name) => name === "counted" ? (action: string, source: string) => { if (failing) throw new Error("storage full"); told.push(`${action}:${source}`); }
        : name === "openNewSession" ? () => started.push("new") : () => {} }) as AppActions;
      const logged = spyOn(console, "error").mockImplementation(() => {});
      try {
        await page.render(createElement(SettingsProvider, null, createElement(SidebarFilterProvider, { value: { filter: inactiveSidebarFilter(), reportBranches: () => {} } },
            createElement(AppLayoutContext.Provider, { value: TUI }, createElement(ReorderContext.Provider, { value: new ReorderCoordinator() },
              createElement(Sidebar, { snapshot: roster([]), online: true, selectedPaneId: null, actions: counting }))))));
        const button = page.container.querySelectorAll<HTMLButtonElement>('button[class="btn"]')[0]!;
        await act(async () => { button.click(); });
      } finally { logged.mockRestore(); }
      expect([told, started]).toEqual([failing ? [] : ["new_workspace:button"], ["new"]]);
      await page.render(null);

    }
  });

  it("opens a new tab in a row's workspace from its menu, on a connected PC to a device that drives (#3772)", async () => {
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ error: "not_found" }, { status: 404 }), { preconnect: globalThis.fetch.preconnect }));
    try {
      const opened: unknown[] = [];
      const spying = new Proxy({}, { get: (_, name) => name === "openNewTab" ? (target: unknown) => opened.push(target) : () => {} }) as AppActions;
      await draw(roster([workspace("a"), workspace("b")]), TUI, true, { actions: spying });
      expect(await menuOf("b")).toEqual(["pin-workspace", "new-tab", "rename-workspace", "session-history", "close"]);
      const told: string[] = [];
      const counting = spyOn(usageCounters, "paneUse").mockImplementation((name, machineId) => { told.push(`${name}@${machineId}`); });
      try {
        await pressMenu("new-tab");
      } finally { counting.mockRestore(); }
      expect(opened).toEqual([{ machineId: "local", workspaceId: "b" }]);
      expect(told).toEqual(["new_tab_by_menu@local"]);
      await page.render(null);

      await draw(roster([workspace("a"), workspace("b")]), TUI, true, { actions: spying, watching: true });
      expect(await menuOf("b")).not.toContain("new-tab");
    } finally {
      fetch.mockRestore();
    }
  });

  it("leaves a folded repository's saved fold alone when New tab with agent… runs while Agents under workspaces is off", async () => {
    page.window.localStorage.setItem("pastir:worktree-group-collapsed:local:r", "1");
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ error: "not_found" }, { status: 404 }), { preconnect: globalThis.fetch.preconnect }));
    try {
      const opened: unknown[] = [];
      const spying = new Proxy({}, { get: (_, name) => name === "openNewTab" ? (target: unknown) => opened.push(target) : () => {} }) as AppActions;
      await draw(roster([workspace("root", worktree(false)), workspace("child", worktree(true))]), TUI, true, { actions: spying });
      expect(await menuOf("root")).toContain("new-tab");
      await pressMenu("new-tab");
      expect(opened).toEqual([{ machineId: "local", workspaceId: "root" }]);
      expect(page.window.localStorage.getItem("pastir:worktree-group-collapsed:local:r")).toBe("1");
      expect(await menuOf("root")).toContain("fold");
      expect(menuItem("fold").textContent?.trim()).toBe("Expand");
    } finally {
      fetch.mockRestore();
    }
  });

  it("unfolds a workspace whose fold outlived its agents when New tab with agent… makes a new one there", async () => {
    page.window.localStorage.setItem("pastir:sidebar-agent-tree", "true");
    page.window.localStorage.setItem("pastir:workspace-agents-folded:local", JSON.stringify(["a"]));
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ error: "not_found" }, { status: 404 }), { preconnect: globalThis.fetch.preconnect }));
    try {
      const opened: unknown[] = [];
      const spying = new Proxy({}, { get: (_, name) => name === "openNewTab" ? (target: unknown) => opened.push(target) : () => {} }) as AppActions;
      await draw(roster([workspace("a"), workspace("b")]), TUI, true, { actions: spying });
      await menuOf("a");
      await pressMenu("new-tab");
      expect(opened).toEqual([{ machineId: "local", workspaceId: "a" }]);
      expect(page.window.localStorage.getItem("pastir:workspace-agents-folded:local")).toBe(JSON.stringify([]));
    } finally {
      fetch.mockRestore();
    }
  });

  it("drops a workspace's saved fold when New tab with agent… makes an agent there while the sidebar filter is on", async () => {
    page.window.localStorage.setItem("pastir:sidebar-agent-tree", "true");
    page.window.localStorage.setItem("pastir:workspace-agents-folded:local", JSON.stringify(["a"]));
    const kept = new Set(["a"]);
    const filter: SidebarFilter = { query: "a", active: true, matches: 1, machines: new Map([["local", { shown: true, matched: false, workspaces: kept, matchedWorkspaces: kept, revealedWorkspaces: kept, panes: new Set(["a:p"]), matchedPanes: new Set() }]]) };
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ error: "not_found" }, { status: 404 }), { preconnect: globalThis.fetch.preconnect }));
    try {
      const opened: unknown[] = [];
      const spying = new Proxy({}, { get: (_, name) => name === "openNewTab" ? (target: unknown) => opened.push(target) : () => {} }) as AppActions;
      await draw(roster([workspace("a"), workspace("b")]), TUI, true, { actions: spying, filter });
      await menuOf("a");
      await pressMenu("new-tab");
      expect(opened).toEqual([{ machineId: "local", workspaceId: "a" }]);
      expect(page.window.localStorage.getItem("pastir:workspace-agents-folded:local")).toBe(JSON.stringify([]));
    } finally {
      fetch.mockRestore();
    }
  });

  it("offers Collapse and Expand for a row's agents while Agents under workspaces is on, one fold per row (#3771)", async () => {
    page.window.localStorage.setItem("pastir:sidebar-agent-tree", "true");
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ error: "not_found" }, { status: 404 }), { preconnect: globalThis.fetch.preconnect }));
    const withAgents = (shown: SessionSnapshot): SessionSnapshot => ({ ...shown, panes: shown.panes.map((entry) => ({ ...entry, agent: "claude" })) });
    await draw(withAgents(roster([workspace("a"), workspace("root", worktree(false)), workspace("child", worktree(true))])), TUI, true);
    expect((await menuOf("a")).filter((id) => id === "fold")).toEqual(["fold"]);
    const fold = () => menuItem("fold");
    expect(fold().textContent?.trim()).toBe("Collapse");
    await pressMenu("fold");
    expect(page.window.localStorage.getItem("pastir:workspace-agents-folded:local")).toBe(JSON.stringify(["a"]));
    expect((await menuOf("a")).filter((id) => id === "fold")).toEqual(["fold"]);
    expect(fold().textContent?.trim()).toBe("Expand");
    await pressMenu("new-tab");
    expect(page.window.localStorage.getItem("pastir:workspace-agents-folded:local")).toBe(JSON.stringify([]));
    expect((await menuOf("root")).filter((id) => id === "fold")).toEqual(["fold"]);
    fetch.mockRestore();
  });

  // a repository row drawn without its worktrees (its group pinned apart, or the filter keeping none) folds its
  // agents: its menu's fold and New tab with agent… work that same fold (#3884)
  const agentsUnder = (id: string) => [...page.container.querySelectorAll(`li[data-workspace="${id}"] li[data-agent-pane]`)].map((agent) => agent.getAttribute("data-agent-pane"));
  const keptRoot = new Set(["root"]);
  const cases: [string, string[], SidebarFilter | undefined][] = [
    ["its repository is pinned", ["local:workspace:root"], undefined],
    ["only its worktree is pinned", ["local:workspace:child"], undefined],
    ["the filter keeps it without its worktrees", [], { query: "root", active: true, matches: 1, machines: new Map([["local", { shown: true, matched: false, workspaces: keptRoot, matchedWorkspaces: keptRoot, revealedWorkspaces: keptRoot, panes: new Set(["root:p"]), matchedPanes: new Set<string>() }]]) }],
  ];
  for (const [name, pins, filter] of cases) {
    it(`folds and unfolds a repository row's agents from its menu as from its row when ${name} (#3884)`, async () => {
      page.window.localStorage.setItem("pastir:sidebar-agent-tree", "true");
      setSidebarPins(pins);
      const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ error: "not_found" }, { status: 404 }), { preconnect: globalThis.fetch.preconnect }));
      try {
        const withAgents = (shown: SessionSnapshot): SessionSnapshot => ({ ...shown, panes: shown.panes.map((entry) => ({ ...entry, agent: "claude" })) });
        await draw(withAgents(roster([workspace("root", worktree(false)), workspace("child", worktree(true))])), TUI, true, { filter });
        expect(agentsUnder("root")).toEqual(["root:p"]);
        await act(async () => { row("root").click(); });
        expect(agentsUnder("root")).toEqual([]);
        await menuOf("root");
        expect(menuItem("fold").textContent?.trim()).toBe("Expand");
        await pressMenu("fold");
        expect(agentsUnder("root")).toEqual(["root:p"]);
        await act(async () => { row("root").click(); });
        await menuOf("root");
        await pressMenu("new-tab");
        expect(agentsUnder("root")).toEqual(["root:p"]);
        expect(page.window.localStorage.getItem("pastir:worktree-group-collapsed:local:r")).toBeNull();
      } finally {
        fetch.mockRestore();
      }
    });
  }

  it("says a folded repository row is open while the filter shows its own agents (#3884)", async () => {
    page.window.localStorage.setItem("pastir:sidebar-agent-tree", "true");
    page.window.localStorage.setItem("pastir:worktree-group-collapsed:local:r", "1");
    const kept = new Set(["root", "child"]);
    const filter: SidebarFilter = { query: "root", active: true, matches: 1, machines: new Map([["local", { shown: true, matched: false, workspaces: kept, matchedWorkspaces: new Set(["root"]), revealedWorkspaces: new Set<string>(), panes: new Set(["root:p", "child:p"]), matchedPanes: new Set(["root:p"]) }]]) };
    const withAgents = (shown: SessionSnapshot): SessionSnapshot => ({ ...shown, panes: shown.panes.map((entry) => ({ ...entry, agent: "claude" })) });
    await draw(withAgents(roster([workspace("root", worktree(false)), workspace("child", worktree(true))])), TUI, false, { filter });
    expect(agentsUnder("root")).toEqual(["root:p"]);
    expect(row("root").getAttribute("aria-expanded")).toBe("true");
    // the arrows follow what the row says: ArrowLeft folds the agents it shows, ArrowRight brings them back
    const arrow = async (key: string) => { await act(async () => { row("root").dispatchEvent(keyPress(key, false)); }); };
    await arrow("ArrowLeft");
    expect([row("root").getAttribute("aria-expanded"), agentsUnder("root")]).toEqual(["false", []]);
    await arrow("ArrowRight");
    expect([row("root").getAttribute("aria-expanded"), agentsUnder("root")]).toEqual(["true", ["root:p"]]);
  });

  const loadSidebarCss = () => {
    const style = page.window.document.createElement("style");
    style.textContent = `:root { --side-selected: rgb(42, 38, 33); --bg-hover: rgb(42, 38, 33); --bg-nav: rgb(18, 16, 14); }\n${readFileSync(join(import.meta.dir, "Sidebar.css"), "utf8")}`;
    page.window.document.head.appendChild(style);
  };

  it("keeps the workspace header highlighted when a selected agent's workspace or repository row is folded (#3884)", async () => {
    loadSidebarCss();
    page.window.localStorage.setItem("pastir:sidebar-agent-tree", "true");
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ error: "not_found" }, { status: 404 }), { preconnect: globalThis.fetch.preconnect }));
    try {
      const api = workspace("api");
      const root = workspace("root", worktree(false));
      const child = workspace("child", worktree(true));
      const snapshot: SessionSnapshot = {
        protocol: 22, version: "test", workspaces: [api, root, child], layouts: [], agents: [],
        tabs: [
          { tab_id: "api:t1", workspace_id: "api", label: "1", number: 1, pane_count: 1, focused: true, agent_status: "idle" },
          { tab_id: "api:t2", workspace_id: "api", label: "2", number: 2, pane_count: 1, focused: false, agent_status: "idle" },
          { tab_id: "root:t1", workspace_id: "root", label: "1", number: 1, pane_count: 1, focused: true, agent_status: "idle" },
          { tab_id: "child:t1", workspace_id: "child", label: "1", number: 1, pane_count: 1, focused: true, agent_status: "idle" },
        ],
        panes: [
          { pane_id: "api:claude", workspace_id: "api", tab_id: "api:t1", terminal_id: "t1", revision: 1, focused: true, agent: "claude", agent_status: "idle", title: "Claude" },
          { pane_id: "api:codex", workspace_id: "api", tab_id: "api:t2", terminal_id: "t2", revision: 1, focused: false, agent: "codex", agent_status: "idle", title: "Codex" },
          { pane_id: "root:claude", workspace_id: "root", tab_id: "root:t1", terminal_id: "t3", revision: 1, focused: true, agent: "claude", agent_status: "idle", title: "Root" },
          { pane_id: "child:claude", workspace_id: "child", tab_id: "child:t1", terminal_id: "t4", revision: 1, focused: true, agent: "claude", agent_status: "idle", title: "Child" },
        ],
      };
      const headerBg = (id: string) => window.getComputedStyle(page.one(`li[data-workspace="${id}"] > .workspace-header`)).backgroundColor;
      const groupOf = (id: string) => page.one(`li[data-workspace="${id}"]`);

      await draw(snapshot, TUI, true, { selectedPaneId: "api:claude" });
      expect(groupOf("api").classList.contains("is-selected")).toBe(true);
      expect(groupOf("api").classList.contains("has-selected-agent")).toBe(true);
      expect(page.one('li[data-agent-pane="api:claude"]').classList.contains("is-selected")).toBe(true);
      expect(headerBg("api")).toBe("transparent");

      // folding hides the selected agent row, so the workspace header itself takes the selection fill
      await act(async () => { page.one('li[data-workspace="api"] > .workspace-header .workspace-select').click(); });
      expect(agentsUnder("api")).toEqual([]);
      expect(groupOf("api").classList.contains("is-selected")).toBe(true);
      expect(groupOf("api").classList.contains("has-selected-agent")).toBe(false);
      expect(headerBg("api")).toBe("rgb(42, 38, 33)");

      // unfolding gives the fill back to the visible agent row
      await act(async () => { page.one('li[data-workspace="api"] > .workspace-header .workspace-select').click(); });
      expect(agentsUnder("api")).toEqual(["api:claude", "api:codex"]);
      expect(groupOf("api").classList.contains("has-selected-agent")).toBe(true);
      expect(headerBg("api")).toBe("transparent");

      // repository row with worktrees: folding while its own agent is selected highlights the repo header
      await draw(snapshot, TUI, true, { selectedPaneId: "root:claude" });
      expect(groupOf("root").classList.contains("has-selected-agent")).toBe(true);
      expect(headerBg("root")).toBe("transparent");
      await act(async () => { page.one('li[data-workspace="root"] > .workspace-header .workspace-select').click(); });
      expect(agentsUnder("root")).toEqual([]);
      expect(groupOf("root").classList.contains("is-selected")).toBe(true);
      expect(groupOf("root").classList.contains("has-selected-agent")).toBe(false);
      expect(headerBg("root")).toBe("rgb(42, 38, 33)");
    } finally {
      fetch.mockRestore();
    }
  });

  for (const [mode, configure] of [
    ["Agents under workspaces", () => { page.window.localStorage.setItem("pastir:sidebar-agent-tree", "true"); }],
    ["the sidebar switch's Workspaces view", () => {
      page.window.localStorage.setItem("pastir:sidebar-agent-tree", "false");
      page.window.localStorage.setItem("pastir:sidebar-list-switch", "true");
      page.window.localStorage.setItem("pastir:sidebar-lists", JSON.stringify("workspaces"));
    }],
  ] as const) {
    it(`keeps non-agent shell panes reachable under foldable workspace rows in ${mode} (#3884)`, async () => {
      loadSidebarCss();
      configure();
      const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ error: "not_found" }, { status: 404 }), { preconnect: globalThis.fetch.preconnect }));
      try {
        const api: WorkspaceInfo = { ...workspace("api"), active_tab_id: "api:t3", tab_count: 3, pane_count: 3 };
        const ops = workspace("ops");
        const root = workspace("root", worktree(false));
        const child: WorkspaceInfo = { ...workspace("child", worktree(true)), tab_count: 2, pane_count: 2 };
        const snapshot: SessionSnapshot = {
          protocol: 22, version: "test", workspaces: [api, ops, root, child], layouts: [], agents: [],
          tabs: [
            { tab_id: "api:t1", workspace_id: "api", label: "1", number: 1, pane_count: 1, focused: false, agent_status: "idle" },
            { tab_id: "api:t2", workspace_id: "api", label: "2", number: 2, pane_count: 1, focused: false, agent_status: "idle" },
            { tab_id: "api:t3", workspace_id: "api", label: "shell", number: 3, pane_count: 1, focused: true, agent_status: "idle" },
            { tab_id: "ops:t1", workspace_id: "ops", label: "1", number: 1, pane_count: 1, focused: true, agent_status: "idle" },
            { tab_id: "root:t1", workspace_id: "root", label: "1", number: 1, pane_count: 1, focused: true, agent_status: "idle" },
            { tab_id: "child:t1", workspace_id: "child", label: "1", number: 1, pane_count: 1, focused: true, agent_status: "idle" },
            { tab_id: "child:t2", workspace_id: "child", label: "2", number: 2, pane_count: 1, focused: false, agent_status: "idle" },
          ],
          panes: [
            { pane_id: "api:claude", workspace_id: "api", tab_id: "api:t1", terminal_id: "t1", revision: 1, focused: false, agent: "claude", agent_status: "idle", title: "Claude" },
            { pane_id: "api:codex", workspace_id: "api", tab_id: "api:t2", terminal_id: "t2", revision: 1, focused: false, agent: "codex", agent_status: "idle", title: "Codex" },
            { pane_id: "api:shell", workspace_id: "api", tab_id: "api:t3", terminal_id: "t3", revision: 1, focused: true, agent_status: "idle", title: "zsh" },
            { pane_id: "ops:shell", workspace_id: "ops", tab_id: "ops:t1", terminal_id: "t4", revision: 1, focused: true, agent_status: "idle", title: "bash" },
            { pane_id: "root:claude", workspace_id: "root", tab_id: "root:t1", terminal_id: "t5", revision: 1, focused: true, agent: "claude", agent_status: "idle", title: "Root" },
            { pane_id: "child:claude", workspace_id: "child", tab_id: "child:t1", terminal_id: "t6", revision: 1, focused: true, agent: "claude", agent_status: "idle", title: "Child agent" },
            { pane_id: "child:shell", workspace_id: "child", tab_id: "child:t2", terminal_id: "t7", revision: 1, focused: false, agent_status: "idle", title: "child-sh" },
          ],
        };
        const selected: string[] = [];
        const prefetched: string[] = [];
        const spying = new Proxy({}, { get: (_, name) => name === "selectPane" ? (id: string) => selected.push(id) : () => {} }) as AppActions;
        await draw(snapshot, TUI, true, { actions: spying, selectedPaneId: "ops:shell", pressPane: (_m, paneId) => prefetched.push(paneId) });

        // a shell-only workspace lists its shell too, as a row with the terminal mark, and its header folds like any other
        expect(agentsUnder("ops")).toEqual(["ops:shell"]);
        expect(page.one('li[data-workspace="ops"] > .workspace-header .workspace-select').getAttribute("aria-expanded")).toBe("true");
        expect(page.one('li[data-agent-pane="ops:shell"] .sidebar-mark svg').classList.contains("lucide-terminal")).toBe(true);
        await act(async () => { page.one('li[data-workspace="ops"] > .workspace-header .workspace-select').click(); });
        expect(selected).toEqual([]);
        expect(agentsUnder("ops")).toEqual([]);
        await act(async () => { page.one('li[data-workspace="ops"] > .workspace-header .workspace-select').click(); });
        await act(async () => { page.one<HTMLButtonElement>('li[data-agent-pane="ops:shell"] > .workspace-agent-select').click(); });
        expect(selected).toEqual(["ops:shell"]);

        // mixed workspace keeps click-to-fold on its header while listing its shell pane alongside its agents
        expect(agentsUnder("api")).toEqual(["api:claude", "api:codex", "api:shell"]);
        expect(agentsUnder("child")).toEqual(["child:claude", "child:shell"]);
        const shellRow = page.one('li[data-agent-pane="api:shell"]');
        const shellButton = page.one<HTMLButtonElement>('li[data-agent-pane="api:shell"] > .workspace-agent-select');
        expect(shellRow.querySelector(".agent-mark")).toBeNull();
        expect(shellRow.querySelector(".sidebar-status")).toBeNull();
        await act(async () => {
          shellButton.dispatchEvent(new window.Event("pointerdown", { bubbles: true }));
          shellButton.click();
        });
        expect(prefetched).toEqual([]);
        expect(selected).toEqual(["ops:shell", "api:shell"]);

        // nested worktree's shell pane is also directly reachable
        await act(async () => { page.one<HTMLButtonElement>('li[data-agent-pane="child:shell"] > .workspace-agent-select').click(); });
        expect(selected).toEqual(["ops:shell", "api:shell", "child:shell"]);

        // shell row's menu carries the tab actions without agent-only items
        expect(await menuOf("zsh")).toEqual(["move-workspace", "new-agent-tab", "rename-tab", "close-tab"]);

        // folding api puts all 3 child rows away without opening a pane, and highlights the header when api:shell is selected
        await draw(snapshot, TUI, true, { actions: spying, selectedPaneId: "api:shell" });
        const apiGroup = page.one('li[data-workspace="api"]');
        const apiHeader = page.one('li[data-workspace="api"] > .workspace-header');
        expect(apiGroup.classList.contains("has-selected-agent")).toBe(true);
        expect(window.getComputedStyle(apiHeader).backgroundColor).toBe("transparent");
        await act(async () => { page.one('li[data-workspace="api"] > .workspace-header .workspace-select').click(); });
        expect(selected).toEqual(["ops:shell", "api:shell", "child:shell"]);
        expect(agentsUnder("api")).toEqual([]);
        expect(apiGroup.querySelector(".workspace-fold-count")?.textContent).toBe("+3");
        expect(apiGroup.classList.contains("has-selected-agent")).toBe(false);
        expect(window.getComputedStyle(apiHeader).backgroundColor).toBe("rgb(42, 38, 33)");

        // filter matching only one agent does not leak unselected shell panes, while matching the workspace keeps them
        const agentOnlyFilter: SidebarFilter = {
          query: "claude", active: true, matches: 1,
          machines: new Map([["local", { shown: true, matched: false, workspaces: new Set(["api"]), matchedWorkspaces: new Set<string>(), revealedWorkspaces: new Set(["api"]), panes: new Set(["api:claude"]), matchedPanes: new Set(["api:claude"]) }]]),
        };
        await draw(snapshot, TUI, true, { actions: spying, selectedPaneId: "api:claude", filter: agentOnlyFilter });
        expect(agentsUnder("api")).toEqual(["api:claude"]);

        const workspaceFilter: SidebarFilter = {
          query: "api", active: true, matches: 1,
          machines: new Map([["local", { shown: true, matched: false, workspaces: new Set(["api"]), matchedWorkspaces: new Set(["api"]), revealedWorkspaces: new Set(["api"]), panes: new Set(["api:claude", "api:codex", "api:shell"]), matchedPanes: new Set(["api:claude", "api:codex", "api:shell"]) }]]),
        };
        await draw(snapshot, TUI, true, { actions: spying, selectedPaneId: "api:claude", filter: workspaceFilter });
        expect(agentsUnder("api")).toEqual(["api:claude", "api:codex", "api:shell"]);

        // filter matching only a sibling shell pane still renders that shell row and unfolds its workspace (#5438)
        page.window.localStorage.setItem("pastir:workspace-agents-folded:local", JSON.stringify(["api"]));
        const shellOnlyMatchFilter: SidebarFilter = {
          query: "zsh", active: true, matches: 1,
          machines: new Map([["local", { shown: true, matched: false, workspaces: new Set(["api", "ops"]), matchedWorkspaces: new Set<string>(), revealedWorkspaces: new Set(["api"]), panes: new Set(["api:shell", "ops:shell"]), matchedPanes: new Set(["api:shell"]) }]]),
        };
        await draw(snapshot, TUI, true, { actions: spying, selectedPaneId: "ops:shell", filter: shellOnlyMatchFilter });
        expect(agentsUnder("api")).toEqual(["api:shell"]);
        expect(page.one('li[data-agent-pane="api:shell"]').classList.contains("is-filter-context")).toBe(false);
        // the filter keeps ops and its shell pane: the shell-only workspace lists it, as the tree lists every pane kept
        expect(agentsUnder("ops")).toEqual(["ops:shell"]);
      } finally {
        fetch.mockRestore();
      }
    });
  }

  it("filters non-agent shell rows in MachineSidebar when the workspace tree is shown and excludes them otherwise (#5438)", async () => {
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ error: "not_found" }, { status: 404 }), { preconnect: globalThis.fetch.preconnect }));
    const activity = { seqs: () => new Map<string, number>(), status: () => undefined };
    const api: WorkspaceInfo = { ...workspace("api"), label: "checkout-api", active_tab_id: "api:t2", tab_count: 2, pane_count: 2 };
    const ops = workspace("ops");
    const snapshot: SessionSnapshot = {
      protocol: 22, version: "test", workspaces: [api, ops], layouts: [], agents: [],
      tabs: [
        { tab_id: "api:t1", workspace_id: "api", label: "1", number: 1, pane_count: 1, focused: false, agent_status: "idle" },
        { tab_id: "api:t2", workspace_id: "api", label: "release", number: 2, pane_count: 1, focused: true, agent_status: "idle" },
        { tab_id: "ops:t1", workspace_id: "ops", label: "ops-tab", number: 1, pane_count: 1, focused: true, agent_status: "idle" },
      ],
      panes: [
        { pane_id: "api:claude", workspace_id: "api", tab_id: "api:t1", terminal_id: "t1", revision: 1, focused: false, agent: "claude", agent_status: "idle", label: "Idempotent payments" },
        { pane_id: "api:shell", workspace_id: "api", tab_id: "api:t2", terminal_id: "t2", revision: 1, focused: true, agent_status: "idle", label: "Tag v1.4.0" },
        { pane_id: "ops:shell", workspace_id: "ops", tab_id: "ops:t1", terminal_id: "t3", revision: 1, focused: true, agent_status: "idle", label: "Deploy scripts" },
      ],
    };
    const machine = { id: "local", kind: "local", name: "Desk", enabled: true, state: "connected", snapshot, error: null, action_required: null, remote_pastir: null } as unknown as Machine;
    const frames: FrameRequestCallback[] = [];
    Object.defineProperty(page.window, "requestAnimationFrame", { configurable: true, value: (cb: FrameRequestCallback) => { frames.push(cb); return frames.length; } });
    const mountSidebar = async (stored: Record<string, string>) => {
      await page.render(null);
      frames.length = 0;
      page.window.localStorage.clear();
      page.window.localStorage.setItem("pastir:sidebar-filter-shown", "true");
      for (const [key, value] of Object.entries(stored)) page.window.localStorage.setItem(key, value);
      await page.render(createElement(SettingsProvider, null, createElement(ReorderContext.Provider, { value: new ReorderCoordinator() },
        createElement(MachineSidebar, {
          machines: [machine], selectedMachineId: "local", selectedPaneId: "ops:shell", activity, actions,
          appLayout: () => TUI, onSelect: () => {}, onNew: () => {}, onSetup: () => {}, onUsageLogin: () => {},
        }))));
      await act(async () => { for (const frame of frames.splice(0)) frame(0); });
    };
    const filterField = () => page.one<HTMLInputElement>(".sidebar-filter-input");
    const emptyMessage = () => [...page.container.querySelectorAll(".sidebar-filter-empty")].map((el) => el.textContent?.trim()).filter(Boolean);
    const suggestionValues = () => [...page.container.querySelectorAll<HTMLOptionElement>(".sidebar-filter datalist option")].map((option) => option.value);

    try {
      const treeConfigs: Record<string, string>[] = [
        { "pastir:sidebar-agent-tree": "true" },
        { "pastir:sidebar-agent-tree": "false", "pastir:sidebar-list-switch": "true", "pastir:sidebar-lists": JSON.stringify("workspaces") },
      ];
      for (const stored of treeConfigs) {
        await mountSidebar(stored);
        expect(suggestionValues()).toContain("Tag v1.4.0");
        expect(suggestionValues()).toContain("Deploy scripts");

        await page.type(filterField(), "Tag v1.4.0");
        expect(agentsUnder("api")).toEqual(["api:shell"]);
        expect(emptyMessage()).toEqual([]);

        await page.type(filterField(), "release");
        expect(agentsUnder("api")).toEqual(["api:shell"]);
        expect(emptyMessage()).toEqual([]);

        // a shell-only workspace's pane has a row with the tree on, so its title is searched too
        await page.type(filterField(), "Deploy scripts");
        expect(agentsUnder("api")).toEqual([]);
        expect(agentsUnder("ops")).toEqual(["ops:shell"]);
        expect(emptyMessage()).toEqual([]);
      }

      // Tree off: shell rows are not shown, so filtering by shell title or tab name reports no match.
      await mountSidebar({ "pastir:sidebar-agent-tree": "false", "pastir:sidebar-list-switch": "false" });
      expect(suggestionValues()).not.toContain("Tag v1.4.0");
      await page.type(filterField(), "Tag v1.4.0");
      expect(emptyMessage()[0]).toContain("No workspaces or agents match");

      // Agents-only switch view hides the workspace tree even if sidebarAgentTree is on.
      await mountSidebar({ "pastir:sidebar-agent-tree": "true", "pastir:sidebar-list-switch": "true", "pastir:sidebar-lists": JSON.stringify("agents") });
      expect(suggestionValues()).not.toContain("Tag v1.4.0");
      await page.type(filterField(), "Tag v1.4.0");
      expect(emptyMessage()[0]).toContain("No agents match");
    } finally {
      fetch.mockRestore();
    }
  });

  it("lets a TUI PC's rows be dragged and moved with Alt+arrows", async () => {
    const coordinator = await draw(roster([workspace("a"), workspace("b")]), TUI);
    const reorder = spyOn(coordinator, "reorder").mockImplementation(async () => undefined);
    expect(row("a").getAttribute("draggable")).toBe("true");
    expect(row("a").getAttribute("aria-keyshortcuts")).toBe("Alt+ArrowUp Alt+ArrowDown");
    await act(async () => row("a").dispatchEvent(keyPress("ArrowDown", true)));
    expect(reorder).toHaveBeenCalledTimes(1);
    expect(reorder.mock.calls[0]![2]).toEqual(["b", "a"]);
  });

  it("keeps a core PC's rows where the Herdr app put them, still draggable into half of the pane area", async () => {
    const coordinator = await draw(roster([workspace("a"), workspace("b")]), APP_CORE);
    const reorder = spyOn(coordinator, "reorder").mockImplementation(async () => undefined);
    expect(row("a").getAttribute("draggable")).toBe("true");
    expect(row("a").getAttribute("aria-keyshortcuts")).toBeNull();
    await act(async () => row("a").dispatchEvent(keyPress("ArrowDown", true)));
    expect(reorder).not.toHaveBeenCalled();
  });

  it("asks a TUI PC which unmarked rows are repositories, and a core PC not at all", async () => {
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      requested.push(url);
      const notCheckout = { status: 404, code: "not_git_worktree", message: "not a git worktree" };
      return url.startsWith("/api/worktree/inventory?")
        ? Response.json({ entries: new URL(url, "http://pc").searchParams.getAll("workspace_id").map((id) => ({ workspace_id: id, error: notCheckout })) })
        : Response.json({ error: "not_found" }, { status: 404 });
    }, { preconnect: globalThis.fetch.preconnect }));
    const asked = () => requested.filter((url) => /^\/api\/worktree\/(list|inventory)\?/.test(url));
    try {
      await draw(roster([workspace("a"), workspace("b")]), TUI, true);
      expect(asked()).toEqual(["/api/worktree/inventory?workspace_id=a&workspace_id=b"]);
      await page.render(null);

      requested = [];
      await draw(roster([workspace("a"), workspace("b")]), APP_CORE, true);
      expect(asked()).toEqual([]);
    } finally {
      fetch.mockRestore();
    }
  });

  const answerFor = (url: string, refusal: { code: string; message: string } | null): Response => {
    const listing = { source: { repo_key: "r", source_checkout_path: "/test-project" }, worktrees: [{ path: "/test-project", branch: "main", is_detached: false, open_workspace_id: "a" }] };
    if (url.startsWith("/api/worktree/inventory?")) return Response.json({ entries: [{ workspace_id: "a", ...(refusal ? { error: { status: 404, ...refusal } } : { listing }) }] });
    return refusal ? Response.json({ error: refusal }, { status: 404 }) : Response.json(listing);
  };
  const askedAbout = (id: string) => requested.filter((url) => url === `/api/worktree/list?workspace_id=${id}` || url === `/api/worktree/inventory?workspace_id=${id}`).length;

  it("keeps asking about a checkout after herdr dropped one poll's connection (#2726)", async () => {
    let dropped = false;
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      requested.push(url);
      return answerFor(url, dropped ? { code: "closed", message: "herdr closed the connection" } : null);
    }, { preconnect: globalThis.fetch.preconnect }));
    jest.useFakeTimers();
    const asked = () => askedAbout("a");
    const settle = async () => { for (let turn = 0; turn < 50; turn++) await act(async () => { await Promise.resolve(); }); };
    try {
      await draw(roster([workspace("a")]), TUI, true);
      await settle();
      expect(asked()).toBe(2);
      dropped = true;
      await act(async () => { jest.advanceTimersByTime(30_000); });
      await settle();
      expect(asked()).toBe(3);
      dropped = false;
      await act(async () => { jest.advanceTimersByTime(30_000); });
      await settle();
      expect(asked()).toBe(4);
    } finally {
      jest.useRealTimers();
      fetch.mockRestore();
    }
  });

  it("stops asking about a row whose folder stopped being a checkout (#2726)", async () => {
    let checkout = true;
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: string | URL | Request) => {
      const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
      requested.push(url);
      return answerFor(url, checkout ? null : { code: "not_git_worktree", message: "not a git worktree" });
    }, { preconnect: globalThis.fetch.preconnect }));
    jest.useFakeTimers();
    const asked = () => askedAbout("a");
    const settle = async () => { for (let turn = 0; turn < 50; turn++) await act(async () => { await Promise.resolve(); }); };
    try {
      await draw(roster([workspace("a")]), TUI, true);
      await settle();
      expect(asked()).toBe(2);
      checkout = false;
      await act(async () => { jest.advanceTimersByTime(30_000); });
      await settle();
      const afterRefusal = asked();
      expect(afterRefusal).toBe(3);
      for (let poll = 0; poll < 3; poll++) {
        await act(async () => { jest.advanceTimersByTime(30_000); });
        await settle();
      }
      expect(asked()).toBe(afterRefusal);
    } finally {
      jest.useRealTimers();
      fetch.mockRestore();
    }
  });

  it("offers Sort workspaces by name in a PC's menu, the head of its workspaces, where Pastir arranges them and the device drives", async () => {
    const activity = { seqs: () => new Map<string, number>(), status: () => undefined };
    const sorted: string[] = [];
    const pcMenu = async (offer: LayoutOffer, given: { watching?: boolean; sort?: AppActions["sortWorkspacesByName"]; workspaces?: number } = {}): Promise<(string | null)[]> => {
      const shown = roster([workspace("a"), workspace("b")].slice(0, given.workspaces ?? 2));
      const pc = (id: string, name: string) => ({ id, kind: id === "local" ? "local" : "ssh", name, enabled: true, state: "connected", snapshot: shown, error: null, action_required: null, remote_pastir: null }) as unknown as Machine;
      const sorting = new Proxy({ sortWorkspacesByName: given.sort === undefined ? (machineId: string) => { sorted.push(machineId); } : given.sort }, { get: (own, key) => key in own ? own[key as keyof typeof own] : () => {} }) as unknown as AppActions;
      await page.render(null);
      await page.render(createElement(SettingsProvider, null, createElement(ReorderContext.Provider, { value: new ReorderCoordinator() },
        createElement(MachineSidebar, {
          machines: [pc("local", "Desk"), pc("far", "Far")], selectedMachineId: "local", selectedPaneId: null, activity, actions: sorting, watching: given.watching,
          appLayout: () => offer, onSelect: () => {}, onNew: () => {}, onSetup: () => {}, onUsageLogin: () => {},
        }))));
      await act(async () => { page.one<HTMLButtonElement>('[aria-label="PC Far"] .machine-menu-reader').click(); });
      return menuButtons().map((item) => item.getAttribute("data-item"));
    };
    expect(await pcMenu(TUI)).toContain("sort-workspaces");
    await pressMenu("sort-workspaces");
    expect(sorted).toEqual(["far"]);
    expect(await pcMenu(PASTIR_CORE)).toContain("sort-workspaces");
    expect(await pcMenu(APP_CORE)).not.toContain("sort-workspaces");
    expect(await pcMenu(TUI, { watching: true })).not.toContain("sort-workspaces");
    expect(await pcMenu(TUI, { sort: null })).not.toContain("sort-workspaces");
    expect(await pcMenu(TUI, { workspaces: 1 })).not.toContain("sort-workspaces");
  });

  // the fork's tree: workspace → its branch (a repository's main checkout, a git folder) or its worktree → sessions
  const treeWorktree = (linked: boolean, path: string, repoKey = "r") => ({ is_linked_worktree: linked, repo_key: repoKey, repo_name: repoKey, repo_root: "/test-project", checkout_path: path }) as WorkspaceInfo["worktree"];
  const entry = (path: string, branch: string, linked: boolean, open: string) => ({ path, branch, label: open, is_linked_worktree: linked, is_bare: false, is_detached: false, is_prunable: false, open_workspace_id: open });
  const listings: Record<string, object> = {
    root: { source: { repo_key: "r", repo_name: "r", repo_root: "/test-project", source_checkout_path: "/test-project", source_workspace_id: "root" }, worktrees: [entry("/test-project", "feat/payments", false, "root"), entry("/test-project/.wt/child", "child", true, "child")] },
    child: { source: { repo_key: "r", repo_name: "r", repo_root: "/test-project", source_checkout_path: "/test-project", source_workspace_id: "root" }, worktrees: [entry("/test-project", "feat/payments", false, "root"), entry("/test-project/.wt/child", "child", true, "child")] },
    plain: { source: { repo_key: "p", repo_name: "p", repo_root: "/plain", source_checkout_path: "/plain", source_workspace_id: "plain" }, worktrees: [entry("/plain", "main", false, "plain")] },
  };
  const answerGit = () => spyOn(globalThis, "fetch").mockImplementation(Object.assign(async (input: string | URL | Request) => {
    const url = new URL(String(input instanceof Request ? input.url : input), "http://pastir.test/");
    if (url.pathname.endsWith("/worktree/inventory")) {
      return Response.json({ entries: url.searchParams.getAll("workspace_id").map((id) => id in listings ? { workspace_id: id, listing: listings[id] } : { workspace_id: id, error: { status: 400, code: "not_a_repository", message: "not git" } }) });
    }
    if (url.pathname.endsWith("/worktree/list")) {
      const id = url.searchParams.get("workspace_id") ?? "";
      return id in listings ? Response.json(listings[id]) : Response.json({ error: "not_a_repository", message: "not git" }, { status: 400 });
    }
    return Response.json({ error: "not_found" }, { status: 404 });
  }, { preconnect: globalThis.fetch.preconnect }));
  const until = async (shown: () => boolean): Promise<void> => {
    for (let turn = 0; turn < 200 && !shown(); turn++) await act(async () => { await new Promise((resolve) => setTimeout(resolve, 10)); });
    expect(shown()).toBe(true);
  };
  const checkoutUnder = (id: string) => page.container.querySelector(`li[data-workspace="${id}"] > .workspace-checkouts > li[data-checkout="${id}"] > .workspace-checkout-select .workspace-checkout-title`)?.textContent ?? null;

  it("draws each workspace as workspace → branch or worktree → sessions, and a shell as a session with the terminal mark (fork)", async () => {
    page.window.localStorage.setItem("pastir:sidebar-agent-tree", "true");
    const fetch = answerGit();
    try {
      const root = { ...workspace("root", treeWorktree(false, "/test-project")), label: "test-project" };
      const child = { ...workspace("child", treeWorktree(true, "/test-project/.wt/child")) };
      const plain = workspace("plain");
      const ops = workspace("ops");
      const shown = roster([root, child, plain, ops]);
      const snapshot: SessionSnapshot = { ...shown, panes: shown.panes.map((pane) => pane.workspace_id === "ops" ? { ...pane, title: "zsh" } : { ...pane, agent: "claude", title: `${pane.workspace_id} work` }) };
      const selected: string[] = [];
      const spying = new Proxy({}, { get: (_, name) => name === "selectPane" ? (id: string) => selected.push(id) : () => {} }) as AppActions;
      await draw(snapshot, TUI, true, { actions: spying, selectedPaneId: "ops:p" });
      await until(() => checkoutUnder("root") !== null && checkoutUnder("plain") !== null);

      // the repository's main checkout hangs its sessions under its branch; the row itself no longer says the branch at its end
      expect(checkoutUnder("root")).toBe("feat/payments");
      expect([...page.container.querySelectorAll('li[data-checkout="root"] li[data-agent-pane]')].map((row) => row.getAttribute("data-agent-pane"))).toEqual(["root:p"]);
      expect(page.container.querySelector('li[data-workspace="root"] > .workspace-header .workspace-branch-tail')).toBeNull();
      // the branch row is drawn above the worktrees, and goes on down to them
      expect(page.one('li[data-workspace="root"] > .workspace-checkouts').hasAttribute("data-more")).toBe(true);
      expect(page.one('li[data-checkout="root"] > .workspace-agents').hasAttribute("data-more")).toBe(false);
      // a worktree is the middle level itself: its sessions sit right under it
      expect(checkoutUnder("child")).toBeNull();
      expect(page.container.querySelector('li[data-workspace="child"] .workspace-checkout')).toBeNull();
      expect(agentsUnder("child")).toEqual(["child:p"]);
      // a git folder herdr did not mark gets its branch row too; a folder that is not a checkout gets none
      expect(checkoutUnder("plain")).toBe("main");
      expect(checkoutUnder("ops")).toBeNull();
      expect(page.container.querySelector('li[data-workspace="ops"] .workspace-checkout')).toBeNull();
      // a shell is a session row with the terminal mark
      expect(agentsUnder("ops")).toEqual(["ops:p"]);
      expect(page.one('li[data-agent-pane="ops:p"] .sidebar-mark svg').classList.contains("lucide-terminal")).toBe(true);
      // the branch row opens the workspace's pane; the sessions under it are still each their own row
      await act(async () => { page.one<HTMLButtonElement>('li[data-checkout="plain"] > .workspace-checkout-select').click(); });
      expect(selected).toEqual(["plain:p"]);
      await act(async () => { page.one<HTMLButtonElement>('li[data-agent-pane="root:p"] > .workspace-agent-select').click(); });
      expect(selected).toEqual(["plain:p", "root:p"]);
    } finally {
      fetch.mockRestore();
    }
  });

  it("marks sessions with Ctrl+click, closes them together from a marked row's menu, and a plain click drops the marks (fork)", async () => {
    page.window.localStorage.setItem("pastir:sidebar-agent-tree", "true");
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ error: "not_found" }, { status: 404 }), { preconnect: globalThis.fetch.preconnect }));
    try {
      const api: WorkspaceInfo = { ...workspace("api"), active_tab_id: "api:t1", tab_count: 3, pane_count: 4 };
      const snapshot: SessionSnapshot = {
        protocol: 22, version: "test", workspaces: [api], layouts: [], agents: [],
        tabs: [
          { tab_id: "api:t1", workspace_id: "api", label: "1", number: 1, pane_count: 1, focused: true, agent_status: "idle" },
          { tab_id: "api:t2", workspace_id: "api", label: "2", number: 2, pane_count: 1, focused: false, agent_status: "idle" },
          { tab_id: "api:t3", workspace_id: "api", label: "3", number: 3, pane_count: 2, focused: false, agent_status: "idle" },
        ],
        panes: [
          { pane_id: "api:a", workspace_id: "api", tab_id: "api:t1", terminal_id: "t1", revision: 1, focused: true, agent: "claude", agent_status: "idle", title: "A" },
          { pane_id: "api:b", workspace_id: "api", tab_id: "api:t2", terminal_id: "t2", revision: 1, focused: false, agent: "claude", agent_status: "idle", title: "B" },
          { pane_id: "api:c", workspace_id: "api", tab_id: "api:t3", terminal_id: "t3", revision: 1, focused: false, agent: "codex", agent_status: "idle", title: "C" },
          { pane_id: "api:d", workspace_id: "api", tab_id: "api:t3", terminal_id: "t4", revision: 1, focused: false, agent_status: "idle", title: "zsh" },
        ],
      };
      const selected: string[] = [];
      const closed: unknown[] = [];
      const spying = new Proxy({}, { get: (_, name) => name === "selectPane" ? (id: string) => selected.push(id) : name === "closeSessionsOf" ? (target: unknown) => closed.push(target) : () => {} }) as AppActions;
      await draw(snapshot, TUI, true, { actions: spying, selectedPaneId: "api:a" });
      const rowButton = (id: string) => page.one<HTMLButtonElement>(`li[data-agent-pane="${id}"] > .workspace-agent-select`);
      const ctrlClick = () => new window.MouseEvent("click", { bubbles: true, ctrlKey: true });
      const markedRows = () => [...page.container.querySelectorAll(".is-marked")].map((row) => row.getAttribute("data-agent-pane") ?? row.getAttribute("data-session-tab"));
      // Ctrl+click on B marks it beside the pane shown, A; nothing is selected by it
      await act(async () => { rowButton("api:b").dispatchEvent(ctrlClick()); });
      expect(markedRows()).toEqual(["api:a", "api:b"]);
      expect(selected).toEqual([]);
      // Ctrl+click on a pane of the split tab marks that pane alone; the split row is marked once every pane of it is
      await act(async () => { rowButton("api:c").dispatchEvent(ctrlClick()); });
      expect(markedRows()).toEqual(["api:a", "api:b", "api:c"]);
      await act(async () => { rowButton("api:d").dispatchEvent(ctrlClick()); });
      expect(markedRows()).toEqual(["api:a", "api:b", "api:t3", "api:c", "api:d"]);
      // Ctrl+click on a marked row takes it out again
      await act(async () => { rowButton("api:b").dispatchEvent(ctrlClick()); });
      expect(markedRows()).toEqual(["api:a", "api:t3", "api:c", "api:d"]);
      // a marked row's menu acts for the marks: the whole tab closes as a tab, and the pane shown alone
      expect(await menuOf("A")).toEqual(["unmark", "close-marked"]);
      expect(menuItem("close-marked").textContent).toContain("Close 3 sessions");
      await pressMenu("close-marked");
      expect(closed).toEqual([{ machineId: "local", tabIds: ["api:t1", "api:t3"], paneIds: [] }]);
      expect(markedRows()).toEqual([]);
      // marks again, then a plain click selects and drops them
      await act(async () => { rowButton("api:b").dispatchEvent(ctrlClick()); });
      expect(markedRows()).toEqual(["api:a", "api:b"]);
      await act(async () => { rowButton("api:c").click(); });
      expect(selected).toEqual(["api:c"]);
      expect(markedRows()).toEqual([]);
      // an unmarked row's menu is its own
      expect(await menuOf("B")).toContain("close-tab");
      // Shift+click marks from the row last clicked (C) down to D's split row, every pane of it; another from the same anchor redoes the range
      const shiftClick = () => new window.MouseEvent("click", { bubbles: true, shiftKey: true });
      await act(async () => { rowButton("api:d").dispatchEvent(shiftClick()); });
      expect(markedRows()).toEqual(["api:t3", "api:c", "api:d"]);
      await act(async () => { rowButton("api:a").dispatchEvent(shiftClick()); });
      expect(markedRows()).toEqual(["api:a", "api:b", "api:c"]);
      // Ctrl+click moves the anchor and the base the next range is laid over
      await act(async () => { rowButton("api:b").dispatchEvent(ctrlClick()); });
      await act(async () => { rowButton("api:d").dispatchEvent(shiftClick()); });
      expect(markedRows()).toEqual(["api:a", "api:b", "api:t3", "api:c", "api:d"]);
    } finally {
      fetch.mockRestore();
    }
  });

  it("groups a split tab's panes under one row named for the tab, which opens the pane in view (fork)", async () => {
    page.window.localStorage.setItem("pastir:sidebar-agent-tree", "true");
    const fetch = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => Response.json({ error: "not_found" }, { status: 404 }), { preconnect: globalThis.fetch.preconnect }));
    try {
      const api: WorkspaceInfo = { ...workspace("api"), active_tab_id: "api:t1", tab_count: 2, pane_count: 3 };
      const snapshot: SessionSnapshot = {
        protocol: 22, version: "test", workspaces: [api], layouts: [], agents: [],
        tabs: [
          { tab_id: "api:t1", workspace_id: "api", label: "1", number: 1, pane_count: 2, focused: true, agent_status: "idle" },
          { tab_id: "api:t2", workspace_id: "api", label: "2", number: 2, pane_count: 1, focused: false, agent_status: "idle" },
        ],
        panes: [
          { pane_id: "api:left", workspace_id: "api", tab_id: "api:t1", terminal_id: "t1", revision: 1, focused: true, agent: "claude", agent_status: "working", title: "Left agent" },
          { pane_id: "api:right", workspace_id: "api", tab_id: "api:t1", terminal_id: "t2", revision: 1, focused: false, agent_status: "idle", title: "zsh" },
          { pane_id: "api:solo", workspace_id: "api", tab_id: "api:t2", terminal_id: "t3", revision: 1, focused: false, agent: "codex", agent_status: "idle", title: "Solo agent" },
        ],
      };
      const selected: string[] = [];
      const spying = new Proxy({}, { get: (_, name) => name === "selectPane" ? (id: string) => selected.push(id) : () => {} }) as AppActions;
      await draw(snapshot, TUI, true, { actions: spying, selectedPaneId: "api:solo" });
      const split = page.one('li[data-workspace="api"] > .workspace-agents > li[data-session-tab="api:t1"]');
      expect(split.querySelector(".workspace-session-title")?.textContent).toBe("Tab 1");
      expect(split.querySelector(".workspace-session-count")?.textContent).toBe("2");
      expect([...split.querySelectorAll("li[data-agent-pane]")].map((row) => row.getAttribute("data-agent-pane"))).toEqual(["api:left", "api:right"]);
      // a pane under the split row does not repeat the tab in its place line
      expect(split.querySelector('li[data-agent-pane="api:left"] .workspace-agent-place')).toBeNull();
      // the one-pane tab is its pane's row alone, beside the split row
      expect(page.container.querySelector('li[data-workspace="api"] > .workspace-agents > li[data-agent-pane="api:solo"]')).not.toBeNull();
      expect(page.one('li[data-agent-pane="api:solo"] .workspace-agent-place').textContent).toBe("Tab 2");
      // the split row's status is its agents'; it opens the pane in view (the focused one), and each pane is still its own row
      expect(split.querySelector(":scope > .workspace-session-select .sidebar-status")).not.toBeNull();
      await act(async () => { split.querySelector<HTMLButtonElement>(":scope > .workspace-session-select")!.click(); });
      expect(selected).toEqual(["api:left"]);
      await act(async () => { page.one<HTMLButtonElement>('li[data-agent-pane="api:right"] > .workspace-agent-select').click(); });
      expect(selected).toEqual(["api:left", "api:right"]);
    } finally {
      fetch.mockRestore();
    }
  });
});
