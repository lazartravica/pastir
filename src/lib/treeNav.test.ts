import { describe, expect, it } from "bun:test";

import { assignMnemonics, stepTree, type TreeRow } from "./treeNav.ts";

const row = (id: string, depth: number, expanded: boolean | null = null): TreeRow => ({ id, name: id, depth, expanded });

// toolshed (open) › main (branch) › two agents; ehom (folded); notes (no sessions)
const ROWS: TreeRow[] = [row("toolshed", 1, true), row("main", 2), row("agent-a", 3), row("agent-b", 3), row("ehom", 1, false), row("notes", 1)];

describe("stepTree", () => {
  it("walks up and down without wrapping", () => {
    expect(stepTree(ROWS, 0, "ArrowDown")).toEqual({ kind: "focus", index: 1 });
    expect(stepTree(ROWS, 5, "ArrowDown")).toBeNull();
    expect(stepTree(ROWS, 0, "ArrowUp")).toBeNull();
    expect(stepTree(ROWS, 3, "ArrowUp")).toEqual({ kind: "focus", index: 2 });
  });
  it("Home and End go to the ends", () => {
    expect(stepTree(ROWS, 3, "Home")).toEqual({ kind: "focus", index: 0 });
    expect(stepTree(ROWS, 3, "End")).toEqual({ kind: "focus", index: 5 });
    expect(stepTree(ROWS, 0, "Home")).toBeNull();
  });
  it("Right opens a folded row and steps into an open one", () => {
    expect(stepTree(ROWS, 4, "ArrowRight")).toEqual({ kind: "fold", index: 4, open: true });
    expect(stepTree(ROWS, 0, "ArrowRight")).toEqual({ kind: "focus", index: 1 });
    expect(stepTree(ROWS, 1, "ArrowRight")).toEqual({ kind: "focus", index: 2 });
    expect(stepTree(ROWS, 3, "ArrowRight")).toBeNull();
    expect(stepTree(ROWS, 5, "ArrowRight")).toBeNull();
  });
  it("Left folds an open row and steps out to the parent otherwise", () => {
    expect(stepTree(ROWS, 0, "ArrowLeft")).toEqual({ kind: "fold", index: 0, open: false });
    expect(stepTree(ROWS, 3, "ArrowLeft")).toEqual({ kind: "focus", index: 1 });
    expect(stepTree(ROWS, 1, "ArrowLeft")).toEqual({ kind: "focus", index: 0 });
    expect(stepTree(ROWS, 4, "ArrowLeft")).toBeNull();
  });
  it("a cursor off the list lands on the first row", () => {
    expect(stepTree(ROWS, -1, "ArrowDown")).toEqual({ kind: "focus", index: 0 });
    expect(stepTree([], -1, "ArrowDown")).toBeNull();
  });
});

describe("assignMnemonics", () => {
  const keys = (names: string[]) => Object.fromEntries(assignMnemonics(names.map((name, index) => ({ id: String(index), name }))));
  it("takes a word's initial, the next word's when the first is taken, then any letter of the name", () => {
    expect(keys(["toolshed", "Muse widget voice notes", "Microplan Gantt chart", "main", "mamma"])).toEqual({ "0": "t", "1": "m", "2": "g", "3": "a", "4": "s" });
  });
  it("gives a name with nothing left a home-row key, after every named row has its own", () => {
    // "a" wants a and finds it taken by the row above it; it must not take s before "s" below claims it
    expect(keys(["a", "a", "s"])).toEqual({ "0": "a", "1": "d", "2": "s" });
  });
  it("reads case and punctuation past", () => {
    expect(keys(["Our House", "feat/tree-nav"])).toEqual({ "0": "o", "1": "f" });
    expect(keys(["🏠 home", "home"])).toEqual({ "0": "h", "1": "o" });
  });
  it("leaves a row without a key once the keyboard is spent", () => {
    const many = Array.from({ length: 40 }, (_, index) => `row ${index}`);
    const assigned = assignMnemonics(many.map((name, index) => ({ id: String(index), name })));
    expect(assigned.size).toBe(36);
    expect(new Set(assigned.values()).size).toBe(36);
  });
});
