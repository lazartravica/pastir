/**
 * What a session's peek card shows of an agent's conversation (components/SessionPeek.tsx): the last of what was
 * said and done, in the chat's own terms — the prompt, the agent's words as plain text, each tool call as its
 * summary line — rather than the rows of its terminal screen. Pure, tested in sessionPeek.test.ts.
 */
import type { ConversationTurn } from "../../shared/protocol.ts";
import { plainText } from "./plainText.ts";

export interface PeekRow {
  role: "user" | "agent" | "tool";
  text: string;
}

/** the card's width in characters of its text, for sizing the tail; a soft estimate, the card clips what is over */
export const PEEK_COLUMNS = 64;
const USER_CHARS = 240;

/** The conversation's turns as peek rows, oldest first; thinking, images and notices are left out */
export function conversationPeekRows(turns: readonly ConversationTurn[]): PeekRow[] {
  const rows: PeekRow[] = [];
  const push = (role: PeekRow["role"], text: string): void => { if (text.length > 0) rows.push({ role, text }); };
  for (const turn of turns) {
    for (const part of turn.parts) {
      if (part.kind === "shell") push("tool", `$ ${part.command.trim()}`);
      else if (turn.role === "user") { if (part.kind === "text") push("user", oneBreath(part.text, USER_CHARS)); }
      else if (part.kind === "text") push("agent", plainText(part.text).replace(/[ \t]+$/gm, "").replace(/\n{3,}/g, "\n\n").trim());
      else if (part.kind === "tool") push("tool", `${(part.summary || part.name).trim()}${part.error || part.state === "error" ? " ✗" : part.state === "pending" ? " …" : ""}`);
    }
  }
  return rows;
}

/** The rows that fit in the last `lines` of the card, the oldest kept row cut to its last lines when it is too tall */
export function peekTail(rows: readonly PeekRow[], lines: number, columns = PEEK_COLUMNS): PeekRow[] {
  const kept: PeekRow[] = [];
  let left = lines;
  for (let i = rows.length - 1; i >= 0 && left > 0; i--) {
    const row = rows[i]!;
    const own = linesOf(row.text, columns);
    if (own <= left) {
      kept.unshift(row);
      left -= own;
      continue;
    }
    kept.unshift({ ...row, text: `…${lastLines(row.text, left, columns)}` });
    break;
  }
  return kept;
}

/**
 * The card's rows: the last prompt is always there, then what followed it as far as it fits (the end of a long
 * answer, cut at its head), and what came before the prompt only in the room left over
 */
export function conversationPeek(turns: readonly ConversationTurn[], lines: number): PeekRow[] {
  const rows = conversationPeekRows(turns);
  let prompt = rows.length - 1;
  while (prompt >= 0 && rows[prompt]!.role !== "user") prompt--;
  if (prompt < 0) return peekTail(rows, lines);
  const promptRow = rows[prompt]!;
  const promptLines = linesOf(promptRow.text, PEEK_COLUMNS);
  const after = peekTail(rows.slice(prompt + 1), Math.max(1, lines - promptLines));
  const used = promptLines + after.reduce((count, row) => count + linesOf(row.text, PEEK_COLUMNS), 0);
  return [...peekTail(rows.slice(0, prompt), lines - used), promptRow, ...after];
}

function oneBreath(text: string, max: number): string {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
}

function linesOf(text: string, columns: number): number {
  return text.split("\n").reduce((count, line) => count + Math.max(1, Math.ceil(line.length / columns)), 0);
}

function lastLines(text: string, count: number, columns: number): string {
  const lines = text.split("\n");
  const kept: string[] = [];
  let left = count;
  for (let i = lines.length - 1; i >= 0 && left > 0; i--) {
    const line = lines[i]!;
    const own = Math.max(1, Math.ceil(line.length / columns));
    if (own <= left) {
      kept.unshift(line);
      left -= own;
    } else {
      kept.unshift(line.slice(line.length - left * columns).trimStart());
      break;
    }
  }
  return kept.join("\n");
}
