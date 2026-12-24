/**
 * The keyboard's way through the sidebar tree (lib/treeNav.ts; MachineSidebar.tsx holds the mode, the rows in
 * Sidebar.tsx wear it): while it is on, every row on screen carries the letter that jumps to it, as a chip at
 * its head and underlined in its name, and the shell says what the keys do.
 */
import { createContext, useContext } from "react";

import "./TreeNav.css";

import { useT } from "../lib/i18n.ts";
import { useSettings } from "../lib/settings.ts";
import { formatKeys, shortcutDisplayKeys } from "../lib/shortcuts.ts";

/** What a row's keyboard peek needs: the row element, for the card's place beside it */
export type PeekOpener = (row: HTMLElement) => void;

export interface TreeNavView {
  on: boolean;
  /** row id (lib/treeNav.ts, the `data-tree-id` attribute) → the letter that jumps to it */
  keys: ReadonlyMap<string, string>;
  /**
   * The peek cards the rows offer, keyed on the row id, written by the rows as they render: the shell opens one
   * for Shift+letter, and the enders close whichever is open when the cursor moves
   */
  peekers: Map<string, PeekOpener>;
  peekEnders: Set<() => void>;
}

export const OFF_TREE_NAV: TreeNavView = { on: false, keys: new Map(), peekers: new Map(), peekEnders: new Set() };

export const TreeNavContext = createContext<TreeNavView>(OFF_TREE_NAV);

export function useTreeNav(): TreeNavView {
  return useContext(TreeNavContext);
}

/** The row's letter as a chip, while the keyboard is in the tree and the row has one */
export function TreeKey({ id }: { id: string }) {
  const { on, keys } = useTreeNav();
  const key = on ? keys.get(id) : undefined;
  if (key === undefined) return null;
  return <kbd className="tree-key" aria-hidden="true">{key}</kbd>;
}

/**
 * A row's name with its letter underlined when the name holds it (a fallback letter is on the chip alone) — on or
 * off, so the letters can be learnt before the mode is on; the shell's `is-tree-nav` class colours them in
 */
export function TreeLabel({ id, text }: { id: string; text: string }) {
  const { keys } = useTreeNav();
  const key = keys.get(id);
  const at = key === undefined ? -1 : text.toLowerCase().indexOf(key);
  if (key === undefined || at < 0) return <>{text}</>;
  return <>{text.slice(0, at)}<span className="tree-key-letter">{text.slice(at, at + 1)}</span>{text.slice(at + 1)}</>;
}

/** The line over the tree: the way in while the keyboard is elsewhere (the shortcut, as bound), the keys while it is in */
export function TreeNavHint({ on }: { on: boolean }) {
  const t = useT();
  const { settings } = useSettings();
  if (!on) {
    const keys = formatKeys(shortcutDisplayKeys("focus-tree", settings.shortcutOverrides));
    if (keys.length === 0) return null;
    return <p className="tree-nav-hint is-off">
      <span>{keys.map((key) => <kbd className="kbd" key={key}>{key}</kbd>)}</span>
      <span>{t("or Tab in: keys walk the tree, an underlined letter jumps")}</span>
    </p>;
  }
  return <p className="tree-nav-hint" role="status">
    <span>{t("↑↓ ←→ move")}</span>
    <span>{t("letter jumps · Shift+letter peeks")}</span>
    <span>{t("Enter opens · Esc back")}</span>
  </p>;
}
