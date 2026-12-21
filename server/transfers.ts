/**
 * Copies between PCs (shared/transfers.ts). One job is two shells: `tar -cz` on the source, `tar -xz` on
 * the destination, and this process pumping the one's stdout into the other's stdin while counting. Each
 * shell is a PC's own (MachineManager.transferShell): `sh -c` here for this PC, `ssh … sh -c` for an SSH
 * PC, so nothing new is installed anywhere and the destination's user owns what lands. Before the pump the
 * source is asked what the item is and how big, and the destination whether the folder exists and the
 * name is free, so a copy that cannot land fails before a byte moves.
 */
import { randomUUID } from "node:crypto";
import type { Subprocess } from "bun";

import { TRANSFERS_AT_ONCE, type TransferErrorCode, type TransferJob, type TransferRequest } from "../shared/transfers.ts";
import { shellQuote } from "./machine-security.ts";

/** How a transfer was refused or failed; `status` is the HTTP answer for a refusal at POST. */
export class TransferError extends Error {
  constructor(readonly code: string, message: string, readonly status = 400) {
    super(message);
    this.name = "TransferError";
  }
}

export type TransferProcess = Subprocess<"pipe", "pipe", "pipe">;

/** A PC's shell for a transfer's commands; `name` is how the PC is called in the job. */
export interface TransferShell {
  readonly name: string;
  spawn(script: string): TransferProcess;
}

const EXIT_SOURCE_MISSING = 66;
const EXIT_DESTINATION_MISSING = 67;
const EXIT_EXISTS = 68;
/** how long the source's answer about the item, or the destination's about the folder, may take */
const ASK_TIMEOUT_MS = 30_000;
/** a finished job stays readable this long, so a page that polled it slowly still sees how it ended */
const KEEP_FINISHED_MS = 10 * 60_000;
const STDERR_KEEP = 4096;

/** The paths a transfer takes: absolute, or `~` / `~/…` for that PC's home. Nothing relative, since there is no pane to resolve it against. */
export function validTransferPath(path: unknown): path is string {
  if (typeof path !== "string" || path === "" || path.includes("\0") || path.includes("\n")) return false;
  if (!(path === "~" || path.startsWith("~/") || path.startsWith("/"))) return false;
  return path === "/" || !path.endsWith("/");
}

/** A path as that PC's shell spells it: its own `$HOME` for `~`, everything else quoted literally. */
export function shellPath(path: string): string {
  if (path === "~") return '"$HOME"';
  if (path.startsWith("~/")) return `"$HOME"/${shellQuote(path.slice(2))}`;
  return shellQuote(path);
}

/** The item's own name and the folder it is in; null for the roots, which have no name to land under. */
export function splitItem(path: string): { parent: string; name: string } | null {
  if (path === "/" || path === "~") return null;
  const at = path.lastIndexOf("/");
  const name = path.slice(at + 1);
  if (name === "" || name === "." || name === "..") return null;
  const parent = at === 0 ? "/" : path.slice(0, at);
  return { parent, name };
}

/**
 * What the source is asked: whether the item is there, a file or a folder, and its size in KiB. The bytes the
 * files hold where that PC's du can say (GNU's --apparent-size, BSD's -A), since what they take on a compressing
 * disk says little about what will cross; blocks on a du that knows neither.
 */
export function probeScript(path: string): string {
  return `p=${shellPath(path)}; test -e "$p" || exit ${EXIT_SOURCE_MISSING}; if test -d "$p"; then k=directory; else k=file; fi; s=$( { du -sk --apparent-size -- "$p" || du -skA -- "$p" || du -sk -- "$p"; } 2>/dev/null | tail -n 1 | cut -f1); echo "$k \${s:-0}"`;
}

/** What the destination is asked before the copy: that the folder can be entered, and that the name is free unless it is to be replaced. */
export function checkScript(directory: string, name: string, replace: boolean): string {
  return `cd ${shellPath(directory)} 2>/dev/null || exit ${EXIT_DESTINATION_MISSING}; ${replace ? "" : `test -e ${shellQuote(name)} && exit ${EXIT_EXISTS}; `}exit 0`;
}

/** The source's side of the pump: the item alone, packed and compressed to stdout. tar compresses itself, so a failure is its own exit code. */
export function sendScript(parent: string, name: string): string {
  return `cd ${shellPath(parent)} || exit ${EXIT_SOURCE_MISSING}; exec tar -czf - -- ${shellQuote(name)}`;
}

