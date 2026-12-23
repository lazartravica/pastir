import { afterEach, describe, expect, it } from "bun:test";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { REMOTE_BUNDLE_VERSION } from "../shared/machines.ts";
import { BundleUpdater, bundleInstallRefusal, bundleUpdater } from "./bundle-updater.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
const scratch = (): string => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "pastir-bundle-updater-")));
  dirs.push(dir);
  return dir;
};
const commit = (n: number) => String(n).repeat(40);

/** an unpacked bundle: the server "binary", its client with build.json, and bundle.json */
function layBundle(root: string, version: string, revision: string, server = `server ${version}`): void {
  mkdirSync(join(root, "dist"), { recursive: true });
  mkdirSync(join(root, "bin"), { recursive: true });
  writeFileSync(join(root, "pastir-server"), server);
  writeFileSync(join(root, "bin", "pastir-pty-sidecar"), `pty ${version}`);
  writeFileSync(join(root, "dist", "build.json"), JSON.stringify({ revision, dirty: false, version }));
  writeFileSync(join(root, "dist", "index.html"), `<!doctype html><!-- ${version} -->`);
  writeFileSync(join(root, "bundle.json"), JSON.stringify({ version: REMOTE_BUNDLE_VERSION, platform: "linux-x64", server: version }));
}

async function tgzOf(folder: string, into: string): Promise<Buffer> {
  const child = Bun.spawn(["tar", "czf", into, "-C", folder, "."], { stdout: "ignore", stderr: "pipe" });
  if (await child.exited !== 0) throw new Error(await new Response(child.stderr).text());
  return Buffer.from(await Bun.file(into).arrayBuffer());
}

interface Github { tag: string; revision: string; bundle: Buffer; sha256: string; body?: string; annotated?: boolean; bundleVersion?: string; etag?: string }

/** GitHub as the updater reads it: the latest release, its two assets, and the tag's ref */
function github(release: Github, log: string[] = []): typeof fetch {
  const repo = "lazartravica/pastir";
  const manifest = JSON.stringify({ version: release.bundleVersion ?? REMOTE_BUNDLE_VERSION, assets: { "linux-x64": { url: "herdr-web-ui-linux-x64.tgz", sha256: release.sha256 } } });
  const download = (name: string) => `https://github.com/${repo}/releases/download/${release.tag}/${name}`;
  return Object.assign(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const url = String(input instanceof Request ? input.url : input);
    log.push(url);
    if (url === `https://api.github.com/repos/${repo}/releases/latest`) {
      // GitHub's conditional answer: the same release as the ETag the check sends names
      const sent = new Headers(init?.headers).get("if-none-match");
      if (release.etag && sent === release.etag) return new Response(null, { status: 304, headers: { etag: release.etag } });
      return Response.json({ tag_name: release.tag, body: release.body ?? "", published_at: "2026-12-23T10:00:00Z", assets: [
        { name: "manifest-linux-x64.json", browser_download_url: download("manifest-linux-x64.json") },
        { name: "herdr-web-ui-linux-x64.tgz", browser_download_url: download("herdr-web-ui-linux-x64.tgz") },
      ] }, { headers: release.etag ? { etag: release.etag } : {} });
    }
    if (url === download("manifest-linux-x64.json")) return new Response(manifest);
    if (url === download("herdr-web-ui-linux-x64.tgz")) return new Response(new Uint8Array(release.bundle));
    if (url === `https://api.github.com/repos/${repo}/git/ref/tags/${encodeURIComponent(release.tag)}`) {
      return Response.json({ object: release.annotated ? { type: "tag", sha: commit(9) } : { type: "commit", sha: release.revision } });
    }
    if (url === `https://api.github.com/repos/${repo}/git/tags/${commit(9)}`) return Response.json({ object: { type: "commit", sha: release.revision } });
    return new Response("not found", { status: 404 });
  }, { preconnect: fetch.preconnect });
}

async function packaged(version: string, revision: string): Promise<{ bundle: Buffer; sha256: string }> {
  const dir = scratch();
  const folder = join(dir, "bundle");
  mkdirSync(folder);
  layBundle(folder, version, revision);
  const bundle = await tgzOf(folder, join(dir, "bundle.tgz"));
  return { bundle, sha256: createHash("sha256").update(bundle).digest("hex") };
}

