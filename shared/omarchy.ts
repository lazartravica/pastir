/**
 * Omarchy's theme, as a PC states it: `~/.config/omarchy/current/theme/` is the theme in use, swapped
 * whole by `omarchy-theme-set`, and `colors.toml` in it names the theme's sixteen ANSI colours plus
 * its background, text, accent, cursor and selection. Pastir reads that file on the PC its server
 * runs on (server/omarchy.ts) and draws itself from it (src/lib/omarchyTheme.ts). A theme may also
 * carry `pastir.json`, a Pastir theme file (docs/themes.md), which then says exactly what Pastir draws.
 */

/** What the server tells a browser about the PC's Omarchy theme. */
export interface OmarchyTheme {
  /** `current/theme.name`: the theme's slug (`tokyo-night`), or null where the file is missing */
  name: string | null;
  /** `current/theme/light.mode` exists: Omarchy calls this a light theme */
  light: boolean;
  /** `colors.toml`, read: every key whose value was a colour, lower-case keys, `#rrggbb` values */
  colors: Record<string, string>;
  /** `pastir.json` in the theme folder, as written, or null where there is none (at most OMARCHY_FILE_MAX bytes) */
  file: string | null;
}

/** A colours file or a `pastir.json` past this is not one (a theme's `colors.toml` is a few hundred bytes). */
export const OMARCHY_FILE_MAX = 64 * 1024;
/** `theme.name` holds one slug; a longer line is not one. */
export const OMARCHY_NAME_MAX = 80;

const HEX = /^#?([0-9a-f]{6}|[0-9a-f]{3})$/i;

/** A colour as Omarchy writes one (`#1a1b26`, with or without the `#`, 3 or 6 digits), as `#rrggbb`; null otherwise. */
export function omarchyColor(value: string): string | null {
  const match = HEX.exec(value.trim());
  if (!match?.[1]) return null;
  const digits = match[1].toLowerCase();
  return `#${digits.length === 3 ? [...digits].map((digit) => digit + digit).join("") : digits}`;
}

/**
 * `key = "value"` lines, as omarchy-theme-set-templates reads them: quotes and spaces off the key, blank and comment
 * lines skipped, the value taken from between its quotes (so a comment after it is ignored), or bare where there are
 * none. Only keys whose value is a colour are kept; a `[section]` header is skipped.
 */
export function parseOmarchyColors(text: string): Record<string, string> {
  const colors: Record<string, string> = {};
  if (text.length > OMARCHY_FILE_MAX) return colors;
  for (const raw of text.split("\n")) {
    const line = raw.trim();
    if (line === "" || line.startsWith("#") || line.startsWith("[")) continue;
    const equals = line.indexOf("=");
    if (equals <= 0) continue;
    const key = line.slice(0, equals).replace(/["'\s]/g, "").toLowerCase();
    if (!/^[a-z0-9_]{1,40}$/.test(key)) continue;
    const rest = line.slice(equals + 1).trim();
    const quoted = /^(["'])(.*?)\1/.exec(rest);
    const value = quoted?.[2] ?? rest.split(/\s+#/)[0] ?? "";
    const color = omarchyColor(value);
    if (color !== null) colors[key] = color;
  }
  return colors;
}

/** A theme's slug as a name: `tokyo-night` is "Tokyo Night", `catppuccin-latte` "Catppuccin Latte". */
export function omarchyThemeTitle(name: string | null): string {
  const words = (name ?? "").trim().split(/[-_\s]+/).filter((word) => word !== "");
  return words.length === 0 ? "Omarchy" : words.map((word) => word[0]!.toUpperCase() + word.slice(1)).join(" ");
}
