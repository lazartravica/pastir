/**
 * A modifier tapped on its own — pressed and released with nothing between: no other key, no click, no loss of
 * the window's focus — is a shortcut of its own, the way a lone Alt opens a Windows program's menus (Jump in the
 * sidebar is bound to it, lib/shortcuts.ts `tapShortcut`). Pure: useShortcuts feeds it the keyboard events and acts
 * on what it answers; a pointer press, a blur or the page hiding cancel the tap in hand.
 */
export type TapModifier = "alt" | "ctrl" | "meta" | "shift";

export interface TapKeyLike {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
  repeat?: boolean;
}

const MODIFIER_OF_KEY: Readonly<Record<string, TapModifier>> = { Alt: "alt", Control: "ctrl", Meta: "meta", Shift: "shift" };

/** The modifier a key event's `key` names; AltGraph is a layout's own level shift and never a tap */
export function tapModifierOf(key: string): TapModifier | null {
  return MODIFIER_OF_KEY[key] ?? null;
}

/** Whether a modifier other than the one named is held on the event */
function othersHeld(event: TapKeyLike, modifier: TapModifier): boolean {
  return (event.ctrlKey && modifier !== "ctrl") || (event.altKey && modifier !== "alt") || (event.shiftKey && modifier !== "shift") || (event.metaKey && modifier !== "meta");
}

export class ModifierTap {
  private armed: TapModifier | null = null;

  /** `wanted`: whether a tap of this modifier does anything here; one that does not is left to the browser */
  constructor(private readonly wanted: (modifier: TapModifier) => boolean) {}

  /**
   * A keydown. True when the key is the start of a tap being watched (or that modifier still held, repeating):
   * the caller prevents its default, which keeps a browser's own lone-Alt menu away. Any other key ends the tap.
   */
  keydown(event: TapKeyLike): boolean {
    const modifier = tapModifierOf(event.key);
    if (modifier === null || othersHeld(event, modifier) || !this.wanted(modifier)) {
      this.armed = null;
      return false;
    }
    if (event.repeat) return this.armed === modifier;
    this.armed = modifier;
    return true;
  }

  /** A keyup: the modifier whose tap just completed, or null. Any other key's release ends the tap. */
  keyup(event: TapKeyLike): TapModifier | null {
    const done = this.armed !== null && tapModifierOf(event.key) === this.armed ? this.armed : null;
    this.armed = null;
    return done;
  }

  /** Nothing is a tap any more: a pointer pressed, the window blurred (Alt+Tab), the page hidden */
  cancel(): void {
    this.armed = null;
  }
}
