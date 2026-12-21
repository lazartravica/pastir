#!/usr/bin/env bash
# Installs the Pastir desktop app (app/electron, the Linux x64 AppImage) for the current user on a
# Linux desktop: the AppImage into ~/Applications, its icon and a launcher entry beside the user's
# other apps, and the pastir:// link scheme. No root. Run it again to take a newer release.
#
#   scripts/pastir-desktop-install.sh            the latest release of $PASTIR_REPO
#   scripts/pastir-desktop-install.sh v0.2.0     that release
#   PASTIR_APPIMAGE=./Pastir-linux-x64.AppImage scripts/pastir-desktop-install.sh   a file already here
set -euo pipefail
REPO="${PASTIR_REPO:-lazartravica/pastir}"
TAG="${1:-latest}"
APP="$HOME/Applications/Pastir-linux-x64.AppImage"
mkdir -p "$HOME/Applications" "$HOME/.local/share/applications" "$HOME/.local/share/icons/hicolor/256x256/apps"

if [[ -n "${PASTIR_APPIMAGE:-}" ]]; then
  cp -f "$PASTIR_APPIMAGE" "$APP.new"
else
  url="https://github.com/$REPO/releases/$([[ "$TAG" == latest ]] && echo "latest/download" || echo "download/$TAG")/Pastir-linux-x64.AppImage"
  echo "downloading $url"
  curl -fL --progress-bar -o "$APP.new" "$url"
fi
chmod 755 "$APP.new"
mv -f "$APP.new" "$APP"

# the icon the build put inside the AppImage
tmp=$(mktemp -d)
( cd "$tmp" && "$APP" --appimage-extract 'usr/share/icons/hicolor/256x256/apps/pastir.png' >/dev/null 2>&1 ) || true
icon="$tmp/squashfs-root/usr/share/icons/hicolor/256x256/apps/pastir.png"
[[ -f "$icon" ]] && cp -f "$icon" "$HOME/.local/share/icons/hicolor/256x256/apps/pastir.png"
rm -rf "$tmp"

cat > "$HOME/.local/share/applications/Pastir.desktop" <<EOF
[Desktop Entry]
Name=Pastir
Comment=Your coding agents and terminals, on every machine you keep in herdr
Exec=$APP %U
Icon=pastir
Terminal=false
Type=Application
Categories=Development;
MimeType=x-scheme-handler/pastir;
StartupWMClass=Pastir
EOF
update-desktop-database "$HOME/.local/share/applications" 2>/dev/null || true
xdg-mime default Pastir.desktop x-scheme-handler/pastir 2>/dev/null || true
echo "installed $APP and the Pastir launcher entry"
