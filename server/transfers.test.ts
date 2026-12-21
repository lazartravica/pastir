import { describe, expect, it } from "bun:test";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { checkScript, probeScript, receiveScript, sendScript, shellPath, splitItem, Transfers, type TransferShell, validTransferPath } from "./transfers.ts";
import { handleTransferRequest, transfersFor } from "./transfer-routes.ts";
import type { MachineManager } from "./machines.ts";

/** Two "PCs" that are both this one: every script runs in the local shell, which is what the hub does for `local`. */
const local = (name: string): TransferShell => ({ name, spawn: (script) => Bun.spawn(["sh", "-c", script], { stdin: "pipe", stdout: "pipe", stderr: "pipe" }) });

async function settled(transfers: Transfers, id: string): Promise<ReturnType<Transfers["get"]>> {
  for (let i = 0; i < 400; i++) {
    const job = transfers.get(id);
    if (job === undefined || job.phase === "done" || job.phase === "failed" || job.phase === "cancelled") return job;
    await Bun.sleep(25);
  }
  throw new Error("the transfer did not finish");
}

function fixture() {
  const root = mkdtempSync(join(tmpdir(), "pastir-transfer-"));
  const from = join(root, "from");
  const to = join(root, "to");
  mkdirSync(join(from, "project", "nested"), { recursive: true });
  mkdirSync(to);
  writeFileSync(join(from, "project", "a.txt"), "alpha\n");
  writeFileSync(join(from, "project", "nested", "b.bin"), Buffer.alloc(300_000, 7));
  writeFileSync(join(from, "it's a file.txt"), "quoted\n");
  const transfers = new Transfers((id) => {
    if (id === "src") return local("Source");
    if (id === "dst") return local("Target");
    throw new Error(`no shell for ${id}`);
  });
  return { root, from, to, transfers, clean: () => rmSync(root, { recursive: true, force: true }) };
}

describe("transfer paths", () => {
  it("takes absolute and home paths, never relative ones or a trailing slash", () => {
    expect(validTransferPath("/srv/x")).toBe(true);
    expect(validTransferPath("~")).toBe(true);
    expect(validTransferPath("~/work")).toBe(true);
    expect(validTransferPath("/")).toBe(true);
    expect(validTransferPath("work")).toBe(false);
    expect(validTransferPath("~work")).toBe(false);
    expect(validTransferPath("/srv/x/")).toBe(false);
    expect(validTransferPath("")).toBe(false);
    expect(validTransferPath("/a\nb")).toBe(false);
  });
  it("spells a home path with the PC's own $HOME and quotes the rest", () => {
    expect(shellPath("~")).toBe('"$HOME"');
    expect(shellPath("~/it's")).toBe(`"$HOME"/'it'\\''s'`);
    expect(shellPath("/srv/it's")).toBe(`'/srv/it'\\''s'`);
  });
  it("names the item and its folder, and refuses the roots", () => {
    expect(splitItem("/srv/x/project")).toEqual({ parent: "/srv/x", name: "project" });
    expect(splitItem("/project")).toEqual({ parent: "/", name: "project" });
    expect(splitItem("~/work")).toEqual({ parent: "~", name: "work" });
    expect(splitItem("/")).toBeNull();
    expect(splitItem("~")).toBeNull();
    expect(splitItem("/srv/..")).toBeNull();
  });
  it("writes POSIX scripts with every name quoted", () => {
    expect(probeScript("/s/it's")).toContain(`p='/s/it'\\''s'`);
    expect(checkScript("~/to", "x y", false)).toBe(`cd "$HOME"/'to' 2>/dev/null || exit 67; test -e 'x y' && exit 68; exit 0`);
    expect(checkScript("~/to", "x y", true)).toBe(`cd "$HOME"/'to' 2>/dev/null || exit 67; exit 0`);
    expect(sendScript("/from", "p")).toBe(`cd '/from' || exit 66; exec tar -czf - -- 'p'`);
    expect(receiveScript("/to", "p", true)).toBe(`cd '/to' || exit 67; rm -rf -- 'p'; exec tar -xzf -`);
  });
});

