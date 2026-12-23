/**
 * Self-update of a bundle install (the fork): a server that runs unpacked from the Linux runtime
 * bundle scripts/pastir-release.sh builds, as a hub does from /opt/pastir (toolshed's devbox-pastir
 * starts it again whenever it exits). It asks GitHub for the fork's latest release, offers it in the
 * app's own update notice and Settings → About, and on Update downloads that release's bundle, checks
 * it against the sha256 its manifest names, unpacks it beside the install, moves every file of the
 * install into `.prev/` and the new ones into their place, and exits: whatever started this server
 * starts the new one. The old build stays in `.prev/` as the way back (move its files back and
 * restart). Nothing is installed without a person pressing Update, and nothing is sent anywhere but
 * the two GitHub requests of a check. PASTIR_SELF_UPDATE=0 turns the whole thing off;
 * PASTIR_UPDATE_REPO names another GitHub repository to follow, PASTIR_UPDATE_GITHUB another API address (a stand-in for a check of the whole thing).
 *
 * Not Ovis's supervisor (server/updater.ts), which builds a source checkout and is switched off here,
 * and not the desktop app's electron-updater (app/electron/src/updates.ts), which updates the app as a
 * whole: a hub is neither.
 */
import { createHash } from "node:crypto";
import { accessSync, constants, copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { REMOTE_BUNDLE_VERSION } from "../shared/machines.ts";
import { noInstalledNotes, noUpdateNotes, tagVersion, type InstalledNotes, type UpdateNotes, type UpdateRequest, type UpdateStatus, type UpdateStep } from "../shared/update.ts";
import { builtVersion, stampedRevision } from "./build-version.ts";
import { COMPILED } from "./entries.ts";
import { compareVersions } from "./release-notes.ts";
import type { UpdateService } from "./update-api.ts";

export const FORK_REPO = "lazartravica/pastir";
export const BUNDLE_PLATFORM = "linux-x64";
export const GITHUB_API = "https://api.github.com";
/**
 * The first check soon after the start, then one every five minutes, as Settings → About says. GitHub allows sixty
 * unsigned requests an hour, and a check whose release has not changed makes one conditional request that GitHub
 * answers 304 and does not count; a new release costs two more (its manifest, from github.com, and its tag's ref).
 */
export const FIRST_CHECK_MS = 20_000;
export const CHECK_EVERY_MS = 5 * 60 * 1000;
/** a bundle is about a hundred megabytes; one past this is not a bundle */
export const BUNDLE_LIMIT = 512 * 1024 * 1024;
const SMALL_LIMIT = 1024 * 1024;
const INSTALLED_FILE = "installed.json";
const WORK_DIR = ".update";
const PREVIOUS_DIR = ".prev";

export interface LatestRelease {
  tag: string;
  version: string;
  /** the commit the tag points at */
  revision: string;
  sha256: string;
  bundleUrl: string;
  /** the manifest as published, kept beside the bundle after an install (remote-bundles/) */
  manifest: string;
  /** the release's own notes on GitHub, Markdown */
  notes: string;
  date: string | null;
}

export interface BundleUpdaterOptions {
  /** the install: the folder holding pastir-server, dist/, bundle.json */
  root: string;
  repo?: string;
  /** the GitHub API's address; GITHUB_API */
  api?: string;
  platform?: string;
  compiled?: boolean;
  env?: Record<string, string | undefined>;
  fetch?: typeof fetch;
  /** what ends this process once the new files are in place; process.exit(0) */
  exit?: () => void;
  log?: (line: string) => void;
  now?: () => number;
  /** false in tests: no timers */
  autoCheck?: boolean;
  /** unpacks `archive` into the folder `into`; tar xzf */
  unpack?: (archive: string, into: string) => Promise<void>;
}

/** Why `root` is not a bundle install this updater can update; null when it is. */
export function bundleInstallRefusal(root: string, compiled: boolean, env: Record<string, string | undefined>): string | null {
  if (["0", "false", "off", "no"].includes(env["PASTIR_SELF_UPDATE"]?.trim().toLowerCase() ?? "")) return "turned off with PASTIR_SELF_UPDATE";
  if (!compiled) return "a source checkout";
  if (!existsSync(join(root, "bundle.json"))) return "not a runtime bundle (no bundle.json beside the server)";
  if (!existsSync(join(root, "dist", "build.json"))) return "no dist/build.json beside the server";
  try { accessSync(root, constants.W_OK | constants.X_OK); } catch { return `${root} cannot be written`; }
  return null;
}

async function tarUnpack(archive: string, into: string): Promise<void> {
  const child = Bun.spawn(["tar", "xzf", archive, "-C", into], { stdout: "ignore", stderr: "pipe" });
  const [code, err] = await Promise.all([child.exited, new Response(child.stderr).text()]);
  if (code !== 0) throw new Error(`tar could not unpack the bundle (exit ${code}): ${err.trim()}`);
}

async function readSmall(response: Response): Promise<string> {
  const text = await response.text();
  if (text.length > SMALL_LIMIT) throw new Error("GitHub's answer is too large");
  return text;
}

interface GithubAsset { name?: unknown; browser_download_url?: unknown }
interface GithubRelease { tag_name?: unknown; body?: unknown; published_at?: unknown; assets?: unknown }

/**
 * The fork's latest release on GitHub, with the bundle it ships for `platform` and the commit its
 * tag points at: GET releases/latest, the manifest asset, and the tag's ref (peeled when annotated).
 */
/** The answer a check keeps for the next: GitHub's ETag of releases/latest and the release it described */
export interface KnownRelease { etag: string; release: LatestRelease }

export async function latestRelease(fetchFn: typeof fetch, repo: string, platform: string, signal: AbortSignal, api = GITHUB_API, known: KnownRelease | null = null): Promise<KnownRelease> {
  const headers = { accept: "application/vnd.github+json", "user-agent": "pastir-bundle-updater" };
  const get = async (url: string, conditional?: string): Promise<Response> => {
    const response = await fetchFn(url, { headers: conditional ? { ...headers, "if-none-match": conditional } : headers, signal, redirect: "follow" });
    if (!response.ok && !(conditional && response.status === 304)) { await response.body?.cancel().catch(() => undefined); throw new Error(`GitHub answered ${response.status} for ${url}`); }
    return response;
  };
  const latest = await get(`${api}/repos/${repo}/releases/latest`, known?.etag);
  // the same release as last time: GitHub says so without a body, and without counting the request
  if (latest.status === 304 && known) { await latest.body?.cancel().catch(() => undefined); return known; }
  const etag = latest.headers.get("etag") ?? "";
  const release = JSON.parse(await readSmall(latest)) as GithubRelease;
  const tag = typeof release.tag_name === "string" ? release.tag_name : "";
  const version = tagVersion(tag);
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`The latest release's tag is not a version: ${tag || "(none)"}`);
  const assets = Array.isArray(release.assets) ? (release.assets as GithubAsset[]) : [];
  const assetUrl = (name: string): string => {
    const asset = assets.find((candidate) => candidate.name === name);
    const url = typeof asset?.browser_download_url === "string" ? asset.browser_download_url : "";
    // a stand-in API may serve its assets over plain http; GitHub's are https
    if (!url.startsWith("https://") && !(api !== GITHUB_API && url.startsWith("http://"))) throw new Error(`Release ${tag} has no ${name}`);
    return url;
  };
  const manifestText = await readSmall(await get(assetUrl(`manifest-${platform}.json`)));
  const manifest = JSON.parse(manifestText) as { version?: unknown; assets?: Record<string, { sha256?: unknown; url?: unknown }> };
  const sha256 = manifest.assets?.[platform]?.sha256;
  if (typeof sha256 !== "string" || !/^[a-f0-9]{64}$/.test(sha256)) throw new Error(`Release ${tag}'s manifest names no bundle for ${platform}`);
  if (manifest.version !== REMOTE_BUNDLE_VERSION) throw new Error(`Release ${tag} ships bundle version ${String(manifest.version)}, this build runs ${REMOTE_BUNDLE_VERSION}: install it by hand.`);
  const ref = JSON.parse(await readSmall(await get(`${api}/repos/${repo}/git/ref/tags/${encodeURIComponent(tag)}`))) as { object?: { sha?: unknown; type?: unknown } };
  let revision = typeof ref.object?.sha === "string" ? ref.object.sha : "";
  if (ref.object?.type === "tag" && /^[0-9a-f]{40,64}$/.test(revision)) {
    const annotated = JSON.parse(await readSmall(await get(`${api}/repos/${repo}/git/tags/${revision}`))) as { object?: { sha?: unknown } };
    revision = typeof annotated.object?.sha === "string" ? annotated.object.sha : "";
  }
  if (!/^[0-9a-f]{40,64}$/.test(revision)) throw new Error(`Tag ${tag} names no commit`);
  const published = typeof release.published_at === "string" ? release.published_at : null;
  return { etag, release: {
    tag, version, revision, sha256, manifest: manifestText,
    bundleUrl: assetUrl(`herdr-web-ui-${platform}.tgz`),
    notes: typeof release.body === "string" ? release.body : "",
    date: published ? published.slice(0, 10) : null,
  } };
}

