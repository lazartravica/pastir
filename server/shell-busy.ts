/**
 * A shell with a command in front of it is working, as an agent with a turn under way is: the pane shows the
 * working mark while `make` or a test run holds the terminal, and goes back to what its runtime reports when the
 * prompt returns. Neither runtime tells it: herdr's snapshot names no foreground process, and herdr-core's status
 * is its program's own report, which a shell never makes. So the panes without an agent are asked
 * `pane.process_info` every few seconds — both runtimes answer it, hc from the foreground it already tracks —
 * and the answer is read here: the process group in front of the terminal is not the shell's own.
 */
import type { AgentStatus, HerdrPane, SessionSnapshot } from "../shared/protocol.ts";

/** what a `pane.process_info` answer says that matters here (shared/herdr-api.generated.ts PaneProcessInfo) */
export interface ProcessFacts {
  shell_pid?: number | null;
  foreground_process_group_id?: number | null;
  foreground_processes?: readonly { pid?: number | null; name?: string }[] | null;
}

export const SHELL_WATCH_INTERVAL_MS = 2_500;
/** process questions in flight at once: a hub with many idle shells asks a few at a time */
const ASK_AT_ONCE = 4;

type ShellPane = Pick<HerdrPane, "pane_id" | "agent" | "agent_status" | "acp_child">;

/** The panes a watch reads: no agent named, and not a child an ACP agent runs (its status is the agent's). */
export function shellPanes<T extends ShellPane>(panes: readonly T[]): T[] {
  return panes.filter((pane) => !pane.agent && !pane.acp_child);
}

/**
 * Whether a command holds the terminal: the foreground process group is another than the shell's (a job
 * control shell gives every foreground job its own group), or a process other than the shell is listed in front.
 * A terminal with no shell known (another machine's, hc's placeholder) is never busy.
 */
export function shellBusy(info: ProcessFacts | null | undefined): boolean {
  if (!info || typeof info.shell_pid !== "number") return false;
  if (typeof info.foreground_process_group_id === "number") return info.foreground_process_group_id !== info.shell_pid;
  return (info.foreground_processes ?? []).some((process) => typeof process.pid === "number" && process.pid !== info.shell_pid);
}

export interface ShellWatchDeps {
  processInfo: (paneId: string) => Promise<ProcessFacts | undefined>;
  /** a shell went busy (`working`) or came back to what its runtime reports */
  tell: (paneId: string, status: AgentStatus) => void;
  intervalMs?: number;
}

export interface ShellWatch {
  /** the shells of this snapshot are what the next tick asks about; the busy ones come back marked working */
  apply<S extends Pick<SessionSnapshot, "panes">>(snapshot: S): S;
  busy(paneId: string): boolean;
  /** one round of questions, as the timer runs it */
  tick(): Promise<void>;
  start(): void;
  stop(): void;
}

export function createShellWatch(deps: ShellWatchDeps): ShellWatch {
  /** the status each shell's runtime reported last, to go back to */
  const reported = new Map<string, AgentStatus>();
  const busy = new Set<string>();
  let timer: ReturnType<typeof setInterval> | null = null;
  let ticking: Promise<void> | null = null;
  const apply = <S extends Pick<SessionSnapshot, "panes">>(snapshot: S): S => {
    const shells = shellPanes(snapshot.panes);
    const seen = new Set<string>();
    for (const pane of shells) {
      seen.add(pane.pane_id);
      reported.set(pane.pane_id, pane.agent_status);
    }
    for (const paneId of reported.keys()) if (!seen.has(paneId)) { reported.delete(paneId); busy.delete(paneId); }
    if (busy.size === 0) return snapshot;
    return { ...snapshot, panes: snapshot.panes.map((pane) => busy.has(pane.pane_id) && !pane.agent && !pane.acp_child ? { ...pane, agent_status: "working" as const } : pane) };
  };
  const ask = async (paneId: string): Promise<void> => {
    let info: Awaited<ReturnType<ShellWatchDeps["processInfo"]>>;
    try { info = await deps.processInfo(paneId); } catch { return; }
    // the pane went while it was asked about: its answer is nobody's
    if (!reported.has(paneId)) return;
    const was = busy.has(paneId);
    const now = shellBusy(info);
    if (now === was) return;
    if (now) busy.add(paneId); else busy.delete(paneId);
    deps.tell(paneId, now ? "working" : reported.get(paneId) ?? "idle");
  };
  const tick = async (): Promise<void> => {
    if (ticking) return ticking;
    ticking = (async () => {
      const queue = [...reported.keys()];
      const workers = Array.from({ length: Math.min(ASK_AT_ONCE, queue.length) }, async () => {
        for (let paneId = queue.shift(); paneId !== undefined; paneId = queue.shift()) await ask(paneId);
      });
      await Promise.all(workers);
    })().finally(() => { ticking = null; });
    return ticking;
  };
  return {
    apply,
    busy: (paneId) => busy.has(paneId),
    tick,
    start() {
      if (timer) return;
      timer = setInterval(() => void tick(), deps.intervalMs ?? SHELL_WATCH_INTERVAL_MS);
      timer.unref?.();
    },
    stop() {
      if (timer) clearInterval(timer);
      timer = null;
    },
  };
}