/** The destination's side: into the folder, the old item out of the way when replacing, then unpack stdin. */
export function receiveScript(directory: string, name: string, replace: boolean): string {
  return `cd ${shellPath(directory)} || exit ${EXIT_DESTINATION_MISSING}; ${replace ? `rm -rf -- ${shellQuote(name)}; ` : ""}exec tar -xzf -`;
}

interface Job {
  view: TransferJob;
  startedAt: number;
  finishedAt: number | null;
  cancelled: boolean;
  processes: Set<TransferProcess>;
  finished: Promise<void>;
}

/** The last bytes a process wrote on stderr, for the error a failure carries. */
async function tail(stream: ReadableStream<Uint8Array>): Promise<string> {
  const decoder = new TextDecoder();
  let said = "";
  for await (const chunk of stream) said = (said + decoder.decode(chunk, { stream: true })).slice(-STDERR_KEEP);
  return (said + decoder.decode()).trim();
}

/** Runs a short script to its end and returns `{ code, out, err }`; killed past `timeout`. */
async function ask(shell: TransferShell, script: string, processes: Set<TransferProcess>, timeout = ASK_TIMEOUT_MS): Promise<{ code: number | null; out: string; err: string }> {
  const proc = shell.spawn(script);
  processes.add(proc);
  const timer = setTimeout(() => proc.kill(), timeout);
  try {
    proc.stdin.end();
    const [out, err, code] = await Promise.all([new Response(proc.stdout).text(), tail(proc.stderr), proc.exited]);
    return { code: proc.signalCode !== null ? null : code, out, err };
  } finally {
    clearTimeout(timer);
    processes.delete(proc);
  }
}

export class Transfers {
  private jobs = new Map<string, Job>();

  constructor(private readonly shellFor: (machineId: string) => TransferShell) {}

  /** What a page may follow: every job still running, and the ones finished in the last while. */
  list(): TransferJob[] {
    this.prune();
    return [...this.jobs.values()].map((job) => this.snapshot(job));
  }

  get(id: string): TransferJob | undefined {
    this.prune();
    const job = this.jobs.get(id);
    return job === undefined ? undefined : this.snapshot(job);
  }

  cancel(id: string): TransferJob | undefined {
    const job = this.jobs.get(id);
    if (job === undefined) return undefined;
    if (job.finishedAt === null) {
      job.cancelled = true;
      for (const proc of job.processes) proc.kill();
    }
    return this.snapshot(job);
  }

  /** Every running job stopped, as the server goes. */
  stop(): void {
    for (const job of this.jobs.values()) if (job.finishedAt === null) { job.cancelled = true; for (const proc of job.processes) proc.kill(); }
  }

  /** Checks the request and both PCs, then starts the job; what is answered is the job as it stands (phase `starting`). */
  start(request: TransferRequest): TransferJob {
    const { from, to, replace = false } = request;
    if (!validTransferPath(from.path)) throw new TransferError("invalid_path", "The source is a path on that PC: absolute, or under ~", 400);
    if (!validTransferPath(to.directory)) throw new TransferError("invalid_path", "The destination is a folder on that PC: absolute, or under ~", 400);
    const item = splitItem(from.path);
    if (item === null) throw new TransferError("invalid_path", "A whole root cannot be copied; choose a file or folder in it", 400);
    if (from.machine === to.machine) throw new TransferError("same_machine", "Choose another PC to copy to", 400);
    this.prune();
    if ([...this.jobs.values()].filter((job) => job.finishedAt === null).length >= TRANSFERS_AT_ONCE) throw new TransferError("transfer_busy", `At most ${TRANSFERS_AT_ONCE} copies run at once; wait for one to finish`, 429);
    const source = this.shellFor(from.machine);
    const destination = this.shellFor(to.machine);
    const view: TransferJob = {
      id: randomUUID(),
      from: { machine: from.machine, name: source.name, path: from.path },
      to: { machine: to.machine, name: destination.name, directory: to.directory },
      item: item.name,
      kind: null,
      phase: "starting",
      bytes: 0,
      size: null,
      rate: null,
      elapsed_ms: 0,
      error: null,
      error_code: null,
    };
    const job: Job = { view, startedAt: Date.now(), finishedAt: null, cancelled: false, processes: new Set(), finished: Promise.resolve() };
    job.finished = this.run(job, source, destination, item, replace).catch((error: unknown) => {
      this.end(job, "failed", job.cancelled ? "cancelled" : "disconnected", error instanceof Error ? error.message : String(error));
    });
    this.jobs.set(view.id, job);
    return this.snapshot(job);
  }

