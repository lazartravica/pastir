/**
 * Pastir's mark as a page draws it: the shepherd's staff on its navy tile, the launcher icon
 * (scripts/pastir-brand.sh holds the same path and colours and renders every icon from them). One
 * SVG string, so the hosted shell's boot (lib/relay/boot.ts, before React is loaded) and BrandMark.tsx
 * draw the same thing. Static: the pairing screens say their state in words.
 */
export const STAFF_PATH = "M338 456 V190 A86 86 0 0 0 166 190 V214 Q166 252 128 266";
export const STAFF_TRANSFORM = "translate(256 256) scale(0.84) translate(-234 -268)";
export const BRAND_NAVY = "#2e3a59";
export const BRAND_CREAM = "#fbeedc";
/** The tile's corner, as the launcher masks it. */
export const TILE_RADIUS = 112;

export function brandMarkSvg(): string {
  return `<svg viewBox="0 0 512 512" aria-hidden="true" focusable="false"><rect width="512" height="512" rx="${TILE_RADIUS}" fill="${BRAND_NAVY}"/><path d="${STAFF_PATH}" transform="${STAFF_TRANSFORM}" fill="none" stroke="${BRAND_CREAM}" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
}
