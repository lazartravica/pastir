import { describe, expect, it } from "bun:test";

import type { ConversationTurn } from "../../shared/protocol.ts";
import { conversationPeek, conversationPeekRows, peekTail } from "./sessionPeek.ts";

const turns: ConversationTurn[] = [
  { role: "user", ts: null, parts: [{ kind: "text", text: "  Fix the\n\nfailing test  " }, { kind: "image", media_type: "image/png", ref: "r" }] },
  { role: "assistant", ts: null, parts: [
    { kind: "thinking", text: "private" },
    { kind: "text", text: "Looking at **the test** first.\n\n\n\nThen the fix." },
    { kind: "tool", name: "Read", summary: "Read src/a.test.ts", input: "", output: "", state: "ok" },
    { kind: "tool", name: "Bash", summary: "", input: "", output: "", error: true },
    { kind: "tool", name: "Edit", summary: "Edit src/a.ts", input: "", output: "", state: "pending" },
  ] },
  { role: "user", ts: null, parts: [{ kind: "shell", command: "git status " }] },
];

describe("conversationPeekRows", () => {
  it("keeps the words and the tool lines, drops thinking and images, marks a failed and a pending call", () => {
    expect(conversationPeekRows(turns)).toEqual([
      { role: "user", text: "Fix the failing test" },
      { role: "agent", text: "Looking at the test first.\n\nThen the fix." },
      { role: "tool", text: "Read src/a.test.ts" },
      { role: "tool", text: "Bash ✗" },
      { role: "tool", text: "Edit src/a.ts …" },
      { role: "tool", text: "$ git status" },
    ]);
  });

  it("cuts a long prompt to one breath", () => {
    const text = conversationPeekRows([{ role: "user", ts: null, parts: [{ kind: "text", text: "word ".repeat(100) }] }])[0]!.text;
    expect(text.length).toBeLessThanOrEqual(240);
    expect(text.endsWith("…")).toBe(true);
  });
});

describe("peekTail", () => {
  const rows = [{ role: "agent" as const, text: "one\ntwo\nthree\nfour" }, { role: "tool" as const, text: "Read x" }, { role: "agent" as const, text: "done" }];

  it("keeps whole rows from the end while they fit", () => {
    expect(peekTail(rows, 6)).toEqual(rows);
    expect(peekTail(rows, 2)).toEqual(rows.slice(1));
  });

  it("cuts the oldest kept row to its last lines, marked", () => {
    expect(peekTail(rows, 4)).toEqual([{ role: "agent", text: "…three\nfour" }, rows[1]!, rows[2]!]);
  });

  it("counts a long line as the lines it wraps to, and keeps its end", () => {
    const long = { role: "agent" as const, text: "a".repeat(10) + "b".repeat(10) };
    expect(peekTail([long], 1, 10)).toEqual([{ role: "agent", text: "…" + "b".repeat(10) }]);
    expect(peekTail([long], 2, 10)).toEqual([long]);
  });

  it("keeps the last prompt whatever follows it, the end of what followed, and the earlier rows only in the room left", () => {
    expect(conversationPeek(turns, 3)).toEqual([{ role: "user", text: "Fix the failing test" }, { role: "tool", text: "Edit src/a.ts …" }, { role: "tool", text: "$ git status" }]);
    const long: ConversationTurn[] = [
      { role: "user", ts: null, parts: [{ kind: "text", text: "earlier ask" }] },
      { role: "assistant", ts: null, parts: [{ kind: "text", text: "earlier answer" }] },
      { role: "user", ts: null, parts: [{ kind: "text", text: "the ask" }] },
      { role: "assistant", ts: null, parts: [{ kind: "text", text: "one\ntwo\nthree\nfour\nfive" }] },
    ];
    expect(conversationPeek(long, 3)).toEqual([{ role: "user", text: "the ask" }, { role: "agent", text: "…four\nfive" }]);
    expect(conversationPeek(long, 9)).toEqual([{ role: "user", text: "earlier ask" }, { role: "agent", text: "earlier answer" }, { role: "user", text: "the ask" }, { role: "agent", text: "one\ntwo\nthree\nfour\nfive" }]);
    expect(conversationPeek(long.slice(0, 3), 4)).toEqual([{ role: "user", text: "earlier ask" }, { role: "agent", text: "earlier answer" }, { role: "user", text: "the ask" }]);
  });
});