interface Installed { version: string; previous_version: string | null; revision: string; installed_at: string; notes: string; date: string | null }

export class BundleUpdater implements UpdateService {
  private readonly root: string;
  private readonly repo: string;
  private readonly api: string;
  private readonly platform: string;
  private readonly fetchFn: typeof fetch;
  private readonly exitFn: () => void;
  private readonly log: (line: string) => void;
  private readonly now: () => number;
  private readonly unpack: (archive: string, into: string) => Promise<void>;
  private phase: UpdateStatus["phase"] = "idle";
  private step: UpdateStep | null = null;
  private latest: LatestRelease | null = null;
  private known: KnownRelease | null = null;
  private checkedAt: string | null = null;
  private error: string | null = null;
  private errorCode: UpdateStatus["error_code"] = null;
  private installId: string | null = null;
  private download: AbortController | null = null;
  /** the check or install under way, for tests and for one at a time */
  busy: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(options: BundleUpdaterOptions) {
    this.root = options.root;
    this.repo = options.repo ?? options.env?.["PASTIR_UPDATE_REPO"] ?? process.env["PASTIR_UPDATE_REPO"] ?? FORK_REPO;
    this.api = (options.api ?? options.env?.["PASTIR_UPDATE_GITHUB"] ?? process.env["PASTIR_UPDATE_GITHUB"] ?? GITHUB_API).replace(/\/+$/, "");
    this.platform = options.platform ?? BUNDLE_PLATFORM;
    this.fetchFn = options.fetch ?? fetch;
    this.exitFn = options.exit ?? (() => process.exit(0));
    this.log = options.log ?? ((line) => console.log(line));
    this.now = options.now ?? Date.now;
    this.unpack = options.unpack ?? tarUnpack;
    if (options.autoCheck ?? true) this.schedule(FIRST_CHECK_MS);
  }