describe("Transfers", () => {
  it("copies a folder tree, compressed on the wire, and reports what moved", async () => {
    const { from, to, transfers, clean } = fixture();
    try {
      const started = transfers.start({ from: { machine: "src", path: join(from, "project") }, to: { machine: "dst", directory: to } });
      expect(started.phase).toBe("starting");
      expect(started.item).toBe("project");
      expect(started.from.name).toBe("Source");
      expect(started.to.name).toBe("Target");
      const job = await settled(transfers, started.id);
      expect(job?.phase).toBe("done");
      expect(job?.kind).toBe("directory");
      expect(job?.error).toBeNull();
      expect(readFileSync(join(to, "project", "a.txt"), "utf8")).toBe("alpha\n");
      expect(statSync(join(to, "project", "nested", "b.bin")).size).toBe(300_000);
      // 300 KB of one byte gzips to a few hundred bytes: the count is of what crossed, not of the files
      expect(job!.bytes).toBeGreaterThan(0);
      expect(job!.bytes).toBeLessThan(10_000);
      expect(job!.size).toBeGreaterThanOrEqual(300_000);
      expect(transfers.list().map((row) => row.id)).toEqual([started.id]);
    } finally { clean(); }
  });

  it("copies one file whose name needs quoting", async () => {
    const { from, to, transfers, clean } = fixture();
    try {
      const started = transfers.start({ from: { machine: "src", path: join(from, "it's a file.txt") }, to: { machine: "dst", directory: to } });
      const job = await settled(transfers, started.id);
      expect(job?.phase).toBe("done");
      expect(job?.kind).toBe("file");
      expect(readFileSync(join(to, "it's a file.txt"), "utf8")).toBe("quoted\n");
    } finally { clean(); }
  });

  it("refuses a name already at the destination, and replaces it when asked", async () => {
    const { from, to, transfers, clean } = fixture();
    try {
      mkdirSync(join(to, "project"));
      writeFileSync(join(to, "project", "stale.txt"), "old");
      const refused = await settled(transfers, transfers.start({ from: { machine: "src", path: join(from, "project") }, to: { machine: "dst", directory: to } }).id);
      expect(refused?.phase).toBe("failed");
      expect(refused?.error_code).toBe("exists");
      expect(readFileSync(join(to, "project", "stale.txt"), "utf8")).toBe("old");
      const replaced = await settled(transfers, transfers.start({ from: { machine: "src", path: join(from, "project") }, to: { machine: "dst", directory: to }, replace: true }).id);
      expect(replaced?.phase).toBe("done");
      expect(() => statSync(join(to, "project", "stale.txt"))).toThrow();
      expect(readFileSync(join(to, "project", "a.txt"), "utf8")).toBe("alpha\n");
    } finally { clean(); }
  });

  it("fails before a byte moves when the source is missing or the destination folder is not there", async () => {
    const { from, to, transfers, clean } = fixture();
    try {
      const missing = await settled(transfers, transfers.start({ from: { machine: "src", path: join(from, "nope") }, to: { machine: "dst", directory: to } }).id);
      expect(missing?.phase).toBe("failed");
      expect(missing?.error_code).toBe("source_missing");
      expect(missing?.bytes).toBe(0);
      const nowhere = await settled(transfers, transfers.start({ from: { machine: "src", path: join(from, "project") }, to: { machine: "dst", directory: join(to, "absent") } }).id);
      expect(nowhere?.phase).toBe("failed");
      expect(nowhere?.error_code).toBe("destination_missing");
      expect(nowhere?.bytes).toBe(0);
    } finally { clean(); }
  });

  it("refuses the same PC, relative paths and a root, before any shell runs", () => {
    const { from, to, transfers, clean } = fixture();
    try {
      expect(() => transfers.start({ from: { machine: "src", path: join(from, "project") }, to: { machine: "src", directory: to } })).toThrow(expect.objectContaining({ code: "same_machine" }));
      expect(() => transfers.start({ from: { machine: "src", path: "project" }, to: { machine: "dst", directory: to } })).toThrow(expect.objectContaining({ code: "invalid_path" }));
      expect(() => transfers.start({ from: { machine: "src", path: "/" }, to: { machine: "dst", directory: to } })).toThrow(expect.objectContaining({ code: "invalid_path" }));
      expect(() => transfers.start({ from: { machine: "src", path: join(from, "project") }, to: { machine: "elsewhere", directory: to } })).toThrow("no shell for elsewhere");
      expect(transfers.list()).toEqual([]);
    } finally { clean(); }
  });

  it("cancels a copy under way and leaves it cancelled", async () => {
    const { from, to, clean } = fixture();
    // a source that never ends: the pump has something to cancel
    const slow: TransferShell = { name: "Slow", spawn: (script) => Bun.spawn(["sh", "-c", script.startsWith("p=") ? script : "cd / && exec sh -c 'while :; do head -c 65536 /dev/zero; sleep 0.05; done'"], { stdin: "pipe", stdout: "pipe", stderr: "pipe" }) };
    const transfers = new Transfers((id) => id === "src" ? slow : local("Target"));
    try {
      const started = transfers.start({ from: { machine: "src", path: join(from, "project") }, to: { machine: "dst", directory: to } });
      for (let i = 0; i < 200 && transfers.get(started.id)?.phase !== "copying"; i++) await Bun.sleep(10);
      expect(transfers.get(started.id)?.phase).toBe("copying");
      const cancelled = transfers.cancel(started.id);
      expect(cancelled?.phase === "cancelled" || cancelled?.phase === "copying").toBe(true);
      const job = await settled(transfers, started.id);
      expect(job?.phase).toBe("cancelled");
      expect(job?.error_code).toBe("cancelled");
    } finally { transfers.stop(); clean(); }
  });
});

