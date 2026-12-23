import { describe, expect, it } from "bun:test";
import { parseOmarchyColors, type OmarchyTheme } from "../../shared/omarchy.ts";
import { omarchyCustomTheme, omarchyRow, omarchySeeds, OMARCHY_ROW_ID, sanitizeOmarchy } from "./omarchyTheme.ts";
import { THEME_VARS } from "./themeBoot.ts";
import { contrast } from "./colorMath.ts";

const TOKYO = parseOmarchyColors(`accent = "#7aa2f7"
cursor = "#c0caf5"
foreground = "#a9b1d6"
background = "#1a1b26"
color0 = "#32344a"
color1 = "#f7768e"
color2 = "#9ece6a"
color3 = "#e0af68"
color4 = "#7aa2f7"
color5 = "#ad8ee6"
color6 = "#449dab"
color7 = "#787c99"
color8 = "#444b6a"
color9 = "#ff7a93"
color10 = "#b9f27c"
color11 = "#ff9e64"
color12 = "#7da6ff"
color13 = "#bb9af7"
color14 = "#0db9d7"
color15 = "#acb0d0"
`);

// Omarchy's catppuccin-latte, a light theme whose "white" is lighter than its text
const LATTE = parseOmarchyColors(`accent = "#8839ef"
foreground = "#4c4f69"
background = "#eff1f5"
color0 = "#5c5f77"
color1 = "#d20f39"
color2 = "#40a02b"
color3 = "#df8e1d"
color4 = "#1e66f5"
color5 = "#ea76cb"
color6 = "#179299"
color7 = "#acb0be"
color8 = "#6c6f85"
color9 = "#d20f39"
color11 = "#df8e1d"
color15 = "#bcc0cc"
`);

const info = (colors: Record<string, string>, more: Partial<OmarchyTheme> = {}): OmarchyTheme => ({ name: "tokyo-night", light: false, colors, file: null, ...more });

describe("omarchySeeds", () => {
  it("puts the background, text, ANSI hues and the accent in their Base16 seats", () => {
    const seeds = omarchySeeds(TOKYO)!;
    expect(seeds.base00).toBe("#1a1b26");
    expect(seeds.base05).toBe("#a9b1d6");
    expect(seeds.base08).toBe("#f7768e");
    expect(seeds.base0A).toBe("#e0af68");
    expect(seeds.base0B).toBe("#9ece6a");
    expect(seeds.base0C).toBe("#449dab");
    expect(seeds.base0D).toBe("#7aa2f7");
    expect(seeds.base0E).toBe("#ad8ee6");
    // Tokyo Night's bright yellow is an orange of its own
    expect(seeds.base09).toBe("#ff9e64");
    // the greys lie between background and text, so they are the theme's own
    expect(seeds.base03).toBe("#444b6a");
    expect(seeds.base04).toBe("#787c99");
    // the two beyond the text are left to the derivation
    expect(seeds.base06).toBeUndefined();
    expect(seeds.base07).toBeUndefined();
  });

  it("takes the accent over blue, yellow for a bright yellow that is the yellow again, and the greys that lie between", () => {
    const seeds = omarchySeeds(LATTE)!;
    expect(seeds.base0D).toBe("#8839ef");
    expect(seeds.base09).toBe("#df8e1d");
    // the light theme's greys both lie between its background and its text: the derivation makes the faint one read
    expect(seeds.base04).toBe("#acb0be");
    expect(seeds.base03).toBe("#6c6f85");
    const row = omarchyRow(info(LATTE, { name: "catppuccin-latte", light: true }))!;
    expect(row.mode).toBe("light");
    expect(contrast(row.vars!["text-dim"]!, row.vars!["bg"]!)).toBeGreaterThanOrEqual(4.5);
    // a grey outside the two is left out: a "white" lighter than a light theme's background
    expect(omarchySeeds({ ...LATTE, color7: "#ffffff" })!.base04).toBeUndefined();
  });

  it("is nothing without a background and a text colour", () => {
    expect(omarchySeeds({ accent: "#7aa2f7" })).toBeNull();
    expect(omarchySeeds({ background: "#000000" })).toBeNull();
  });
});

describe("omarchyCustomTheme", () => {
  it("makes a dark theme named after the slug, with every seed filled", () => {
    const theme = omarchyCustomTheme(info(TOKYO))!;
    expect(theme.name).toBe("Tokyo Night");
    expect(theme.dark?.base00).toBe("#1a1b26");
    expect(theme.dark?.base01).toMatch(/^#[0-9a-f]{6}$/);
    expect(theme.light).toBeUndefined();
  });

  it("files a light theme by its colours, whatever side Omarchy names", () => {
    expect(omarchyCustomTheme(info(LATTE, { name: "catppuccin-latte", light: true }))!.light?.base00).toBe("#eff1f5");
    // light.mode on colours that read dark: the theme is dark, and drawn as such
    const dark = omarchyCustomTheme(info(TOKYO, { light: true }))!;
    expect(dark.dark?.base00).toBe("#1a1b26");
    expect(omarchyRow(info(TOKYO, { light: true }))!.mode).toBe("dark");
  });

  it("draws a pastir.json in the theme folder over the colours", () => {
    const file = JSON.stringify({ name: "Mine", dark: { base00: "#101010", base05: "#e0e0e0", base0D: "#ff0000" } });
    const theme = omarchyCustomTheme(info(TOKYO, { file }))!;
    expect(theme.name).toBe("Mine");
    expect(theme.dark?.base0D).toBe("#ff0000");
    // one that is not a theme file is passed over for the colours
    expect(omarchyCustomTheme(info(TOKYO, { file: "not json" }))!.name).toBe("Tokyo Night");
    // and nothing is drawn from a file alone that is not one
    expect(omarchyCustomTheme({ name: null, light: false, colors: {}, file: "{}" })).toBeNull();
  });
});

describe("omarchyRow", () => {
  it("is a row under the Omarchy id whose variables are the theme's, readable, and the same object for the same theme", () => {
    const row = omarchyRow(info(TOKYO))!;
    expect(row.id).toBe(OMARCHY_ROW_ID);
    expect(row.mode).toBe("dark");
    expect(row.bg).toBe("#1a1b26");
    expect(row.vars?.["accent"]).toBe("#7aa2f7");
    expect(Object.keys(row.vars!).every((name) => THEME_VARS.includes(name))).toBe(true);
    expect(contrast(row.vars!["text"]!, row.vars!["bg"]!)).toBeGreaterThanOrEqual(4.5);
    expect(omarchyRow(info(TOKYO))).toBe(row);
    expect(omarchyRow({ ...info(TOKYO), name: "other" })).not.toBe(row);
    expect(omarchyRow({ name: null, light: false, colors: { accent: "#000000" }, file: null })).toBeNull();
  });
});

describe("sanitizeOmarchy", () => {
  it("keeps only colours under plain keys, a one-line name and a file within its cap", () => {
    expect(sanitizeOmarchy({ name: "tokyo-night\nextra", light: 1, colors: { background: "#1A1B26", bad: "red", "weird key": "#000000" }, file: 7 }))
      .toEqual({ name: "tokyo-night", light: false, colors: { background: "#1a1b26" }, file: null });
    expect(sanitizeOmarchy({ colors: {}, file: null })).toBeNull();
    expect(sanitizeOmarchy(null)).toBeNull();
    expect(sanitizeOmarchy({ name: "", light: true, colors: {}, file: "{}" })).toEqual({ name: null, light: true, colors: {}, file: "{}" });
  });
});
