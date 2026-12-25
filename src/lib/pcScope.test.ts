import { describe, expect, it } from "bun:test";
import { scopeOf } from "./pcScope.ts";

describe("scopeOf", () => {
  it("scopes a PC served under a path to that path, and leaves a PC at its origin's root by its origin", () => {
    expect(scopeOf(new URL("https://shed.example/pastir/"))).toBe("https://shed.example/pastir/");
    expect(scopeOf(new URL("https://shed.example/pastir/?machine=local&pane=w1%3Ap1"))).toBe("https://shed.example/pastir/");
    expect(scopeOf(new URL("https://shed.example/pastir/index.html"))).toBe("https://shed.example/pastir/");
    expect(scopeOf(new URL("https://shed.example/a/b/"))).toBe("https://shed.example/a/b/");
    for (const root of ["https://my-pc.example.com", "https://my-pc.example.com/", "http://100.101.12.7:7317/?pair=123456", "https://nas.ts.net/index.html"]) expect(scopeOf(new URL(root))).toBeNull();
  });
});