describe("/api/transfers", () => {
  const fakeManager = (shells: Record<string, TransferShell>) => ({ transferShell: (id: string) => { const shell = shells[id]; if (!shell) throw new Error(`no ${id}`); return shell; } }) as unknown as MachineManager;
  const request = (path: string, init?: RequestInit) => new Request(`http://127.0.0.1:7317${path}`, init);

  it("is not a route of a bridge, and answers nothing for other paths", async () => {
    expect(await handleTransferRequest(request("/api/fs/stat"), "/api/fs/stat", undefined)).toBeNull();
    const bridge = await handleTransferRequest(request("/api/transfers"), "/api/transfers", undefined);
    expect(bridge?.status).toBe(404);
    expect(((await bridge!.json()) as { error: { code: string } }).error.code).toBe("bridge_only");
  });

  it("starts a job with 202, lists and reads it, and refuses a bad body or an unknown id", async () => {
    const { from, to, clean } = fixture();
    const manager = fakeManager({ src: local("Source"), dst: local("Target") });
    try {
      const bad = await handleTransferRequest(request("/api/transfers", { method: "POST", body: JSON.stringify({ from: { machine: "src" } }) }), "/api/transfers", manager);
      expect(bad?.status).toBe(400);
      const started = await handleTransferRequest(request("/api/transfers", { method: "POST", body: JSON.stringify({ from: { machine: "src", path: join(from, "project") }, to: { machine: "dst", directory: to } }) }), "/api/transfers", manager);
      expect(started?.status).toBe(202);
      const job = (await started!.json()) as { id: string; phase: string };
      expect(job.phase).toBe("starting");
      const listed = await handleTransferRequest(request("/api/transfers"), "/api/transfers", manager);
      expect(((await listed!.json()) as { transfers: { id: string }[] }).transfers.map((row) => row.id)).toEqual([job.id]);
      await settled(transfersFor(manager), job.id);
      const read = await handleTransferRequest(request(`/api/transfers/${job.id}`), `/api/transfers/${job.id}`, manager);
      expect(((await read!.json()) as { phase: string }).phase).toBe("done");
      const unknown = await handleTransferRequest(request("/api/transfers/nope"), "/api/transfers/nope", manager);
      expect(unknown?.status).toBe(404);
      const same = await handleTransferRequest(request("/api/transfers", { method: "POST", body: JSON.stringify({ from: { machine: "src", path: join(from, "project") }, to: { machine: "src", directory: to } }) }), "/api/transfers", manager);
      expect(same?.status).toBe(400);
      expect(((await same!.json()) as { error: { code: string } }).error.code).toBe("same_machine");
    } finally { clean(); }
  });
});
