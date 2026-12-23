import { describe, expect, it } from "bun:test";

import type { HerdrPane } from "../shared/protocol.ts";
import { createShellWatch, shellBusy, shellPanes, type ProcessFacts } from "./shell-busy.ts";

const pane = (id: string, agent: string | null = null, status: HerdrPane["agent_status"] = "idle", extra: Partial<HerdrPane> = {}): HerdrPane =>
  ({ pane_id: id, workspace_id: "w1", tab_id: `t-${id}`, terminal_id: `term-${id}`, revision: 1, focused: false, agent_status: status, ...(agent ? { agent } : {}), ...extra });

describe("shellBusy", () => {
  it("reads a foreground process group other than the shell's as a command running", () => {
    expect(shellBusy({ shell_pid: 100, foreground_process_group_id: 100 })).toBe(false);
    expect(shellBusy({ shell_pid: 100, foreground_process_group_id: 231 })).toBe(true);
  });
  it("falls back on the processes listed in front, and never trusts a terminal with no shell", () => {
    expect(shellBusy({ shell_pid: 100, foreground_processes: [{ name: "zsh", pid: 100 }] })).toBe(false);
    expect(shellBusy({ shell_pid: 100, foreground_processes: [{ name: "make", pid: 400 }] })).toBe(true);
    expect(shellBusy({ shell_pid: null, foreground_process_group_id: 231 })).toBe(false);
    expect(shellBusy(undefined)).toBe(false);
  });
  it("asks about the shells alone", () => {
    expect(shellPanes([pane("a"), pane("b", "claude", "working"), pane("c", null, "idle", { acp_child: true })]).map((p) => p.pane_id)).toEqual(["a"]);
  });
});

describe("the shell watch", () => {
  const snapshot = (...panes: HerdrPane[]) => ({ panes });
  it("marks a shell working while a command holds it, tells the change once, and goes back to the reported status", async () => {
    const infos = new Map<string, ProcessFacts>();
    const told: [string, string][] = [];
    const watch = createShellWatch({ processInfo: async (id) => infos.get(id), tell: (id, status) => { told.push([id, status]); } });
    expect(watch.apply(snapshot(pane("sh"), pane("ag", "claude", "working"))).panes.map((p) => p.agent_status)).toEqual(["idle", "working"]);
    infos.set("sh", { shell_pid: 10, foreground_process_group_id: 55 });
    await watch.tick();
    await watch.tick();
    expect(told).toEqual([["sh", "working"]]);
    expect(watch.busy("sh")).toBe(true);
    expect(watch.apply(snapshot(pane("sh"), pane("ag", "claude", "working"))).panes.map((p) => p.agent_status)).toEqual(["working", "working"]);
    infos.set("sh", { shell_pid: 10, foreground_process_group_id: 10 });
    await watch.tick();
    expect(told).toEqual([["sh", "working"], ["sh", "idle"]]);
    expect(watch.apply(snapshot(pane("sh"))).panes[0]!.agent_status).toBe("idle");
  });

  it("never asks about an agent's pane, forgets a pane that went, and keeps a refused answer out", async () => {
    const asked: string[] = [];
    const told: [string, string][] = [];
    const watch = createShellWatch({ processInfo: async (id) => { asked.push(id); if (id === "bad") throw new Error("gone"); return { shell_pid: 1, foreground_process_group_id: 2 }; }, tell: (id, status) => { told.push([id, status]); } });
    watch.apply(snapshot(pane("sh"), pane("bad"), pane("ag", "codex", "idle")));
    await watch.tick();
    expect(asked.sort()).toEqual(["bad", "sh"]);
    expect(told).toEqual([["sh", "working"]]);
    watch.apply(snapshot(pane("ag", "codex", "idle")));
    expect(watch.busy("sh")).toBe(false);
    asked.length = 0;
    await watch.tick();
    expect(asked).toEqual([]);
  });

  it("reports a shell that reported unknown as working too, and leaves one that is not asked yet alone", async () => {
    const told: [string, string][] = [];
    const watch = createShellWatch({ processInfo: async () => ({ shell_pid: 1, foreground_process_group_id: 7 }), tell: (id, status) => { told.push([id, status]); } });
    watch.apply(snapshot(pane("sh", null, "unknown")));
    expect(watch.busy("sh")).toBe(false);
    await watch.tick();
    expect(told).toEqual([["sh", "working"]]);
  });
});
