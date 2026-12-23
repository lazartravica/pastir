import { describe, expect, it } from "bun:test";

import { agoLabel, peekLines, workedLabel, workedMs } from "./workedTime.ts";

describe("workedMs", () => {
  it("adds the stretch under way to what the hub settled, and never counts a clock skew backwards", () => {
    expect(workedMs({ agent_status: "working", worked_ms: 60_000, changed_at: 1_000 }, 31_000)).toBe(90_000);
    expect(workedMs({ agent_status: "idle", worked_ms: 60_000, changed_at: 1_000 }, 31_000)).toBe(60_000);
    expect(workedMs({ agent_status: "working", changed_at: 50_000 }, 31_000)).toBe(0);
    expect(workedMs({ agent_status: "working", changed_at: 1_000 }, 31_000)).toBe(30_000);
    expect(workedMs({ agent_status: "idle" }, 31_000)).toBeNull();
  });
});

describe("workedLabel", () => {
  it("says minutes, then hours and minutes, then days and hours, and nothing under a minute", () => {
    expect(workedLabel(null)).toBeNull();
    expect(workedLabel(59_000)).toBeNull();
    expect(workedLabel(60_000)).toBe("1m");
    expect(workedLabel(59 * 60_000)).toBe("59m");
    expect(workedLabel(65 * 60_000)).toBe("1h 05m");
    expect(workedLabel(27 * 3_600_000)).toBe("1d 3h");
    expect(agoLabel(undefined, 0)).toBeNull();
    expect(agoLabel(10_000, 20_000)).toBe("<1m");
    expect(agoLabel(0, 3 * 60_000)).toBe("3m");
  });
});

describe("peekLines", () => {
  it("keeps the last lines, trailing blanks and carriage returns cut", () => {
    expect(peekLines("one\r\ntwo   \n\n\nthree\n\n\n", 3)).toEqual(["two", "", "three"]);
    expect(peekLines("", 5)).toEqual([]);
    expect(peekLines("a\nb\nc", 5)).toEqual(["a", "b", "c"]);
  });
});
