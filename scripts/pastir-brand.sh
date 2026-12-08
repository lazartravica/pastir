#!/usr/bin/env bash
# Pastir's artwork, drawn here and rendered into every icon the web app and
# the desktop app read: a shepherd's staff. Needs rsvg-convert and
# ImageMagick; not needed to run the app.
#
#   scripts/pastir-brand.sh
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
tmp="$(mktemp -d)"; trap 'rm -rf "$tmp"' EXIT

NAVY='#2e3a59' CREAM='#fbeedc' PINK='#f4a9a0' LIGHT='#f4f6fa' DARK='#1f2430'

# The staff on a 512 grid: a straight shaft, the crook over the top, and the
# tip turned outward. One stroke, so it stays a staff at 16 pixels.
STAFF='M338 456 V190 A86 86 0 0 0 166 190 V214 Q166 252 128 266'

# staff <file> <stroke colour> <scale about the centre> [background]
staff() {
  local bg=""; [[ -n "${4:-}" ]] && bg="<rect width=\"512\" height=\"512\" fill=\"$4\"/>"
  cat > "$1" <<SVG
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">$bg
  <g transform="translate(256 256) scale($3) translate(-234 -268)">
    <path d="$STAFF" fill="none" stroke="$2" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>
SVG
}
png() { rsvg-convert -w "$2" -h "$2" "$1" -o "$3"; }

staff "$tmp/light.svg" "$LIGHT" 1.08
staff "$tmp/dark.svg" "$DARK" 1.08
staff "$tmp/tile.svg" "$CREAM" 0.84 "$NAVY"
staff "$tmp/maskable.svg" "$CREAM" 0.66 "$NAVY"
staff "$tmp/cream.svg" "$CREAM" 0.84

# the browser tab: one colour, following the scheme
cat > public/favicon.svg <<SVG
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" role="img" aria-label="Pastir">
  <style>
    .staff { fill: none; stroke: $LIGHT; }
    @media (prefers-color-scheme: light) { .staff { stroke: $DARK; } }
  </style>
  <g transform="translate(256 256) scale(1.08) translate(-234 -268)">
    <path class="staff" d="$STAFF" stroke-width="46" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
</svg>
SVG

# web app
png "$tmp/light.svg" 192 public/icons/icon-192.png
png "$tmp/light.svg" 512 public/icons/icon-512.png
png "$tmp/maskable.svg" 192 public/icons/icon-maskable-192.png
png "$tmp/maskable.svg" 512 public/icons/icon-maskable-512.png
png "$tmp/light.svg" 96 public/icons/badge-96.png
png "$tmp/tile.svg" 180 public/apple-touch-icon.png
png "$tmp/light.svg" 64 public/favicon.png
png "$tmp/light.svg" 16 "$tmp/f16.png"; png "$tmp/light.svg" 32 "$tmp/f32.png"
magick "$tmp/f16.png" "$tmp/f32.png" public/favicon.ico

# desktop and phone shells
png "$tmp/light.svg" 1024 app/assets/icon-mono-light.png
png "$tmp/dark.svg" 1024 app/assets/icon-mono-dark.png
png "$tmp/tile.svg" 1024 app/assets/icon-only.png
png "$tmp/cream.svg" 1024 app/assets/icon-foreground.png
png "$tmp/cream.svg" 1024 app/assets/pastir-sheep.png
[[ -d app/mac/Resources ]] && png "$tmp/tile.svg" 1024 app/mac/Resources/AppIcon-1024.png
[[ -d app/web ]] && { png "$tmp/tile.svg" 512 app/web/pastir-logo.png; cp public/favicon.svg app/web/pastir-sheep.svg; }

# the wordmark beside the sidebar's head: 204 x 72, the staff then the name
wordmark() {
  cat > "$tmp/word.svg" <<SVG
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 204 72">
  <g transform="translate(4 4) scale(0.125)">
    <g transform="translate(256 256) scale(1.02) translate(-234 -268)">
      <path d="$STAFF" fill="none" stroke="$2" stroke-width="50" stroke-linecap="round" stroke-linejoin="round"/>
    </g>
  </g>
  <text x="70" y="50" font-family="Adwaita Sans, Inter, Liberation Sans, sans-serif" font-weight="700" font-size="40" letter-spacing="-0.5" fill="$3">Pastir</text>
</svg>
SVG
  rsvg-convert -w 204 -h 72 "$tmp/word.svg" -o "$1"
}
wordmark src/assets/brand/logo-dark.png "$CREAM" "#ffffff"
wordmark src/assets/brand/logo-light.png "$NAVY" "$DARK"

# link preview
magick -size 1280x640 "xc:$NAVY" \( "$tmp/cream.svg" -background none -resize 420x420 \) -gravity center -composite public/social-preview.png
cp "$tmp/tile.svg" docs/brand/pastir-staff.svg
echo "pastir: artwork written"
