import { describe, expect, it } from "bun:test";

import { ModifierTap, tapModifierOf, type TapKeyLike } from "./modifierTap.ts";

function key(name: string, patch: Partial<TapKeyLike> = {}): TapKeyLike {
  return { key: name, ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, ...patch };
}
const altDown = key("Alt", { altKey: true });
const altUp = key("Alt");

describe("ModifierTap", () => {
  it("answers a lone Alt pressed and released", () => {
    const tap = new ModifierTap(() => true);
    expect(tap.keydown(altDown)).toBe(true);
    expect(tap.keyup(altUp)).toBe("alt");
    expect(tap.keyup(altUp)).toBeNull();
  });

  it("is no tap once another key is pressed while the modifier is held (herdr's Alt+arrows, Alt+Enter)", () => {
    const tap = new ModifierTap(() => true);
    tap.keydown(altDown);
    expect(tap.keydown(key("ArrowLeft", { altKey: true }))).toBe(false);
    expect(tap.keyup(key("ArrowLeft", { altKey: true }))).toBeNull();
    expect(tap.keyup(altUp)).toBeNull();
  });

  it("refuses Alt pressed with another modifier down, and AltGraph", () => {
    const tap = new ModifierTap(() => true);
    expect(tap.keydown(key("Alt", { altKey: true, shiftKey: true }))).toBe(false);
    expect(tap.keyup(key("Alt", { shiftKey: true }))).toBeNull();
    expect(tap.keydown(key("AltGraph", { altKey: true }))).toBe(false);
    expect(tapModifierOf("AltGraph")).toBeNull();
    expect(tapModifierOf("Control")).toBe("ctrl");
  });

  it("leaves a modifier nobody wants to the browser", () => {
    const tap = new ModifierTap((modifier) => modifier === "alt");
    expect(tap.keydown(key("Control", { ctrlKey: true }))).toBe(false);
    expect(tap.keyup(key("Control"))).toBeNull();
  });

  it("keeps the tap through the key's own repeats, and drops it on cancel (a click, Alt+Tab's blur)", () => {
    const tap = new ModifierTap(() => true);
    tap.keydown(altDown);
    expect(tap.keydown({ ...altDown, repeat: true })).toBe(true);
    expect(tap.keyup(altUp)).toBe("alt");
    tap.keydown(altDown);
    tap.cancel();
    expect(tap.keyup(altUp)).toBeNull();
  });
});
