import { describe, expect, it } from "bun:test";

import { branchName, parseCreateQuery } from "./paletteCreate.ts";

describe("parseCreateQuery", () => {
  it("reads a name, and the branch git takes for it", () => {
    expect(parseCreateQuery("fix the tap")).toEqual({ name: "fix the tap", branch: "fix-the-tap", base: null });
    expect(parseCreateQuery("  feature/login  ")).toEqual({ name: "feature/login", branch: "feature/login", base: null });
  });

  it("reads the branch a worktree starts from after `from` or `@`", () => {
    expect(parseCreateQuery("feature/x from main")).toEqual({ name: "feature/x", branch: "feature/x", base: "main" });
    expect(parseCreateQuery("hotfix @ release/2.1")).toEqual({ name: "hotfix", branch: "hotfix", base: "release/2.1" });
    // `from` inside a word, or without a base after it, is part of the name
    expect(parseCreateQuery("fromage")).toEqual({ name: "fromage", branch: "fromage", base: null });
    expect(parseCreateQuery("notes from")).toEqual({ name: "notes from", branch: "notes-from", base: null });
  });

  it("offers nothing for an empty search, the actions prefix, a folder or an address", () => {
    for (const text of ["", "   ", "> split", "~/code", "/srv/www", "./here", "localhost:3000", "127.0.0.1:8080/x"]) expect(parseCreateQuery(text)).toBeNull();
  });
});

describe("branchName", () => {
  it("drops what a ref name refuses and joins words with dashes", () => {
    expect(branchName("Fix: the ~tap?")).toBe("Fix-the-tap");
    expect(branchName("-leading")).toBe("leading");
    expect(branchName("a..b")).toBe("a.b");
    expect(branchName("x.lock")).toBe("x");
    expect(branchName("a//b/")).toBe("a/b");
    expect(branchName("@{reflog}")).toBe("reflog}");
  });
});
