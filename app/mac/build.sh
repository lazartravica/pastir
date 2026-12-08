#!/bin/sh
#   PASTIR_SIGN_IDENTITY   "Developer ID Application: …" to sign for distribution; ad hoc without it
#   PASTIR_KEYCHAIN        the keychain holding that identity, when it is not the default one
#   PASTIR_NOTARY_KEY      an App Store Connect API key (.p8) to notarize and staple the DMG, with
#   PASTIR_NOTARY_KEY_ID   its key ID and
#   PASTIR_NOTARY_ISSUER   its issuer ID
set -eu
cd "$(dirname "$0")"

version=${PASTIR_MAC_VERSION:-1.0.0}
build=${PASTIR_MAC_BUILD:-1}
app=build/Pastir.app
# numbers and dots only, as macOS takes a bundle's version: anything else would also break the sed below
for value in "$version" "$build"; do
  case $value in
    '' | .* | *. | *..* | *[!0-9.]*)
      echo "PASTIR_MAC_VERSION and PASTIR_MAC_BUILD take numbers and dots (1.2.3), not '$value'" >&2
      exit 1
      ;;
  esac
done
# the keychain as one argument, whatever its path holds
if [ -n "${PASTIR_KEYCHAIN:-}" ]; then set -- --keychain "$PASTIR_KEYCHAIN"; else set --; fi

swift build -c release --arch arm64 --arch x86_64
bin=$(swift build -c release --arch arm64 --arch x86_64 --show-bin-path)

rm -rf build
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources" build/AppIcon.iconset
cp "$bin/PastirMac" "$app/Contents/MacOS/Pastir"
sed -e "s/@VERSION@/$version/" -e "s/@BUILD@/$build/" Info.plist > "$app/Contents/Info.plist"

for size in 16 32 128 256 512; do
  sips -z "$size" "$size" Resources/AppIcon-1024.png --out "build/AppIcon.iconset/icon_${size}x${size}.png" >/dev/null
  sips -z $((size * 2)) $((size * 2)) Resources/AppIcon-1024.png --out "build/AppIcon.iconset/icon_${size}x${size}@2x.png" >/dev/null
done
iconutil -c icns build/AppIcon.iconset -o "$app/Contents/Resources/AppIcon.icns"
cp -R Resources/ko.lproj "$app/Contents/Resources/"
cp Resources/carry-drafts.js "$app/Contents/Resources/"
cp Resources/title-bar.js "$app/Contents/Resources/"

if [ -n "${PASTIR_SIGN_IDENTITY:-}" ]; then
  codesign --force --options runtime --timestamp --entitlements Pastir.entitlements "$@" --sign "$PASTIR_SIGN_IDENTITY" "$app"
else
  codesign --force --entitlements Pastir.entitlements --sign - "$app"
fi
codesign --verify --strict "$app"

mkdir build/dmg
cp -R "$app" build/dmg/
ln -s /Applications build/dmg/Applications
hdiutil create -quiet -volname Pastir -srcfolder build/dmg -ov -format UDZO build/Pastir.dmg
rm -rf build/dmg

if [ -n "${PASTIR_SIGN_IDENTITY:-}" ]; then
  codesign --force --timestamp "$@" --sign "$PASTIR_SIGN_IDENTITY" build/Pastir.dmg
fi
if [ -n "${PASTIR_NOTARY_KEY:-}" ]; then
  xcrun notarytool submit build/Pastir.dmg --key "$PASTIR_NOTARY_KEY" --key-id "$PASTIR_NOTARY_KEY_ID" --issuer "$PASTIR_NOTARY_ISSUER" --wait
  xcrun stapler staple build/Pastir.dmg
  spctl --assess --type open --context context:primary-signature --verbose build/Pastir.dmg
fi
echo "built $(pwd)/build/Pastir.dmg"
