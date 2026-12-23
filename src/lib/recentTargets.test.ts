import { afterEach, beforeEach, describe, expect, it } from "bun:test";

import { RECENT_KEY } from "./machinePalette.ts";
import { recentTargetsNow, reloadRecentTargets, rememberRecentTarget, resetRecentTargets, subscribeRecentTargets } from "./recentTargets.ts";

describe("the shared recent list", () => {
  const stored = new Map<string, string>();
  const hadWindow = Object.getOwnPropertyDescriptor(globalThis, "window");
  beforeEach(() => {
    stored.clear();
    resetRecentTargets();
    Object.defineProperty(globalThis, "window", { configurable: true, value: { localStorage: { getItem: (key: string) => stored.get(key) ?? null, setItem: (key: string, value: string) => { stored.set(key, value); } } } });
  });
  afterEach(() => {
    if (hadWindow) Object.defineProperty(globalThis, "window", hadWindow);
    else Reflect.deleteProperty(globalThis, "window");
    resetRecentTargets();
  });

  it("remembers a session once, newest first, tells its readers and writes the palette's key", () => {
    let told = 0;
    const stop = subscribeRecentTargets(() => { told += 1; });
    rememberRecentTarget({ machineId: "local", paneId: "a" }, ["local"]);
    rememberRecentTarget({ machineId: "remote", paneId: "b" }, ["local", "remote"]);
    rememberRecentTarget({ machineId: "remote", paneId: "b" }, ["local", "remote"]);
    expect(told).toBe(2);
    expect(recentTargetsNow().map((row) => row.paneId)).toEqual(["b", "a"]);
    expect(JSON.parse(stored.get(RECENT_KEY)!)).toEqual([{ machineId: "remote", paneId: "b" }, { machineId: "local", paneId: "a" }]);
    stop();
  });

  it("answers the same list until something changes, and reads another tab's writes on request", () => {
    rememberRecentTarget({ machineId: "local", paneId: "a" });
    const first = recentTargetsNow();
    expect(recentTargetsNow()).toBe(first);
    stored.set(RECENT_KEY, JSON.stringify([{ machineId: "local", paneId: "z" }]));
    expect(recentTargetsNow()).toBe(first);
    expect(reloadRecentTargets().map((row) => row.paneId)).toEqual(["z"]);
  });
});