const settled = async (updater: BundleUpdater): Promise<void> => { while (updater.busy) await updater.busy; };
const until = async (done: () => boolean, what: string): Promise<void> => {
  const deadline = Date.now() + 10_000;
  while (!done()) { if (Date.now() > deadline) throw new Error(`waited for ${what}`); await Bun.sleep(10); }
};

describe("a bundle install", () => {
  it("is one only when compiled, with bundle.json and dist/build.json beside the server, writable and not switched off", () => {
    const root = scratch();
    expect(bundleInstallRefusal(root, false, {})).toBe("a source checkout");
    expect(bundleInstallRefusal(root, true, {})).toContain("no bundle.json");
    layBundle(root, "0.4.0", commit(1));
    expect(bundleInstallRefusal(root, true, {})).toBeNull();
    expect(bundleInstallRefusal(root, true, { PASTIR_SELF_UPDATE: "0" })).toBe("turned off with PASTIR_SELF_UPDATE");
    const lines: string[] = [];
    expect(bundleUpdater({ root, compiled: false, env: {}, autoCheck: false, log: (line) => lines.push(line) })).toBeNull();
    expect(lines).toEqual(["Self-update is off: a source checkout."]);
  });
});

describe.skipIf(process.platform === "win32")("the bundle updater", () => {
  it("offers the fork's latest release when it is newer, with its notes, and nothing when this is it", async () => {
    const root = scratch();
    layBundle(root, "0.4.0", commit(1));
    const { bundle, sha256 } = await packaged("0.5.0", commit(2));
    const asked: string[] = [];
    const updater = new BundleUpdater({ root, compiled: true, env: {}, autoCheck: false, fetch: github({ tag: "v0.5.0", revision: commit(2), bundle, sha256, body: "## 0.5.0\n- the thing" }, asked), log: () => {} });
    expect(updater.status()).toMatchObject({ managed: true, auto_update: false, phase: "idle", available: false, current_version: "0.4.0", current_revision: commit(1), latest_version: null, revision_bound_install: true });
    updater.request({ command: "check" });
    expect(updater.status().phase).toBe("checking");
    await settled(updater);
    expect(updater.status()).toMatchObject({ phase: "idle", available: true, latest_version: "0.5.0", latest_revision: commit(2), error: null });
    expect(updater.status().checked_at).not.toBeNull();
    expect(updater.notes()).toEqual({ revision: commit(2), releases: [{ version: "0.5.0", date: "2026-12-23", notes: "## 0.5.0\n- the thing" }], omitted: 0 });
    // the check is the release, its manifest and the tag's commit: no bundle is downloaded for a look
    expect(asked.some((url) => url.endsWith(".tgz"))).toBe(false);
    expect(asked.length).toBe(3);

    // the running release is not an update
    const same = new BundleUpdater({ root, compiled: true, env: {}, autoCheck: false, fetch: github({ tag: "v0.4.0", revision: commit(1), bundle, sha256 }), log: () => {} });
    same.request({ command: "check" });
    await settled(same);
    expect(same.status()).toMatchObject({ phase: "idle", available: false, latest_version: "0.4.0" });
    expect(same.notes().revision).toBeNull();

    // nor an older one, whatever its commit
    const older = new BundleUpdater({ root, compiled: true, env: {}, autoCheck: false, fetch: github({ tag: "v0.3.0", revision: commit(3), bundle, sha256 }), log: () => {} });
    older.request({ command: "check" });
    await settled(older);
    expect(older.status().available).toBe(false);
  });

  it("asks again with the ETag it was given, and a 304 keeps the offer at the cost of that one request", async () => {
    const root = scratch();
    layBundle(root, "0.4.0", commit(1));
    const { bundle, sha256 } = await packaged("0.5.0", commit(2));
    const asked: string[] = [];
    const updater = new BundleUpdater({ root, compiled: true, env: {}, autoCheck: false, fetch: github({ tag: "v0.5.0", revision: commit(2), bundle, sha256, etag: "W/\"abc\"" }, asked), log: () => {} });
    updater.request({ command: "check" });
    await settled(updater);
    expect(asked.length).toBe(3);
    updater.request({ command: "check" });
    await settled(updater);
    expect(asked.length).toBe(4);
    expect(updater.status()).toMatchObject({ phase: "idle", available: true, latest_version: "0.5.0", latest_revision: commit(2) });
    expect(updater.notes().revision).toBe(commit(2));
  });

  it("reads an annotated tag's commit through the tag object, and refuses a release whose bundle version is not this one's", async () => {
    const root = scratch();
    layBundle(root, "0.4.0", commit(1));
    const { bundle, sha256 } = await packaged("0.5.0", commit(2));
    const updater = new BundleUpdater({ root, compiled: true, env: {}, autoCheck: false, fetch: github({ tag: "v0.5.0", revision: commit(2), bundle, sha256, annotated: true }), log: () => {} });
    updater.request({ command: "check" });
    await settled(updater);
    expect(updater.status()).toMatchObject({ available: true, latest_revision: commit(2) });

    const other = new BundleUpdater({ root, compiled: true, env: {}, autoCheck: false, fetch: github({ tag: "v0.5.0", revision: commit(2), bundle, sha256, bundleVersion: "60" }), log: () => {} });
    other.request({ command: "check" });
    await settled(other);
    expect(other.status()).toMatchObject({ phase: "error", available: false });
    expect(other.status().error).toContain("ships bundle version 60");
  });

  it("installs the release it was shown: downloads, checks the sha256, swaps the files in beside the old ones, and exits", async () => {
    const root = scratch();
    layBundle(root, "0.4.0", commit(1));
    const { bundle, sha256 } = await packaged("0.5.0", commit(2));
    let exited = 0;
    const lines: string[] = [];
    const updater = new BundleUpdater({ root, compiled: true, env: {}, autoCheck: false, fetch: github({ tag: "v0.5.0", revision: commit(2), bundle, sha256, body: "notes" }), exit: () => { exited++; }, log: (line) => lines.push(line), now: () => Date.UTC(2026, 11, 23, 12) });
    updater.request({ command: "check" });
    await settled(updater);
    // an install names the commit on offer; another is refused and nothing moves
    updater.request({ command: "install", expected_revision: commit(7), install_id: "11111111-1111-1111-1111-111111111111" });
    await settled(updater);
    expect(updater.status()).toMatchObject({ phase: "error", error_code: "update_offer_changed" });
    expect(readFileSync(join(root, "pastir-server"), "utf8")).toBe("server 0.4.0");

    updater.request({ command: "install", expected_revision: commit(2), install_id: "11111111-1111-1111-1111-111111111111" });
    expect(updater.status()).toMatchObject({ phase: "building" });
    await settled(updater);
    expect(updater.status()).toMatchObject({ phase: "restarting", step: "restart", error: null });
    // the new files are in place, the old ones beside them, the bundle kept for the PCs this server installs on
    expect(readFileSync(join(root, "pastir-server"), "utf8")).toBe("server 0.5.0");
    expect(readFileSync(join(root, "bin", "pastir-pty-sidecar"), "utf8")).toBe("pty 0.5.0");
    expect(JSON.parse(readFileSync(join(root, "dist", "build.json"), "utf8"))).toMatchObject({ version: "0.5.0", revision: commit(2) });
    expect(readFileSync(join(root, ".prev", "pastir-server"), "utf8")).toBe("server 0.4.0");
    expect(readFileSync(join(root, ".prev", "dist", "index.html"), "utf8")).toContain("0.4.0");
    expect(createHash("sha256").update(readFileSync(join(root, "remote-bundles", "herdr-web-ui-linux-x64.tgz"))).digest("hex")).toBe(sha256);
    expect(JSON.parse(readFileSync(join(root, "remote-bundles", "manifest-linux-x64.json"), "utf8")).assets["linux-x64"].sha256).toBe(sha256);
    expect(existsSync(join(root, ".update"))).toBe(false);
    // the status is the new build's now: it is what runs after the restart, and says what the update brought
    expect(updater.status()).toMatchObject({ current_version: "0.5.0", current_revision: commit(2), available: false });
    expect(updater.installed()).toEqual({ revision: commit(2), version: "0.5.0", previous_version: "0.4.0", installed_at: "2026-12-23T12:00:00.000Z", releases: [{ version: "0.5.0", date: "2026-12-23", notes: "notes" }], omitted: 0 });
    expect(lines.at(-1)).toContain("0.5.0 is in place");
    await until(() => exited === 1, "the exit");
  });

  it("installs nothing from a bundle that does not match its manifest, or that is not the release it claims", async () => {
    const root = scratch();
    layBundle(root, "0.4.0", commit(1));
    const { bundle, sha256 } = await packaged("0.5.0", commit(2));
    const wrongSha = new BundleUpdater({ root, compiled: true, env: {}, autoCheck: false, fetch: github({ tag: "v0.5.0", revision: commit(2), bundle, sha256: "ab".repeat(32) }), exit: () => { throw new Error("must not exit"); }, log: () => {} });
    wrongSha.request({ command: "check" });
    await settled(wrongSha);
    wrongSha.request({ command: "install", expected_revision: commit(2) });
    await settled(wrongSha);
    expect(wrongSha.status()).toMatchObject({ phase: "error", available: true });
    expect(wrongSha.status().error).toContain("checksum");
    expect(readFileSync(join(root, "pastir-server"), "utf8")).toBe("server 0.4.0");
    expect(existsSync(join(root, ".prev"))).toBe(false);
    expect(existsSync(join(root, ".update"))).toBe(false);

    // a release whose bundle was built as another version is not put in place either
    const mislabelled = new BundleUpdater({ root, compiled: true, env: {}, autoCheck: false, fetch: github({ tag: "v0.6.0", revision: commit(3), bundle, sha256 }), exit: () => { throw new Error("must not exit"); }, log: () => {} });
    mislabelled.request({ command: "check" });
    await settled(mislabelled);
    mislabelled.request({ command: "install", expected_revision: commit(3) });
    await settled(mislabelled);
    expect(mislabelled.status().error).toContain("says it is 0.5.0, the release 0.6.0");
    expect(readFileSync(join(root, "pastir-server"), "utf8")).toBe("server 0.4.0");
  });

  it("cancels a download for the one that asked for it, and keeps the offer", async () => {
    const root = scratch();
    layBundle(root, "0.4.0", commit(1));
    const { bundle, sha256 } = await packaged("0.5.0", commit(2));
    const slow = github({ tag: "v0.5.0", revision: commit(2), bundle, sha256 });
    const dripping: typeof fetch = Object.assign(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = String(input instanceof Request ? input.url : input);
      if (!url.endsWith(".tgz")) return slow(input, init);
      // a body that never ends until the download is cancelled
      const body = new ReadableStream<Uint8Array>({ start(controller) { controller.enqueue(bundle.subarray(0, 10)); init?.signal?.addEventListener("abort", () => controller.error(new Error("aborted"))); } });
      return new Response(body);
    }, { preconnect: fetch.preconnect });
    const updater = new BundleUpdater({ root, compiled: true, env: {}, autoCheck: false, fetch: dripping, exit: () => { throw new Error("must not exit"); }, log: () => {} });
    updater.request({ command: "check" });
    await settled(updater);
    updater.request({ command: "install", expected_revision: commit(2), install_id: "22222222-2222-2222-2222-222222222222" });
    await until(() => updater.status().step === "download", "the download to start");
    expect(updater.status()).toMatchObject({ phase: "building", step: "download" });
    // another's install_id cancels nothing: the download goes on
    updater.request({ command: "cancel", install_id: "33333333-3333-3333-3333-333333333333" });
    expect(await Promise.race([updater.busy, Bun.sleep(100).then(() => "still downloading")])).toBe("still downloading");
    expect(updater.status().phase).toBe("building");
    updater.request({ command: "cancel", install_id: "22222222-2222-2222-2222-222222222222" });
    await settled(updater);
    expect(updater.status()).toMatchObject({ phase: "error", error_code: "update_cancelled", available: true, latest_version: "0.5.0" });
    expect(readFileSync(join(root, "pastir-server"), "utf8")).toBe("server 0.4.0");
    expect(existsSync(join(root, ".update"))).toBe(false);
  });
});