  private schedule(ms: number): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => { this.timer = null; this.request({ command: "check" }); this.schedule(CHECK_EVERY_MS); }, ms);
    this.timer.unref?.();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private currentRevision(): string | null { return stampedRevision(this.root); }
  private currentVersion(): string | null { return builtVersion(this.root); }

  private available(): boolean {
    const latest = this.latest;
    if (!latest || latest.revision === this.currentRevision()) return false;
    const current = this.currentVersion();
    return current === null || (compareVersions(latest.version, current) ?? 1) > 0;
  }

  status(): UpdateStatus {
    return {
      managed: true, auto_update: false, phase: this.phase,
      current_revision: this.currentRevision(), latest_revision: this.latest?.revision ?? null,
      current_version: this.currentVersion(), latest_version: this.latest?.version ?? null,
      available: this.available(), checked_at: this.checkedAt, blocked_reason: null,
      error: this.error, error_code: this.errorCode, step: this.step,
      revision_bound_install: true, install_cancellable: true, channel: "stable",
    };
  }

  notes(): UpdateNotes {
    const latest = this.latest;
    if (!latest || !this.available()) return noUpdateNotes();
    return { revision: latest.revision, releases: [{ version: latest.version, date: latest.date, notes: latest.notes }], omitted: 0 };
  }

  installed(): InstalledNotes {
    try {
      const record = JSON.parse(readFileSync(join(this.root, INSTALLED_FILE), "utf8")) as Partial<Installed>;
      if (typeof record.version !== "string" || typeof record.revision !== "string" || record.revision !== this.currentRevision()) return noInstalledNotes();
      return {
        revision: record.revision, version: record.version, previous_version: record.previous_version ?? null, installed_at: record.installed_at ?? null,
        releases: [{ version: record.version, date: record.date ?? null, notes: record.notes ?? "" }], omitted: 0,
      };
    } catch { return noInstalledNotes(); }
  }

  request(request: UpdateRequest): void {
    if (request.command === "cancel") { this.cancel(request.install_id); return; }
    if (this.busy) return;
    const run = request.command === "check" ? this.check() : this.install(request.expected_revision, request.install_id ?? null);
    this.busy = run.finally(() => { this.busy = null; });
  }

  private async check(): Promise<void> {
    this.phase = "checking"; this.step = null; this.error = null; this.errorCode = null;
    try {
      this.known = await latestRelease(this.fetchFn, this.repo, this.platform, new AbortController().signal, this.api, this.known);
      this.latest = this.known.release;
      this.checkedAt = new Date(this.now()).toISOString();
      this.phase = "idle";
      if (this.available()) this.log(`Pastir ${this.latest.version} is on ${this.repo}; this is ${this.currentVersion() ?? "an unknown version"}. Update from Settings → About.`);
    } catch (reason) {
      this.phase = "error";
      this.error = `The update check failed: ${reason instanceof Error ? reason.message : String(reason)}`;
    }
  }

  private cancel(installId: string): void {
    if (this.phase !== "building" || this.step !== "download" || installId !== this.installId || !this.download) return;
    this.download.abort();
  }

  private async install(expected: string, installId: string | null): Promise<void> {
    const latest = this.latest;
    if (!latest || latest.revision !== expected || !this.available()) {
      this.phase = "error"; this.errorCode = "update_offer_changed";
      this.error = "A different update is on offer now. Review it, then update again.";
      return;
    }
    const work = join(this.root, WORK_DIR);
    const archive = join(work, `herdr-web-ui-${this.platform}.tgz`);
    const fresh = join(work, "new");
    this.installId = installId;
    this.phase = "building"; this.error = null; this.errorCode = null;
    try {
      rmSync(work, { recursive: true, force: true });
      mkdirSync(fresh, { recursive: true });
      this.step = "download";
      await this.fetchBundle(latest, archive);
      this.step = "build";
      await this.unpack(archive, fresh);
      const unpacked = builtVersion(fresh);
      if (!existsSync(join(fresh, "pastir-server")) || !existsSync(join(fresh, "dist", "build.json"))) throw new Error("The bundle holds no Pastir server");
      if (unpacked !== latest.version) throw new Error(`The bundle says it is ${unpacked ?? "no version"}, the release ${latest.version}`);
      this.step = "restart";
      this.swapIn(fresh, archive, latest);
      this.phase = "restarting";
      this.log(`Pastir ${latest.version} is in place; the old build is in ${PREVIOUS_DIR}/. Restarting.`);
      setTimeout(() => this.exitFn(), 300);
    } catch (reason) {
      rmSync(work, { recursive: true, force: true });
      this.phase = "error";
      if (this.download?.signal.aborted) { this.errorCode = "update_cancelled"; this.error = "The update was cancelled; nothing was installed."; }
      else this.error = `The update failed: ${reason instanceof Error ? reason.message : String(reason)}`;
      this.step = null;
    } finally {
      this.download = null;
      this.installId = null;
    }
  }

  /** the release's bundle, streamed to `archive` and checked against the manifest's sha256 as it comes */
  private async fetchBundle(latest: LatestRelease, archive: string): Promise<void> {
    const controller = new AbortController();
    this.download = controller;
    const response = await this.fetchFn(latest.bundleUrl, { signal: controller.signal, redirect: "follow", headers: { "user-agent": "pastir-bundle-updater" } });
    if (!response.ok || !response.body) { await response.body?.cancel().catch(() => undefined); throw new Error(`GitHub answered ${response.status} for the bundle`); }
    const hash = createHash("sha256");
    const writer = Bun.file(archive).writer();
    let size = 0;
    try {
      for await (const chunk of response.body) {
        size += chunk.byteLength;
        if (size > BUNDLE_LIMIT) throw new Error("The bundle is larger than a bundle can be");
        hash.update(chunk);
        writer.write(chunk);
      }
      await writer.end();
    } catch (reason) {
      try { await writer.end(); } catch { /* the file goes with the work folder */ }
      throw reason;
    }
    if (hash.digest("hex") !== latest.sha256) throw new Error("The bundle does not match the checksum its manifest names");
  }

  /**
   * The new files into the install, the old ones into `.prev/` first: one rename each, so a running
   * binary goes on running from its renamed file, and the way back is the renames the other way.
   */
  private swapIn(fresh: string, archive: string, latest: LatestRelease): void {
    const previous = join(this.root, PREVIOUS_DIR);
    rmSync(previous, { recursive: true, force: true });
    mkdirSync(previous);
    const before = this.currentVersion();
    for (const entry of readdirSync(fresh)) {
      const live = join(this.root, entry);
      if (existsSync(live)) renameSync(live, join(previous, entry));
      renameSync(join(fresh, entry), live);
    }
    const bundles = join(this.root, "remote-bundles");
    mkdirSync(bundles, { recursive: true });
    copyFileSync(archive, join(bundles, `herdr-web-ui-${this.platform}.tgz`));
    writeFileSync(join(bundles, `manifest-${this.platform}.json`), latest.manifest);
    const record: Installed = { version: latest.version, previous_version: before, revision: latest.revision, installed_at: new Date(this.now()).toISOString(), notes: latest.notes, date: latest.date };
    writeFileSync(join(this.root, INSTALLED_FILE), JSON.stringify(record));
    rmSync(join(this.root, WORK_DIR), { recursive: true, force: true });
  }
}

/** The updater for the bundle this server runs from, or null (and a line saying why) where it is not one. */
export function bundleUpdater(options: BundleUpdaterOptions): BundleUpdater | null {
  const refusal = bundleInstallRefusal(options.root, options.compiled ?? COMPILED, options.env ?? process.env);
  if (refusal !== null) {
    (options.log ?? ((line) => console.log(line)))(`Self-update is off: ${refusal}.`);
    return null;
  }
  return new BundleUpdater(options);
}
