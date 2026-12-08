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

bun install --frozen-lockfile
bun run build
for crate in pty-sidecar acp-keeper; do (cd "crates/$crate" && cargo build --release --locked); done
# build-remote-bundle.ts looks for the keeper beside the PTY host it is given
cp crates/acp-keeper/target/release/pastir-acp-keeper crates/pty-sidecar/target/release/pastir-acp-keeper
HERDR_BUNDLE_PTY_SIDECAR="$PWD/crates/pty-sidecar/target/release/pastir-pty-sidecar" bun run build:remote linux-x64

SHA="$(sha256sum remote-bundles/herdr-web-ui-linux-x64.tgz | cut -d' ' -f1)"
grep -q "\"$SHA\"" remote-bundles/manifest-linux-x64.json || { echo "manifest does not name the archive just built" >&2; exit 1; }

if [[ -n "$TAG" ]]; then
  gh release create "$TAG" --repo "$REPO" --target "$(git rev-parse HEAD)" --title "Pastir $TAG" \
    --notes "Linux x64 runtime bundle, built from $(git rev-parse --short HEAD)." \
    remote-bundles/herdr-web-ui-linux-x64.tgz remote-bundles/manifest-linux-x64.json
fi

echo
echo "For toolshed's devbox-image/provision.sh:"
echo "  PASTIR_RELEASE=${TAG:-<tag>}"
echo "  PASTIR_SHA256=$SHA"
