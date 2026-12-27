#!/usr/bin/env bash
# Pastir's artwork, drawn here and rendered into every icon the web app and
# the desktop app read, and into the phone apps' launcher icons, splash
# screens and notification icon: a shepherd's staff. Needs rsvg-convert and
# ImageMagick (magick or convert); not needed to run the app.
#
#   scripts/pastir-brand.sh          everything
#   scripts/pastir-brand.sh web      the web app, the desktop shells, the wordmark, the preview
#   scripts/pastir-brand.sh apps     the Android and iOS apps (icons, splash, notification icon)
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
ONLY="${1:-}"
MAGICK="$(command -v magick || command -v convert)"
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
plain() { printf '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512"><rect width="512" height="512" fill="%s"/></svg>' "$2" > "$1"; }

staff "$tmp/light.svg" "$LIGHT" 1.08
staff "$tmp/dark.svg" "$DARK" 1.08
staff "$tmp/tile.svg" "$CREAM" 0.84 "$NAVY"
staff "$tmp/maskable.svg" "$CREAM" 0.66 "$NAVY"
staff "$tmp/cream.svg" "$CREAM" 0.84
plain "$tmp/navy.svg" "$NAVY"

if [[ -z "$ONLY" || "$ONLY" == web ]]; then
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
"$MAGICK" "$tmp/f16.png" "$tmp/f32.png" public/favicon.ico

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
"$MAGICK" -size 1280x640 "xc:$NAVY" \( "$tmp/cream.svg" -background none -resize 420x420 \) -gravity center -composite public/social-preview.png
cp "$tmp/tile.svg" docs/brand/pastir-staff.svg
fi

# the phone apps. Android's launcher is adaptive: the staff on transparent as the foreground and
# a navy square as the background, each already inset 16.7% by mipmap-anydpi-v26/ic_launcher.xml,
# so the staff at the tile's size sits inside every mask; the square and round files are for
# launchers older than that. The splash screens (Capacitor's set, one per density, orientation and
# night) are the staff on navy sized to the short side, and so are the Play listing icon, the iOS
# icon and app/assets/splash*.png. The notification's small icon is a vector: Android draws it
# white from its alpha alone, so the staff's stroke is all there is to it.
if [[ -z "$ONLY" || "$ONLY" == apps ]]; then
  res=app/android/app/src/main/res
  png "$tmp/cream.svg" 1024 app/assets/icon-foreground.png
  png "$tmp/navy.svg" 1024 app/assets/icon-background.png
  for density in ldpi:36 mdpi:48 hdpi:72 xhdpi:96 xxhdpi:144 xxxhdpi:192; do
    dir="$res/mipmap-${density%%:*}"; size="${density##*:}"
    png "$tmp/tile.svg" "$size" "$dir/ic_launcher.png"
    png "$tmp/cream.svg" "$size" "$dir/ic_launcher_foreground.png"
    png "$tmp/navy.svg" "$size" "$dir/ic_launcher_background.png"
    "$MAGICK" -size "${size}x${size}" xc:none -fill white -draw "circle $((size / 2)),$((size / 2)) $((size / 2)),0" "$tmp/round-mask.png"
    "$MAGICK" "$dir/ic_launcher.png" "$tmp/round-mask.png" -alpha off -compose CopyOpacity -composite "$dir/ic_launcher_round.png"
  done
  # splash <file> <width> <height>: the staff over the short side's middle half
  splash() {
    local short=$(( $2 < $3 ? $2 : $3 ))
    png "$tmp/cream.svg" $(( short / 2 )) "$tmp/splash-staff.png"
    "$MAGICK" -size "$2x$3" "xc:$NAVY" "$tmp/splash-staff.png" -gravity center -composite "$1"
  }
  while IFS= read -r file; do
    splash "$file" $(identify -format '%w %h' "$file")
  done < <(find "$res" -name splash.png | sort)
  splash app/assets/splash.png 2732 2732
  splash app/assets/splash-dark.png 2732 2732
  png "$tmp/tile.svg" 512 app/store/android/icon-512.png
  [[ -d app/ios/App/App/Assets.xcassets/AppIcon.appiconset ]] && png "$tmp/tile.svg" 1024 app/ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png
  cat > app/android/pastir-push/src/main/res/drawable/ic_stat_pastir.xml <<XML
<?xml version="1.0" encoding="utf-8"?>
<!-- the notification's small icon: the staff, white on transparent as Android asks (scripts/pastir-brand.sh) -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="512"
    android:viewportHeight="512">
    <group
        android:pivotX="234"
        android:pivotY="268"
        android:scaleX="1.08"
        android:scaleY="1.08"
        android:translateX="22"
        android:translateY="-12">
        <path
            android:pathData="$STAFF"
            android:strokeColor="#FFFFFFFF"
            android:strokeWidth="56"
            android:strokeLineCap="round"
            android:strokeLineJoin="round" />
    </group>
</vector>
XML
fi
echo "pastir: artwork written"
