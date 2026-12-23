/**
 * A card beside a session's row while the mouse rests on it (Sidebar.tsx, the `sidebarSessionPeek` setting): what
 * the row says, where the session is, how long its agent has worked, and the last lines on its screen, read from
 * the PC as the card opens (GET /api/pane/read, the chat's own read). It takes no pointer and no focus: the row
 * keeps both, and a click there opens the session as before.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Terminal } from "lucide-react";

import "./SessionPeek.css";

import type { AgentStatus, HerdrPane } from "../../shared/protocol.ts";
import { fetchPaneTranscript } from "../lib/api.ts";
import { useT } from "../lib/i18n.ts";
import { agoLabel, peekLines, useMinuteNow, workedLabel, workedMs } from "../lib/workedTime.ts";
import { AgentMark } from "./AgentMark.tsx";
import { StatusBadge } from "./Sidebar.tsx";

export const PEEK_DELAY_MS = 450;
const SCREEN_LINES = 12;
const READ_LINES = 40;
const GAP = 8;

export interface SessionPeekTarget {
  machineId: string;
  pane: HerdrPane;
  title: string;
  kind: string | null;
  place: string | null;
  branch: string | null;
  /** the agent's mark, null for a shell */
  mark: string | null;
  status: AgentStatus | undefined;
  anchor: { top: number; right: number; bottom: number };
}

export function SessionPeek({ target }: { target: SessionPeekTarget }) {
  const t = useT();
  const now = useMinuteNow();
  const card = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<{ paneId: string; lines: string[] | null; failed: boolean }>({ paneId: target.pane.pane_id, lines: null, failed: false });
  const [top, setTop] = useState(target.anchor.top);
  const { machineId, pane } = target;
  useEffect(() => {
    const controller = new AbortController();
    setScreen({ paneId: pane.pane_id, lines: null, failed: false });
    fetchPaneTranscript(pane.pane_id, READ_LINES, machineId, controller.signal).then(
      (read) => { if (!controller.signal.aborted) setScreen({ paneId: pane.pane_id, lines: peekLines(read.text, SCREEN_LINES), failed: false }); },
      () => { if (!controller.signal.aborted) setScreen({ paneId: pane.pane_id, lines: null, failed: true }); },
    );
    return () => controller.abort();
  }, [machineId, pane.pane_id]);
  // beside the row, and inside the window: a row near the bottom gets its card raised to fit
  useLayoutEffect(() => {
    const height = card.current?.offsetHeight ?? 0;
    const room = window.innerHeight - GAP;
    setTop(Math.max(GAP, Math.min(target.anchor.top, room - height)));
  }, [target.anchor.top, screen]);
  const worked = workedLabel(workedMs(pane, now));
  const seen = agoLabel(pane.seen_at, now);
  const lines = screen.paneId === pane.pane_id ? screen.lines : null;
  const failed = screen.paneId === pane.pane_id && screen.failed;
  return createPortal(
    <div ref={card} className="menu session-peek" role="tooltip" data-pane={pane.pane_id} style={{ left: target.anchor.right + GAP, top }}>
      <div className="session-peek-head">
        <span className="session-peek-mark" aria-hidden="true">{target.mark !== null ? <AgentMark agent={target.mark} size={18} /> : <Terminal />}</span>
        <span className="session-peek-title" title={target.title}>{target.title}</span>
        {target.mark !== null && <StatusBadge status={target.status} />}
      </div>
      <div className="session-peek-line">
        {target.kind !== null && <span>{target.kind}</span>}
        {target.place !== null && <span>{target.place}</span>}
        {target.branch !== null && <span>{target.branch}</span>}
      </div>
      {pane.cwd && <div className="session-peek-line" title={pane.cwd}><span>{pane.cwd}</span></div>}
      {(worked !== null || seen !== null) && <div className="session-peek-line">
        {worked !== null && <span>{t("Worked {duration}", { duration: worked })}</span>}
        {seen !== null && <span>{t("Seen for {duration}", { duration: seen })}</span>}
      </div>}
      <pre className="session-peek-screen" data-empty={lines === null || lines.length === 0 ? "" : undefined}>
        {lines === null ? (failed ? t("The screen could not be read.") : t("Reading the screen…")) : lines.length === 0 ? t("Nothing on the screen yet.") : lines.join("\n")}
      </pre>
    </div>,
    document.body,
  );
}
