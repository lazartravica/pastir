import { describe, expect, it } from "bun:test";
import { omarchyColor, omarchyThemeTitle, parseOmarchyColors } from "./omarchy.ts";

const TOKYO = `accent = "#7aa2f7"
cursor = "#c0caf5"
foreground = "#a9b1d6"
background = "#1a1b26"
selection_foreground = "#c0caf5"
selection_background = "#7aa2f7"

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
`;

describe("parseOmarchyColors", () => {
  it("reads Omarchy's colors.toml as a map of lower-case keys to #rrggbb", () => {
    const colors = parseOmarchyColors(TOKYO);
    expect(colors["background"]).toBe("#1a1b26");
    expect(colors["accent"]).toBe("#7aa2f7");
    expect(colors["color15"]).toBe("#acb0d0");
    expect(Object.keys(colors)).toHaveLength(22);
  });

  it("takes the value from between its quotes, so a trailing comment is ignored, and reads bare and short colours", () => {
    const colors = parseOmarchyColors(`# a comment\n[colors]\nBackground = "#ABCDEF" # the page\nfoo = 123456\naccent = '#fff'\nbare = #0a0B0c  # no quotes\n broken = "nope"\n`);
    expect(colors).toEqual({ background: "#abcdef", foo: "#123456", accent: "#ffffff", bare: "#0a0b0c" });
  });

  it("reads nothing from a file too large to be one", () => {
    expect(parseOmarchyColors(`background = "#000000"\n${"#".repeat(70_000)}`)).toEqual({});
  });
});

describe("omarchyColor", () => {
  it("accepts 3 and 6 hex digits with or without #, nothing else", () => {
    expect(omarchyColor("#1A1b26")).toBe("#1a1b26");
    expect(omarchyColor("abc")).toBe("#aabbcc");
    expect(omarchyColor("#12345")).toBeNull();
    expect(omarchyColor("rgb(1,2,3)")).toBeNull();
  });
});

describe("omarchyThemeTitle", () => {
  it("writes a slug as words, and Omarchy for none", () => {
    expect(omarchyThemeTitle("tokyo-night")).toBe("Tokyo Night");
    expect(omarchyThemeTitle("rose_pine dawn\n")).toBe("Rose Pine Dawn");
    expect(omarchyThemeTitle(null)).toBe("Omarchy");
    expect(omarchyThemeTitle("  ")).toBe("Omarchy");
  });
});
