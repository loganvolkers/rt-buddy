#!/usr/bin/env bash
# Builds the release APK that the emulator flows and Firebase Test Lab install.
#
# usage: build-apk.sh <out dir>
#   ABIS                ABIs to build, comma-separated. Default x86_64 (the emulator's).
#   APK_MODE            fast (default) or release:
#                         fast:    for pull requests and by-hand flow runs. No R8 (it takes
#                                  over 5 minutes), no lint check, no PNG crunching, and
#                                  without the Expo dev client, which a release build
#                                  never uses but still compiles.
#                         release: built the way the shipped app is (R8 on), for main and
#                                  the nightly run, so R8 problems are still caught there.
#   NATIVE_FINGERPRINT  from native-fingerprint.mjs; computed if not set.
#
# Writes to <out dir>:
#   rt-buddy.apk        the APK
#   assets.sha256       the bundle's images, and
#   debug.keystore      the key the APK was signed with: repack-apk.sh needs both to
#                       swap a new JS bundle into this APK later.
#
# Uses ccache for the C++ code when it is installed (CI installs it).
set -euo pipefail
OUT=${1:?out dir}
mkdir -p "$OUT"
OUT=$(cd "$OUT" && pwd)
HERE=$(cd "$(dirname "$0")" && pwd)
MOBILE=$(cd "$HERE/.." && pwd)
ABIS=${ABIS:-x86_64}
MODE=${APK_MODE:-fast}
export EXPO_NO_TELEMETRY=1
cd "$MOBILE"

FINGERPRINT=${NATIVE_FINGERPRINT:-$(node "$HERE/native-fingerprint.mjs")}

gradle_args=(assembleRelease "-PreactNativeArchitectures=$ABIS"
  # Not read by the build. Changing them makes Gradle's configuration cache start over,
  # so a cached configuration is never reused across native or mode changes.
  "-Prtb.nativeFingerprint=$FINGERPRINT" "-Prtb.apkMode=$MODE")
[ -n "${CI:-}" ] && gradle_args+=(--no-daemon)

case "$MODE" in
  fast)
    gradle_args+=(
      -Pandroid.enableMinifyInReleaseBuilds=false
      -Pandroid.enableShrinkResourcesInReleaseBuilds=false
      -Pandroid.enablePngCrunchInReleaseBuilds=false
      -x lintVitalRelease)
    # Leave the dev client out of autolinking. Gradle reads this from package.json, so
    # it stays changed until the build ends. expo-manifests, expo-json-utils and
    # expo-updates-interface are only there for the dev client.
    cp package.json "$OUT/.package.json.orig"
    trap 'mv "$OUT/.package.json.orig" "$MOBILE/package.json"' EXIT
    node -e '
      const fs = require("fs");
      const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"));
      pkg.expo = pkg.expo || {};
      pkg.expo.autolinking = pkg.expo.autolinking || {};
      pkg.expo.autolinking.exclude = ["expo-dev-client", "expo-dev-launcher", "expo-dev-menu",
        "expo-dev-menu-interface", "expo-manifests", "expo-json-utils", "expo-updates-interface"];
      fs.writeFileSync("package.json", JSON.stringify(pkg, null, 2) + "\n");'
    ;;
  release) ;;
  *) echo "APK_MODE must be fast or release, not '$MODE'" >&2; exit 2 ;;
esac

if command -v ccache >/dev/null; then
  # React Native's app CMake already uses ccache when it is on PATH; this covers
  # the libraries' CMake projects too (CMake reads these variables since 3.17).
  export CMAKE_C_COMPILER_LAUNCHER=ccache CMAKE_CXX_COMPILER_LAUNCHER=ccache
  # Checkouts and node_modules are fresh on every CI run, so compare content, not mtimes.
  export CCACHE_BASEDIR=${CCACHE_BASEDIR:-$(cd "$MOBILE/../.." && pwd)}
  export CCACHE_COMPILERCHECK=${CCACHE_COMPILERCHECK:-'%compiler% -v'}
  export CCACHE_SLOPPINESS=${CCACHE_SLOPPINESS:-include_file_mtime,include_file_ctime,time_macros}
  ccache --zero-stats >/dev/null
fi

start=$SECONDS
npx expo prebuild --platform android --no-install
(cd android && ./gradlew "${gradle_args[@]}")
echo "Gradle build ($MODE, $ABIS) took $((SECONDS - start)) s"
command -v ccache >/dev/null && ccache --show-stats

cp android/app/build/outputs/apk/release/app-release.apk "$OUT/rt-buddy.apk"
cp android/app/debug.keystore "$OUT/debug.keystore"
python3 "$HERE/repack-apk.py" manifest android/app/build/generated/res/react/release > "$OUT/assets.sha256"
echo "$FINGERPRINT" > "$OUT/native-fingerprint.txt"
ls -l "$OUT"
