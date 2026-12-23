/**
 * The PC's Omarchy theme as a Pastir theme (shared/omarchy.ts says what the server sends). The
 * theme's `colors.toml` becomes the sixteen Base16 seeds an imported theme is made of, and the same
 * derivation draws it (customThemes.ts, themeDerive.ts): the colours Omarchy names are kept where they
 * read, and every other colour follows from them. A theme that carries a `pastir.json` — a Pastir theme
 * file (docs/themes.md) — is drawn from that file instead, so a theme's author can say exactly what
 * Pastir looks like under it.
 */
import { customRow, readThemeFile, type CustomTheme } from "./customThemes.ts";
import { deltaE, luminance, rgb } from "./colorMath.ts";
import { OMARCHY_FILE_MAX, OMARCHY_NAME_MAX, omarchyColor, omarchyThemeTitle, type OmarchyTheme } from "../../shared/omarchy.ts";
import { OMARCHY_ROW_ID } from "./themeBoot.ts";
import type { Base16Key } from "./themeDerive.ts";
import type { DrawnTheme, Mode } from "./themes.ts";

export { OMARCHY_ROW_ID };

/** Only what the server could have said: colours as `#rrggbb` under plain keys, a short name, a file within its cap. */
export function sanitizeOmarchy(raw: unknown): OmarchyTheme | null {
  if (typeof raw !== "object" || raw === null) return null;
  const record = raw as Record<string, unknown>;
  const colors: Record<string, string> = {};
  if (typeof record["colors"] === "object" && record["colors"] !== null) {
    for (const [key, value] of Object.entries(record["colors"] as Record<string, unknown>)) {
      const color = typeof value === "string" ? omarchyColor(value) : null;
      if (color !== null && /^[a-z0-9_]{1,40}$/.test(key)) colors[key] = color;
    }
  }
  const file = typeof record["file"] === "string" && record["file"].length <= OMARCHY_FILE_MAX ? record["file"] : null;
  if (Object.keys(colors).length === 0 && file === null) return null;
  const name = typeof record["name"] === "string" ? record["name"].split("\n")[0]!.trim().slice(0, OMARCHY_NAME_MAX) : "";
  return { name: name === "" ? null : name, light: record["light"] === true, colors, file };
}

/**
 * Omarchy's colours as Base16 seeds. The background and text are the theme's own; the hues are the
 * ANSI colours in the Base16 convention (red, yellow, green, cyan, blue, magenta), the accent takes
 * blue's seat so what Omarchy highlights with is what Pastir highlights with, and orange is the
 * bright yellow when the theme makes it a colour of its own. The greys between background and text are
 * the theme's bright black and white where they lie between the two (the derivation then moves one that
 * reads too faintly); left out otherwise, as are the two beyond the text, and the derivation steps them
 * from background to text (customThemes.ts completeSeeds), which keeps the theme's tint. Null without a
 * background and a text colour.
 */
export function omarchySeeds(colors: Readonly<Record<string, string>>): Partial<Record<Base16Key, string>> | null {
  const bg = colors["background"], fg = colors["foreground"];
  if (bg === undefined || fg === undefined) return null;
  const light = (color: string): number => luminance(rgb(color));
  const [low, high] = [Math.min(light(bg), light(fg)), Math.max(light(bg), light(fg))];
  const between = (color: string | undefined): string | undefined => color !== undefined && light(color) > low && light(color) < high ? color : undefined;
  const yellow = colors["color3"];
  // a bright yellow that is the yellow again, or a shade off it, is no orange: yellow stands in (Tokyo Night's is 6 apart, Catppuccin's 0)
  const orange = colors["color11"] !== undefined && (yellow === undefined || deltaE(colors["color11"], yellow) > 2) ? colors["color11"] : yellow;
  const seeds: Partial<Record<Base16Key, string>> = {
    base00: bg,
    base03: between(colors["color8"]),
    base04: between(colors["color7"]),
    base05: fg,
    base08: colors["color1"],
    base09: orange,
    base0A: yellow,
    base0B: colors["color2"],
    base0C: colors["color6"],
    base0D: colors["accent"] ?? colors["color4"],
    base0E: colors["color5"],
    base0F: colors["color9"],
  };
  return Object.fromEntries(Object.entries(seeds).filter(([, value]) => value !== undefined)) as Partial<Record<Base16Key, string>>;
}

/**
 * The theme Pastir draws for what the server said: the theme's own `pastir.json` when it has one that
 * reads as a theme file, else its colours as seeds under the side Omarchy names (the file reader
 * still files them by how they read). Null when neither gives a theme.
 */
export function omarchyCustomTheme(info: OmarchyTheme): CustomTheme | null {
  const title = omarchyThemeTitle(info.name);
  if (info.file !== null) {
    const read = readThemeFile(info.file, title);
    if (!("error" in read)) return read.theme;
  }
  const seeds = omarchySeeds(info.colors);
  if (seeds === null) return null;
  const read = readThemeFile(JSON.stringify({ name: title, [info.light ? "light" : "dark"]: seeds }));
  return "error" in read ? null : read.theme;
}

let lastKey = "";
let lastRow: DrawnTheme | null = null;

/**
 * The row drawn for the PC's Omarchy theme, under its own id so the boot script and the theme strip know
 * it from an imported theme; the side is the one Omarchy names when the theme has it, else the side it
 * has. One answer is kept: the same theme gives the same object, so nothing redraws on a repeated read.
 */
export function omarchyRow(info: OmarchyTheme): DrawnTheme | null {
  const key = JSON.stringify(info);
  if (key === lastKey) return lastRow;
  const theme = omarchyCustomTheme(info);
  const side: Mode = info.light ? "light" : "dark";
  lastKey = key;
  lastRow = theme === null ? null : { ...customRow(theme, side), id: OMARCHY_ROW_ID };
  return lastRow;
}
