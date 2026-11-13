#!/usr/bin/env bash
# Makes an APK for this checkout from a cached one ("shell") whose native part is
# the same, by swapping in a freshly built JS bundle. Takes about a minute instead of
# a full Gradle build. CI uses it when only JS changed (same native fingerprint).
#
# usage: repack-apk.sh <shell dir> <out.apk>
#   <shell dir> is what build-apk.sh wrote: rt-buddy.apk, assets.sha256, debug.keystore.
#
# The bundle is made exactly as the React Native Gradle plugin makes it (Expo's
# export:embed, then hermesc with the same flags), except that Metro's cache is kept.
# Exit 3: the bundle's images differ from the shell's (they live in res/, not in the
# bundle), so the caller must do a full build instead.
set -euo pipefail
SHELL_DIR=$(cd "${1:?shell dir}" && pwd)
OUT=${2:?out.apk}
OUT=$(cd "$(dirname "$OUT")" && pwd)/$(basename "$OUT")
HERE=$(cd "$(dirname "$0")" && pwd)
MOBILE=$(cd "$HERE/.." && pwd)
: "${ANDROID_HOME:?ANDROID_HOME must point at the Android SDK (for zipalign and apksigner)}"
BT=$(find "$ANDROID_HOME/build-tools" -mindepth 1 -maxdepth 1 -type d | sort -V | tail -1)
WORK=$(mktemp -d)
trap 'rm -rf "$WORK"' EXIT
export EXPO_NO_TELEMETRY=1

cd "$MOBILE"
node_resolve() { node --print "require.resolve('$1', { paths: [require.resolve('$2')] })"; }
CLI=$(node_resolve @expo/cli expo/package.json)
HERMESC="$(dirname "$(node_resolve hermes-compiler/package.json react-native/package.json)")/hermesc/linux64-bin/hermesc"
ENTRY=$(node -e "require('expo/scripts/resolveAppEntry')" "$MOBILE" android absolute)

start=$SECONDS
mkdir -p "$WORK/res"
node "$CLI" export:embed --platform android --dev false \
  --entry-file "$ENTRY" \
  --bundle-output "$WORK/index.android.bundle" \
  --assets-dest "$WORK/res" \
  --sourcemap-output "$WORK/index.android.bundle.packager.map" \
  --minify false
"$HERMESC" -w -emit-binary -max-diagnostic-width=80 \
  -out "$WORK/index.android.bundle.hbc" "$WORK/index.android.bundle" -O -output-source-map
mv "$WORK/index.android.bundle.hbc" "$WORK/index.android.bundle"
echo "JS bundle built in $((SECONDS - start)) s"

python3 "$HERE/repack-apk.py" manifest "$WORK/res" > "$WORK/assets.sha256"
if ! diff -u "$SHELL_DIR/assets.sha256" "$WORK/assets.sha256"; then
  echo "::notice::The JS bundle's images changed since the cached APK was built; doing a full build instead."
  exit 3
fi

python3 "$HERE/repack-apk.py" swap "$SHELL_DIR/rt-buddy.apk" "$WORK/index.android.bundle" "$WORK/unaligned.apk"
# Native libraries are stored uncompressed and must sit on 16 KB page boundaries.
"$BT/zipalign" -P 16 -f 4 "$WORK/unaligned.apk" "$WORK/aligned.apk"
"$BT/apksigner" sign --ks "$SHELL_DIR/debug.keystore" --ks-pass pass:android \
  --ks-key-alias androiddebugkey --key-pass pass:android --v4-signing-enabled false \
  --out "$OUT" "$WORK/aligned.apk"
"$BT/apksigner" verify "$OUT"
"$BT/zipalign" -c -P 16 4 "$OUT"
echo "Repacked $OUT in $((SECONDS - start)) s"
