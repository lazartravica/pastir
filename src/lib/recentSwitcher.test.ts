import { describe, expect, it } from "bun:test";

import type { Machine } from "../../shared/machines.ts";
import type { HerdrPane, SessionSnapshot, WorkspaceInfo } from "../../shared/protocol.ts";
import { heldModifiersOf, holdsAModifier, openingIndex, releasesHold, sanitizeSwitcherCommit, sanitizeSwitcherScope, stepIndex, switcherEntries } from "./recentSwitcher.ts";

const pane = (id: string, workspace = "w1"): HerdrPane => ({ pane_id: id, workspace_id: workspace, tab_id: `t-${id}`, terminal_id: `term-${id}`, revision: 1, focused: false, label: id, agent_status: "idle" });
const workspace = (id: string): WorkspaceInfo => ({ workspace_id: id, label: id, active_tab_id: "t1", focused: false, number: 1, pane_count: 1, tab_count: 1, agent_status: "idle" });
function machine(id: string, panes: HerdrPane[], state: Machine["state"] = "connected"): Machine {
  return { id, name: id, kind: id === "local" ? "local" : "ssh", enabled: true, state, error: null,
    snapshot: { panes, workspaces: [workspace("w1"), workspace("w2")], tabs: [], agents: [], layouts: [] } as unknown as SessionSnapshot };
}
const local = machine("local", [pane("a"), pane("b"), pane("c", "w2")]);
const remote = machine("remote", [pane("r1"), pane("r2")]);
const away = machine("away", [pane("x")], "disconnected");
const machines = [local, remote, away];
const ids = (rows: { machineId: string; paneId: string }[]) => rows.map((row) => `${row.machineId}/${row.paneId}`);

describe("switcherEntries", () => {
  it("lists the shown session first, the recent ones newest first, then the rest in the PCs' order", () => {
    const recent = [{ machineId: "local", paneId: "a" }, { machineId: "remote", paneId: "r2" }, { machineId: "local", paneId: "c" }];
    expect(ids(switcherEntries(machines, recent, { machineId: "local", paneId: "a" }, "everywhere"))).toEqual(["local/a", "remote/r2", "local/c", "local/b", "remote/r1"]);
  });

  it("leaves out a PC that is away, a pane that is gone, and anything past the limit", () => {
    const recent = [{ machineId: "away", paneId: "x" }, { machineId: "local", paneId: "gone" }, { machineId: "remote", paneId: "r1" }];
    expect(ids(switcherEntries(machines, recent, null, "everywhere", 3))).toEqual(["remote/r1", "local/a", "local/b"]);
  });

  it("keeps the walk on this PC or in this workspace when asked", () => {
    const recent = [{ machineId: "remote", paneId: "r2" }, { machineId: "local", paneId: "c" }, { machineId: "local", paneId: "b" }];
    expect(ids(switcherEntries(machines, recent, { machineId: "local", paneId: "a" }, "pc"))).toEqual(["local/a", "local/c", "local/b"]);
    expect(ids(switcherEntries(machines, recent, { machineId: "local", paneId: "a" }, "workspace"))).toEqual(["local/a", "local/b"]);
    // nothing shown: a scope has nothing to narrow to, so every PC's sessions are listed
    expect(ids(switcherEntries(machines, recent, null, "workspace"))).toEqual(["remote/r2", "local/c", "local/b", "local/a", "remote/r1"]);
  });
});

describe("the walk", () => {
  it("opens on the session before the shown one forwards and on the oldest backwards, and wraps", () => {
    expect(openingIndex(5, 1)).toBe(1);
    expect(openingIndex(5, -1)).toBe(4);
    expect(openingIndex(1, 1)).toBe(0);
    expect(stepIndex(3, 2, 1)).toBe(0);
    expect(stepIndex(3, 0, -1)).toBe(2);
    expect(stepIndex(0, 0, 1)).toBe(0);
  });

  it("lands on the keyup of a held modifier other than Shift", () => {
    const held = heldModifiersOf({ ctrlKey: true, altKey: false, shiftKey: true, metaKey: false });
    expect(holdsAModifier(held)).toBe(true);
    expect(releasesHold("Control", held)).toBe(true);
    expect(releasesHold("Shift", held)).toBe(false);
    expect(releasesHold("Meta", held)).toBe(false);
    expect(releasesHold("Meta", heldModifiersOf({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: true }))).toBe(true);
    expect(releasesHold("AltGraph", heldModifiersOf({ ctrlKey: false, altKey: true, shiftKey: false, metaKey: false }))).toBe(true);
    // Shift alone, or a button: nothing held, so Enter lands instead
    expect(holdsAModifier(heldModifiersOf({ ctrlKey: false, altKey: false, shiftKey: true, metaKey: false }))).toBe(false);
  });

  it("reads the settings back, falling back on the default", () => {
    expect(sanitizeSwitcherScope("pc", "everywhere")).toBe("pc");
    expect(sanitizeSwitcherScope("elsewhere", "everywhere")).toBe("everywhere");
    expect(sanitizeSwitcherCommit("enter", "release")).toBe("enter");
    expect(sanitizeSwitcherCommit(1, "release")).toBe("release");
  });
});
