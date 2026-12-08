import { afterEach, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { version as packaged } from "../package.json";
import { buildRevision, buildVersion } from "./app-revision.ts";

const roots: string[] = [];
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }); });
function app(build?: unknown): string {
  const root = mkdtempSync(join(tmpdir(), "pastir-app-"));
  roots.push(root);
  if (build !== undefined) { mkdirSync(join(root, "dist")); writeFileSync(join(root, "dist", "build.json"), typeof build === "string" ? build : JSON.stringify(build)); }
  return root;
}
const A = "a".repeat(40), B = "b".repeat(40);
const desktop = { PASTIR_DESKTOP_APP: "1" };

it("names the desktop app's own build, from a clean tree, where no supervisor sets PASTIR_REVISION", () => {
  expect(buildRevision(app({ revision: B, dirty: false }), desktop)).toBe(B);
});

it("takes the release the supervisor runs first, and names no build it cannot vouch for", () => {
  expect(buildRevision(app({ revision: B, dirty: false }), { ...desktop, PASTIR_REVISION: A })).toBe(B);
  expect(buildRevision(app({ revision: B, dirty: false }), { PASTIR_REVISION: A })).toBe(A);
  for (const build of [{ revision: B, dirty: true }, { revision: B }]) expect(buildRevision(app(build), desktop)).toBeUndefined();
  expect(buildRevision(app({ revision: B, dirty: false }), {})).toBeUndefined();
  for (const build of [undefined, "", "not json", {}, { revision: "abc", dirty: false }]) expect(buildRevision(app(build), desktop)).toBeUndefined();
  expect(buildRevision(app(), { PASTIR_REVISION: "main" })).toBeUndefined();
});

it("is the version the build stamped, a beta's where package.json names the release before it, else package.json's", () => {
  expect(buildVersion(app({ revision: B, dirty: false, version: "0.5.14-beta.10" }))).toBe("0.5.14-beta.10");
  for (const build of [undefined, "not json", { revision: B }, { version: "main" }]) expect(buildVersion(app(build))).toBe(packaged);
});
