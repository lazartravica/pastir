/**
 * A name typed into the palette that no session answers to is something to make: the palette's sessions mode offers
 * a workspace and a worktree of it, with the branch the worktree starts from read off the words after `from` (or `@`).
 * Pure; the palette decides when to show the rows.
 */

export interface CreateQuery {
  /** the words as typed, the workspace's name */
  name: string;
  /** the same words as a branch git takes: spaces to dashes, the characters a ref refuses dropped */
  branch: string;
  /** `feature/x from main` → main; null when nothing was named */
  base: string | null;
}

const SEPARATOR = /\s+(?:from|@)\s+/u;

/** What git refuses in a ref name (git-check-ref-format), besides a leading dash and a trailing dot or slash. */
export function branchName(words: string): string {
  return words.trim()
    .replace(/\s+/gu, "-")
    .replace(/[~^:?*[\]\\\u0000-\u001f\u007f]/gu, "")
    .replace(/\.\.+/gu, ".")
    .replace(/@\{/gu, "")
    .replace(/\/{2,}/gu, "/")
    .replace(/^[-/.]+|[/.]+$|\.lock$/gu, "");
}

export function parseCreateQuery(text: string): CreateQuery | null {
  const trimmed = text.trim();
  // a folder query (`~/…`, `/…`) browses, an address opens a page, `>` is the actions' prefix: none of them is a name
  if (trimmed === "" || trimmed.startsWith(">") || trimmed.startsWith("/") || trimmed.startsWith("~") || trimmed.startsWith(".") || /^[\w.-]+:\d/u.test(trimmed)) return null;
  const at = trimmed.search(SEPARATOR);
  const name = at < 0 ? trimmed : trimmed.slice(0, at).trim();
  const base = at < 0 ? null : trimmed.slice(at).replace(SEPARATOR, "").trim() || null;
  if (name === "") return null;
  const branch = branchName(name);
  return { name, branch, base: base === null ? null : branchName(base) || null };
}
