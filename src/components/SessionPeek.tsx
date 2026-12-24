/**
 * A card beside a session's row while the mouse rests on it (Sidebar.tsx, the `sidebarSessionPeek` setting): what
 * the row says, where the session is, how long its agent has worked, and the last of it — an agent's conversation
 * as the chat reads it (GET /api/pane/conversation, the last two prompts, lib/sessionPeek.ts), a shell's screen
 * (GET /api/pane/read), which is also what an agent gets whose conversation the chat cannot read. Read from the PC
 * as the card opens. It takes no pointer and no focus: the row keeps both, and a click there opens the session as
 * before.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Terminal } from "lucide-react";

import "./SessionPeek.css";

import type { AgentStatus, HerdrPane } from "../../shared/protocol.ts";
import { fetchPaneConversation, fetchPaneTranscript } from "../lib/api.ts";
import { useT } from "../lib/i18n.ts";
import { conversationPeek, type PeekRow } from "../lib/sessionPeek.ts";
import { agoLabel, peekLines, useMinuteNow, workedLabel, workedMs } from "../lib/workedTime.ts";
import { AgentMark } from "./AgentMark.tsx";
import { StatusBadge } from "./Sidebar.tsx";

export const PEEK_DELAY_MS = 450;
const SCREEN_LINES = 12;
const READ_LINES = 40;
/** the agent's last two prompts and what followed each: the question and the answer, or the question and the work so far */
const PEEK_PROMPTS = 2;
const CHAT_LINES = 14;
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

type Screen =
  | { paneId: string; kind: "reading" }
  | { paneId: string; kind: "failed" }
  /** a shell's screen, or an agent's where the chat has only scrollback */
  | { paneId: string; kind: "lines"; lines: string[] }
  | { paneId: string; kind: "chat"; rows: PeekRow[] };

export function SessionPeek({ target }: { target: SessionPeekTarget }) {
  const t = useT();
  const now = useMinuteNow();
  const card = useRef<HTMLDivElement>(null);
  const [screen, setScreen] = useState<Screen>({ paneId: target.pane.pane_id, kind: "reading" });
  const [top, setTop] = useState(target.anchor.top);
  const { machineId, pane } = target;
  const chat = target.mark !== null;
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    setScreen({ paneId: pane.pane_id, kind: "reading" });
    const readScreen = (): void => {
      fetchPaneTranscript(pane.pane_id, READ_LINES, machineId, signal).then(
        (read) => { if (!signal.aborted) setScreen({ paneId: pane.pane_id, kind: "lines", lines: peekLines(read.text, SCREEN_LINES) }); },
        () => { if (!signal.aborted) setScreen({ paneId: pane.pane_id, kind: "failed" }); },
      );
    };
    // an agent's card is its conversation; one the chat has only scrollback for shows its screen, as a shell does
    if (!chat) readScreen();
    else fetchPaneConversation(pane.pane_id, machineId, { prompts: PEEK_PROMPTS, signal }).then(
      (answer) => {
        if (signal.aborted) return;
        if (answer.source === "scrollback") readScreen();
        else setScreen({ paneId: pane.pane_id, kind: "chat", rows: conversationPeek(answer.turns, CHAT_LINES) });
      },
      () => { if (!signal.aborted) readScreen(); },
    );
    return () => controller.abort();
  }, [chat, machineId, pane.pane_id]);
  // beside the row, and inside the window: a row near the bottom gets its card raised to fit
  useLayoutEffect(() => {
    const height = card.current?.offsetHeight ?? 0;
    const room = window.innerHeight - GAP;
    setTop(Math.max(GAP, Math.min(target.anchor.top, room - height)));
  }, [target.anchor.top, screen]);
  const worked = workedLabel(workedMs(pane, now));
  const seen = agoLabel(pane.seen_at, now);
  const shown: Screen = screen.paneId === pane.pane_id ? screen : { paneId: pane.pane_id, kind: "reading" };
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
      {shown.kind === "chat" && shown.rows.length > 0
        ? <div className="session-peek-chat">{shown.rows.map((row, index) => <p key={index} className={`session-peek-row is-${row.role}`}>{row.text}</p>)}</div>
        : <pre className="session-peek-screen" data-empty={shown.kind === "lines" && shown.lines.length > 0 ? undefined : ""}>
          {shown.kind === "lines" ? (shown.lines.length === 0 ? t("Nothing on the screen yet.") : shown.lines.join("\n"))
            : shown.kind === "chat" ? t("Nothing said yet.")
            : shown.kind === "failed" ? (chat ? t("The conversation could not be read.") : t("The screen could not be read."))
            : chat ? t("Reading the conversation…") : t("Reading the screen…")}
        </pre>}
    </div>,
    document.body,
  );
}
