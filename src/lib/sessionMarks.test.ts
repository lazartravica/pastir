import { describe, expect, it } from "bun:test";
import { closePlan, markedTabs, prunedMarks, rangedMarks, readSessionsDrag, reorderPlan, sessionsDragData, toggledMarks } from "./sessionMarks.ts";

const pane = (pane_id: string, tab_id: string) => ({ pane_id, tab_id });

describe("session marks", () => {
  it("seeds the first Ctrl+click with the shown pane, toggles rows, and drops marks on another PC", () => {
    const first = toggledMarks(null, "m", ["b"], "a");
    expect(first).toEqual({ machineId: "m", paneIds: ["a", "b"] });
    expect(toggledMarks(first, "m", ["b"], "a")).toEqual({ machineId: "m", paneIds: ["a"] });
    expect(toggledMarks(first, "m", ["c", "d"], "a")?.paneIds).toEqual(["a", "b", "c", "d"]);
    // the shown pane itself as the first mark marks it alone
    expect(toggledMarks(null, "m", ["a"], "a")).toEqual({ machineId: "m", paneIds: ["a"] });
    expect(toggledMarks({ machineId: "m", paneIds: ["a"] }, "m", ["a"], "a")).toBeNull();
    expect(toggledMarks(first, "other", ["x"], null)).toEqual({ machineId: "other", paneIds: ["x"] });
  });

  it("marks the range between the anchor and the clicked row, over what the base already had", () => {
    const order = ["a", "b", "c", "d", "e"];
    expect(rangedMarks("m", [], order, "b", ["d"])).toEqual({ machineId: "m", paneIds: ["b", "c", "d"] });
    expect(rangedMarks("m", [], order, "d", ["b"])).toEqual({ machineId: "m", paneIds: ["b", "c", "d"] });
    // a split row's panes stretch the range to cover them all; the base stays whatever the range was redone from
    expect(rangedMarks("m", ["e"], order, "a", ["b", "c"])).toEqual({ machineId: "m", paneIds: ["e", "a", "b", "c"] });
    expect(rangedMarks("m", [], order, null, ["c"])).toEqual({ machineId: "m", paneIds: ["c"] });
    expect(rangedMarks("m", [], order, "gone", ["c"])).toEqual({ machineId: "m", paneIds: ["c"] });
    expect(rangedMarks("m", [], order, null, ["gone"])).toBeNull();
  });

  it("prunes marks to the panes the PC still lists", () => {
    const marks = { machineId: "m", paneIds: ["a", "b"] };
    expect(prunedMarks(marks, "m", [pane("a", "t1"), pane("b", "t2")])).toBe(marks);
    expect(prunedMarks(marks, "m", [pane("b", "t2")])).toEqual({ machineId: "m", paneIds: ["b"] });
    expect(prunedMarks(marks, "m", [])).toBeNull();
    expect(prunedMarks(marks, "other", [])).toBe(marks);
  });

  it("closes whole tabs as tabs and the rest as panes", () => {
    const panes = [pane("a", "t1"), pane("b", "t2"), pane("c", "t2"), pane("d", "t3")];
    expect(closePlan(panes, new Set(["a", "b", "d"]))).toEqual({ tabs: ["t1", "t3"], panes: ["b"] });
    expect(closePlan(panes, new Set(["b", "c"]))).toEqual({ tabs: ["t2"], panes: [] });
    expect(markedTabs(panes, new Set(["c", "d", "a"]))).toEqual(["t1", "t2", "t3"]);
  });

  it("plans the tab moves that put the marked tabs together at the drop", () => {
    const order = ["t1", "t2", "t3", "t4", "t5"];
    const apply = (moves: { tabId: string; insertIndex: number }[]) => {
      let running = [...order];
      for (const move of moves) {
        const source = running.indexOf(move.tabId);
        const target = move.insertIndex > source ? move.insertIndex - 1 : move.insertIndex;
        running.splice(source, 1);
        running.splice(target, 0, move.tabId);
      }
      return running;
    };
    expect(apply(reorderPlan(order, ["t1", "t4"], "t5", "after"))).toEqual(["t2", "t3", "t5", "t1", "t4"]);
    expect(apply(reorderPlan(order, ["t5", "t3"], "t1", "before"))).toEqual(["t3", "t5", "t1", "t2", "t4"]);
    expect(apply(reorderPlan(order, ["t2"], "t4", "before"))).toEqual(["t1", "t3", "t2", "t4", "t5"]);
    expect(reorderPlan(order, ["t1", "t2"], "t3", "before")).toEqual([]);
    expect(reorderPlan(order, ["t1", "t2"], "t2", "after")).toEqual([]);
    expect(reorderPlan(order, ["t9"], "t2", "after")).toEqual([]);
  });

  it("carries the marks through a drag as JSON", () => {
    expect(readSessionsDrag(sessionsDragData({ machineId: "m", paneIds: ["a", "b"] }))).toEqual({ machineId: "m", paneIds: ["a", "b"] });
    expect(readSessionsDrag("nope")).toBeNull();
    expect(readSessionsDrag(JSON.stringify({ machine_id: "m", pane_ids: [] }))).toBeNull();
  });
});
