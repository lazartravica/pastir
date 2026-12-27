#!/usr/bin/env bash
#
# The shed build of the Android app (docs/native-app.md, "A PC behind a sign-in"): Pastir behind one sign-in proxy
# at one host, kept connected off screen, as an APK of its own.
#
#   app/android/shed.sh            build and sign app/android/dist/pastir.apk
#   app/android/shed.sh --release  …and publish it to PASTIR_SHED_RELEASE_REPO, tagged pastir-v<code> (never "latest")
#   app/android/shed.sh --debug    a debug build, no keystore (app/android/dist/pastir-debug.apk)
#
# local/shed.env (gitignored, like the keystore) names the installation: PASTIR_SHED_HOST and PASTIR_SHED_PATH
# (/pastir) where the PC is, PASTIR_SHED_APPLICATION_ID the package, PASTIR_SHED_RELEASE_REPO (owner/name) the
# repository --release publishes to — a private one: the APK carries the host in its manifest, and this repository
# is public. The same names in the environment override the file. The version code is this repository's commit count, so every build after a push
# counts up and the proxy's download (gatekeeper's /pastir-android/pastir.apk) picks the newest tag.
#
# Needs bun (mise), a JDK 21 (Capacitor 8 compiles for it), the Android SDK (ANDROID_HOME, else ../../../toolshed/
# android/local/sdk when it is there) and, the first time, the network: `bun run build:web` assembles the app's pages
# and carries the shell of this checkout, `bunx cap sync android` copies them in, and gradlew fetches Gradle.
#
# Signing: local/shed.keystore (alias pastir) with local/shed-upload.properties (storeFile, storePassword, keyAlias,
# keyPassword) — what PASTIR_UPLOAD_PROPERTIES names for build.gradle. Made on first use when missing. BACK BOTH UP:
# an APK signed with any other key will not install over this one.
set -euo pipefail

HERE=$(cd "$(dirname "$0")" && pwd)
APP=$(cd "$HERE/.." && pwd)
REPO=$(cd "$APP/.." && pwd)
LOCAL="$HERE/local"
OUT="$HERE/dist"
TAG_PREFIX=pastir-v

mode=build
case "${1:-}" in
  "") ;;
  --release) mode=release ;;
  --debug) mode=debug ;;
  -h|--help) sed -n '2,20p' "$0"; exit 0 ;;
  *) echo "unknown option: $1" >&2; exit 2 ;;
esac

die() { echo "shed.sh: $*" >&2; exit 1; }
say() { echo "▸ $*"; }

# --- JDK 21 ------------------------------------------------------------------
if [ -z "${JAVA_HOME:-}" ]; then
  for d in /usr/lib/jvm/java-21-openjdk-amd64 /usr/lib/jvm/java-21-openjdk /usr/lib/jvm/temurin-21 /usr/lib/jvm/default-java; do
    [ -x "$d/bin/java" ] && { JAVA_HOME=$d; break; }
  done
fi
[ -x "${JAVA_HOME:-}/bin/java" ] || die "no JDK found: install a JDK 21 or set JAVA_HOME"
export JAVA_HOME
jver=$("$JAVA_HOME/bin/java" -version 2>&1 | head -1 | sed -E 's/.*"([0-9]+)[.".].*/\1/')
[ "${jver:-0}" -ge 21 ] 2>/dev/null || die "JDK 21 or newer needed (Capacitor 8), found $jver at $JAVA_HOME"

# --- Android SDK -------------------------------------------------------------
SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [ -z "$SDK" ]; then
  for d in "$REPO/../toolshed/android/local/sdk" "$HOME/Android/Sdk" "$HOME/Library/Android/sdk"; do
    [ -d "$d/platforms" ] && { SDK=$d; break; }
  done
fi
[ -d "${SDK:-}/platforms" ] || die "no Android SDK: set ANDROID_HOME"
export ANDROID_HOME="$SDK"
APKSIGNER=$(ls -d "$SDK"/build-tools/*/apksigner 2>/dev/null | sort -V | tail -1 || true)

# --- version -----------------------------------------------------------------
export PASTIR_SHED_VERSION_CODE=$(git -C "$REPO" rev-list --count HEAD)
# the app's own version name (build.gradle versionName) with the shed suffix, as the APK will carry it
VERSION_NAME="$(sed -n 's/^ *versionName *"\([^"]*\)".*/\1/p' "$HERE/app/build.gradle" | head -1)-shed.$PASTIR_SHED_VERSION_CODE"
# --- the installation (local/shed.env) ----------------------------------------
if [ -f "$LOCAL/shed.env" ]; then
  while IFS='=' read -r k v; do
    case "$k" in PASTIR_SHED_HOST|PASTIR_SHED_PATH|PASTIR_SHED_APPLICATION_ID|PASTIR_SHED_RELEASE_REPO)
      [ -n "${!k:-}" ] || export "$k=$v" ;;
    esac
  done < "$LOCAL/shed.env"
fi
if [ "$mode" != debug ]; then
  [ -n "${PASTIR_SHED_HOST:-}" ] && [ -n "${PASTIR_SHED_APPLICATION_ID:-}" ] ||
    die "name the installation in $LOCAL/shed.env: PASTIR_SHED_HOST, PASTIR_SHED_APPLICATION_ID (PASTIR_SHED_PATH, PASTIR_SHED_RELEASE_REPO)"
