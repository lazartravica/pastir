import { describe, expect, it } from "bun:test";

import type { SessionSnapshot } from "../shared/protocol.ts";
import { AgentChanges } from "./agent-changes.ts";

const snapshot = (status: "working" | "idle" | "done", seq: number): SessionSnapshot => ({
  panes: [{ pane_id: "p1", workspace_id: "w1", tab_id: "t1", terminal_id: "term1", revision: 1, focused: false, agent: "claude", agent_status: status }],
  agents: [{ pane_id: "p1", terminal_id: "term1", workspace_id: "w1", tab_id: "t1", agent: "claude", agent_status: status, cwd: null, state_change_seq: seq }],
} as unknown as SessionSnapshot);

describe("the time an agent worked", () => {
  it("adds up the working stretches the status frames close, and says when the agent was first seen", () => {
    let now = 1_000;
    const changes = new AgentChanges(null, () => now);
    expect(changes.snapshot("local", snapshot("idle", 1), true).panes[0]).toMatchObject({ seen_at: 1_000 });
    now = 5_000;
    expect(changes.status("local", "p1", "working")).toBe(5_000);
    now = 65_000;
    expect(changes.status("local", "p1", "idle")).toBe(65_000);
    let pane = changes.snapshot("local", snapshot("idle", 3), true).panes[0]!;
    expect(pane).toMatchObject({ changed_at: 65_000, worked_ms: 60_000, seen_at: 1_000 });
    now = 70_000;
    changes.status("local", "p1", "working");
    now = 100_000;
    // the stretch under way is not counted until it ends: the reader adds now - changed_at
    pane = changes.snapshot("local", snapshot("working", 5), true).panes[0]!;
    expect(pane).toMatchObject({ changed_at: 70_000, worked_ms: 60_000 });
    now = 130_000;
    changes.status("local", "p1", "done");
    expect(changes.snapshot("local", snapshot("done", 7), true).panes[0]).toMatchObject({ worked_ms: 120_000 });
  });

  it("counts a stretch a snapshot alone saw end, and starts over with a new herdr run", () => {
    let now = 1_000;
    const changes = new AgentChanges(null, () => now);
    changes.snapshot("local", snapshot("working", 1), true);
    now = 31_000;
    expect(changes.snapshot("local", snapshot("idle", 2), true).panes[0]).toMatchObject({ changed_at: 31_000, worked_ms: 30_000, seen_at: 1_000 });
    now = 40_000;
    const fresh = changes.snapshot("local", snapshot("idle", 1), true).panes[0]!;
    expect(fresh.worked_ms).toBeUndefined();
    expect(fresh.seen_at).toBe(40_000);
  });

  it("drops the times a remote PC's own server named and tells its own", () => {
    const changes = new AgentChanges(null, () => 9_000);
    const theirs = snapshot("idle", 1);
    theirs.panes[0] = { ...theirs.panes[0]!, changed_at: 1, worked_ms: 2, seen_at: 3 };
    const pane = changes.snapshot("remote", theirs, true).panes[0]!;
    expect(pane.changed_at).toBeUndefined();
    expect(pane.worked_ms).toBeUndefined();
    expect(pane.seen_at).toBe(9_000);
  });
});
