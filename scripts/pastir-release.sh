#!/usr/bin/env bash
# Build Pastir's Linux runtime bundle: the compiled server, the web client, the
# PTY host, the ACP keeper and the pinned herdr, as one archive with a manifest.
# It is what a hub runs (toolshed's devbox-image, stage `pastir`) and what a
# Pastir server installs on each PC it connects to over ssh.
#
#   scripts/pastir-release.sh            build into remote-bundles/, print the pins
#   scripts/pastir-release.sh v0.1.0     the same, then publish it as that GitHub
#                                        release of $PASTIR_REPO (needs `gh`)
#
# Needs bun (mise.toml pins it) and cargo.
set -euo pipefail
cd "$(dirname "$0")/.."
TAG="${1:-}"
REPO="${PASTIR_REPO:-lazartravica/pastir}"
# the hub's updater compares the tag with the version the build stamps (package.json): the two must agree
if [[ -n "$TAG" ]]; then
  PKG_VERSION="$(sed -n 's/^  "version": "\([^"]*\)",$/\1/p' package.json)"
  [[ "$TAG" == "v$PKG_VERSION" ]] || { echo "tag $TAG does not match package.json's version $PKG_VERSION" >&2; exit 1; }
fi

bun install --frozen-lockfile
bun run build
for crate in pty-sidecar acp-keeper; do (cd "crates/$crate" && cargo build --release --locked); done
# build-remote-bundle.ts looks for the keeper beside the PTY host it is given
cp crates/acp-keeper/target/release/pastir-acp-keeper crates/pty-sidecar/target/release/pastir-acp-keeper
HERDR_BUNDLE_PTY_SIDECAR="$PWD/crates/pty-sidecar/target/release/pastir-pty-sidecar" bun run build:remote linux-x64

SHA="$(sha256sum remote-bundles/herdr-web-ui-linux-x64.tgz | cut -d' ' -f1)"
grep -q "\"$SHA\"" remote-bundles/manifest-linux-x64.json || { echo "manifest does not name the archive just built" >&2; exit 1; }

if [[ -n "$TAG" ]]; then
  # the desktop installers and their update feed, when app/electron was built (bun scripts/build.ts dist there,
  # with PASTIR_UPDATE_FEED set): the AppImage and deb update themselves from latest-linux.yml
  DESKTOP=()
  for f in app/electron/dist/Pastir-linux-x64.AppImage app/electron/dist/Pastir-linux-x64.deb app/electron/dist/latest-linux.yml; do
    [[ -f "$f" ]] && DESKTOP+=("$f")
  done
  NOTES="$(awk -v v="${TAG#v}" '$0 ~ "^## \\[" v "\\]" {on=1; next} /^## \[/ {on=0} on' CHANGELOG.md)"
  gh release create "$TAG" --repo "$REPO" --target "$(git rev-parse HEAD)" --title "Pastir $TAG" \
    --notes "${NOTES:-Linux x64 runtime bundle, built from $(git rev-parse --short HEAD).}" \
    remote-bundles/herdr-web-ui-linux-x64.tgz remote-bundles/manifest-linux-x64.json "${DESKTOP[@]}"
fi

echo
echo "For toolshed's devbox-image/provision.sh:"
echo "  PASTIR_RELEASE=${TAG:-<tag>}"
echo "  PASTIR_SHA256=$SHA"