  private async run(job: Job, source: TransferShell, destination: TransferShell, item: { parent: string; name: string }, replace: boolean): Promise<void> {
    const probe = await ask(source, probeScript(job.view.from.path), job.processes);
    if (job.cancelled) return this.end(job, "cancelled", "cancelled", null);
    if (probe.code === EXIT_SOURCE_MISSING) return this.end(job, "failed", "source_missing", `Nothing at ${job.view.from.path} on ${source.name}`);
    if (probe.code !== 0) return this.end(job, "failed", "source_failed", probe.err || `The source PC answered ${probe.code === null ? "nothing" : `with ${probe.code}`}`);
    const [kind, blocks] = probe.out.trim().split(/\s+/);
    job.view.kind = kind === "directory" ? "directory" : "file";
    job.view.size = /^\d+$/.test(blocks ?? "") ? Number(blocks) * 1024 : null;

    const check = await ask(destination, checkScript(job.view.to.directory, item.name, replace), job.processes);
    if (job.cancelled) return this.end(job, "cancelled", "cancelled", null);
    if (check.code === EXIT_DESTINATION_MISSING) return this.end(job, "failed", "destination_missing", `No folder ${job.view.to.directory} on ${destination.name}`);
    if (check.code === EXIT_EXISTS) return this.end(job, "failed", "exists", `${item.name} is already in ${job.view.to.directory} on ${destination.name}`);
    if (check.code !== 0) return this.end(job, "failed", "destination_failed", check.err || `The destination PC answered ${check.code === null ? "nothing" : `with ${check.code}`}`);

    job.view.phase = "copying";
    job.startedAt = Date.now();
    const sender = source.spawn(sendScript(item.parent, item.name));
    const receiver = destination.spawn(receiveScript(job.view.to.directory, item.name, replace));
    job.processes.add(sender).add(receiver);
    sender.stdin.end();
    const senderSaid = tail(sender.stderr);
    const receiverSaid = tail(receiver.stderr);
    let pumpFailed: unknown = null;
    try {
      for await (const chunk of sender.stdout) {
        if (job.cancelled) break;
        receiver.stdin.write(chunk);
        await receiver.stdin.flush();
        job.view.bytes += chunk.byteLength;
      }
    } catch (error) {
      // the receiver went first (a full disk, a tar that refused): its exit code below says why
      pumpFailed = error;
    }
    try { await receiver.stdin.end(); } catch { /* already closed by the receiver going */ }
    if (job.cancelled) { sender.kill(); receiver.kill(); }
    const [sent, received, senderErr, receiverErr] = await Promise.all([sender.exited, receiver.exited, senderSaid, receiverSaid]);
    job.processes.delete(sender);
    job.processes.delete(receiver);
    if (job.cancelled) return this.end(job, "cancelled", "cancelled", null);
    if (received === EXIT_DESTINATION_MISSING) return this.end(job, "failed", "destination_missing", `No folder ${job.view.to.directory} on ${destination.name}`);
    if (sender.signalCode !== null || sent !== 0) return this.end(job, "failed", "source_failed", senderErr || `tar on ${source.name} ended with ${sender.signalCode ?? sent}`);
    if (receiver.signalCode !== null || received !== 0) return this.end(job, "failed", "destination_failed", receiverErr || `tar on ${destination.name} ended with ${receiver.signalCode ?? received}`);
    if (pumpFailed !== null) return this.end(job, "failed", "destination_failed", pumpFailed instanceof Error ? pumpFailed.message : String(pumpFailed));
    this.end(job, "done", null, null);
  }

  private end(job: Job, phase: "done" | "failed" | "cancelled", code: TransferErrorCode | null, error: string | null): void {
    if (job.finishedAt !== null) return;
    job.finishedAt = Date.now();
    job.view.phase = phase;
    job.view.error_code = code;
    job.view.error = error;
    for (const proc of job.processes) proc.kill();
  }

  private snapshot(job: Job): TransferJob {
    const elapsed = (job.finishedAt ?? Date.now()) - job.startedAt;
    const rate = job.view.phase === "copying" || job.view.phase === "done" ? (elapsed > 0 ? Math.round(job.view.bytes / (elapsed / 1000)) : null) : null;
    return { ...job.view, from: { ...job.view.from }, to: { ...job.view.to }, elapsed_ms: Math.max(0, elapsed), rate };
  }

  private prune(): void {
    const now = Date.now();
    for (const [id, job] of this.jobs) if (job.finishedAt !== null && now - job.finishedAt > KEEP_FINISHED_MS) this.jobs.delete(id);
  }
}
