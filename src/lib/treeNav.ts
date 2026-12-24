/**
 * The keyboard's way through the sidebar tree (MachineSidebar.tsx, the "Jump in the sidebar" shortcut): the rows
 * on screen as a flat list in reading order, each with its depth and whether it folds, and two pure questions over
 * it — where a key moves the cursor, and which letter each row answers to.
 *
 * The letters are mnemonics, the way a menu's accelerators are: a row's own name gives it one — the initial of a
 * word first (`t` for toolshed, `g` for "Microplan Gantt" once `m` is taken), then any letter in the name in order —
 * and only a name that has nothing left takes one from the home row and then the rest of the keyboard. So the
 * letter for a row is the same tomorrow, as long as the rows above it keep their names, and can be learnt.
 */

export interface TreeRow {
  id: string;
  name: string;
  /** 1 for a top-level workspace; what hangs under it is deeper */
  depth: number;
  /** true or false for a row that folds what hangs under it, null for one that does not */
  expanded: boolean | null;
}

export type TreeKey = "ArrowUp" | "ArrowDown" | "ArrowLeft" | "ArrowRight" | "Home" | "End";

export type TreeStep = { kind: "focus"; index: number } | { kind: "fold"; index: number; open: boolean } | null;

export function isTreeKey(key: string): key is TreeKey {
  return key === "ArrowUp" || key === "ArrowDown" || key === "ArrowLeft" || key === "ArrowRight" || key === "Home" || key === "End";
}

/** Where the key takes the cursor from the row at `index`, or what it folds; null when there is nowhere to go. */
export function stepTree(rows: readonly TreeRow[], index: number, key: TreeKey): TreeStep {
  const row = rows[index];
  if (row === undefined) return rows.length > 0 ? { kind: "focus", index: 0 } : null;
  switch (key) {
    case "ArrowUp":
      return index > 0 ? { kind: "focus", index: index - 1 } : null;
    case "ArrowDown":
      return index < rows.length - 1 ? { kind: "focus", index: index + 1 } : null;
    case "Home":
      return index > 0 ? { kind: "focus", index: 0 } : null;
    case "End":
      return index < rows.length - 1 ? { kind: "focus", index: rows.length - 1 } : null;
    case "ArrowRight": {
      // a folded row opens; an open one steps onto its first child
      if (row.expanded === false) return { kind: "fold", index, open: true };
      const next = rows[index + 1];
      return next !== undefined && next.depth > row.depth ? { kind: "focus", index: index + 1 } : null;
    }
    case "ArrowLeft": {
      // an open row folds; any other steps out to the row it hangs under
      if (row.expanded === true) return { kind: "fold", index, open: false };
      for (let at = index - 1; at >= 0; at--) if (rows[at]!.depth < row.depth) return { kind: "focus", index: at };
      return null;
    }
  }
}

const HOME_ROW = "asdfghjkl";
const REST = "qwertyuiopzxcvbnm0123456789";

function letters(name: string): string[] {
  const words = name.toLowerCase().split(/[^a-z0-9]+/).filter((word) => word !== "");
  const initials = words.map((word) => word[0]!);
  const rest = words.flatMap((word) => [...word.slice(1)]);
  return [...initials, ...rest];
}

/** One letter per row, from the row's own name where it can be, in row order; a row left with none has no entry. */
export function assignMnemonics(rows: readonly { id: string; name: string }[]): Map<string, string> {
  const taken = new Set<string>();
  const keys = new Map<string, string>();
  const claim = (id: string, candidates: Iterable<string>): boolean => {
    for (const letter of candidates) {
      if (taken.has(letter)) continue;
      taken.add(letter);
      keys.set(id, letter);
      return true;
    }
    return false;
  };
  // two passes: every row tries its own name first, so a row low in the list is not robbed of its initial by a
  // row above it falling back to the home row
  const unnamed: string[] = [];
  for (const row of rows) if (!claim(row.id, letters(row.name))) unnamed.push(row.id);
  for (const id of unnamed) claim(id, HOME_ROW + REST);
  return keys;
}
