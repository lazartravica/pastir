import { BRAND_CREAM, BRAND_NAVY, STAFF_PATH, STAFF_TRANSFORM, TILE_RADIUS } from "../lib/brandMark.ts";

export type MarkSize = 56 | 80 | 112;

/**
 * Pastir's mark on a pairing screen, decorative: the staff on its navy tile, the app's icon (lib/brandMark.ts;
 * the sizes and the badge, `.pairing-mark` and `.pairing-badge` (upstream's `.brand-mark` is its small monochrome logo), are in styles.css beside the boot's, which draws the same mark before React loads).
 * Upstream's screens had the owner's animated sheep here, one performance per screen; the fork's brand is the
 * staff, and the screens say their state in words.
 */
export function BrandMark({ size, badge = false }: { readonly size: MarkSize; readonly badge?: boolean }) {
  const mark = (
    <span className={`pairing-mark pairing-mark-${size}`} aria-hidden="true">
      <svg viewBox="0 0 512 512" focusable="false">
        <rect width="512" height="512" rx={TILE_RADIUS} fill={BRAND_NAVY} />
        <path d={STAFF_PATH} transform={STAFF_TRANSFORM} fill="none" stroke={BRAND_CREAM} strokeWidth="46" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
  return badge ? <span className={`pairing-badge pairing-badge-${size}`}>{mark}</span> : mark;
}