fi
HOST="${PASTIR_SHED_HOST:-shed.example}"
PACKAGE="${PASTIR_SHED_APPLICATION_ID:-com.example.pastir}"

# --- keystore ----------------------------------------------------------------
if [ "$mode" != debug ]; then
  KEYSTORE="$LOCAL/shed.keystore"
  PROPS="$LOCAL/shed-upload.properties"
  mkdir -p "$LOCAL"
  if [ ! -f "$PROPS" ]; then
    [ -f "$KEYSTORE" ] && die "$KEYSTORE exists but $PROPS does not: write storeFile, storePassword, keyAlias, keyPassword"
    password=$(openssl rand -hex 24)
    say "making the shed keystore $KEYSTORE (keep it: it is the app's identity)"
    "$JAVA_HOME/bin/keytool" -genkeypair -v -keystore "$KEYSTORE" -alias pastir -keyalg RSA -keysize 2048 \
      -validity 10000 -storepass "$password" -keypass "$password" -dname "CN=Pastir, O=toolshed" >/dev/null 2>&1
    chmod 600 "$KEYSTORE"
    printf 'storeFile=%s\nstorePassword=%s\nkeyAlias=pastir\nkeyPassword=%s\n' "$KEYSTORE" "$password" "$password" > "$PROPS"
    chmod 600 "$PROPS"
  fi
  export PASTIR_UPLOAD_PROPERTIES="$PROPS"
fi

# --- the pages and the shell -------------------------------------------------
cd "$APP"
if [ ! -f "$APP/www/index.html" ] || [ ! -f "$APP/bundled-shell/shell/index.html" ] || [ "${PASTIR_SHED_REBUILD_WEB:-}" = 1 ]; then
  say "assembling the app's pages and the shell of this checkout (bun run build:web)"
  mise exec -- bun run build:web
fi
say "copying them into the Android project (cap sync)"
mise exec -- bunx cap sync android >/dev/null

# --- build -------------------------------------------------------------------
say "building $PACKAGE $VERSION_NAME for https://$HOST${PASTIR_SHED_PATH:-/pastir}/"
cd "$HERE"
task=assembleShed
[ "$mode" = debug ] && task=assembleDebug
[ "${PASTIR_SHED_DEBUGGABLE:-}" = 1 ] && say "a debuggable check build (PASTIR_SHED_DEBUGGABLE=1): do not release it"
./gradlew --console=plain -q "$task"
mkdir -p "$OUT"
if [ "$mode" = debug ]; then
  cp app/build/outputs/apk/debug/app-debug.apk "$OUT/pastir-debug.apk"
  say "built $OUT/pastir-debug.apk"
  exit 0
fi
APK="$OUT/pastir.apk"
cp app/build/outputs/apk/shed/app-shed.apk "$APK"
say "built $APK"
echo "  version      $VERSION_NAME ($PASTIR_SHED_VERSION_CODE)"
echo "  size         $(( $(stat -c %s "$APK") / 1024 )) KB"
if [ -n "$APKSIGNER" ]; then
  echo "  certificate  $("$APKSIGNER" verify --print-certs "$APK" | sed -n 's/.*SHA-256 digest: *//p' | head -1)"
fi

# --- release -----------------------------------------------------------------
if [ "$mode" = release ]; then
  command -v gh >/dev/null || die "gh is needed for --release"
  TAG="$TAG_PREFIX$PASTIR_SHED_VERSION_CODE"
  cd "$REPO"
  # never this public repository: the APK and these notes name the installation
  [ -n "${PASTIR_SHED_RELEASE_REPO:-}" ] || die "PASTIR_SHED_RELEASE_REPO (a private owner/name) is needed for --release"
  R=(-R "$PASTIR_SHED_RELEASE_REPO")
  [ "${PASTIR_SHED_DEBUGGABLE:-}" = 1 ] && die "a debuggable build is not released"
  if gh release view "${R[@]}" "$TAG" >/dev/null 2>&1; then
    say "release $TAG exists: replacing its APK"
    gh release upload "${R[@]}" "$TAG" "$APK" --clobber
  else
    say "publishing release $TAG"
    gh release create "${R[@]}" "$TAG" "$APK" --latest=false --title "Pastir for Android (shed) $VERSION_NAME" --notes "$(cat <<NOTES
The shed build of the Android app: Pastir behind a sign-in proxy, kept connected in a pocket (docs/native-app.md, "A PC behind a sign-in").

- package \`$PACKAGE\`, version \`$VERSION_NAME\` (\`$PASTIR_SHED_VERSION_CODE\`), for \`https://$HOST${PASTIR_SHED_PATH:-/pastir}/\`
- install the APK, then pair the phone from the proxy's page (the Toolshed's \`/pastir-android\`)
- not the store app and not the Nightly: a \`pastir-v*\` release is never marked latest
NOTES
)"
  fi
  echo "  download     $(gh release view "${R[@]}" "$TAG" --json url -q .url)"
fi
