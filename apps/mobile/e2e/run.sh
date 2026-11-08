#!/usr/bin/env bash
# Runs inside the emulator job: install the APK, run Maestro, collect logs.
# usage: run.sh <apk> <output dir>
set -uo pipefail
APK=${1:?apk}; OUT=${2:?out dir}
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
mkdir -p "$OUT"
adb wait-for-device
# Keep system "isn't responding" dialogs from covering the app on a busy CI machine.
adb shell settings put global hide_error_dialogs 1 || true
adb shell settings put secure show_first_crash_dialog_dev_option 0 || true
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true
adb shell wm size
adb install -r "$APK" || exit 1
adb logcat -c
adb logcat -v time > "$OUT/logcat.txt" 2>&1 &
LOGCAT=$!
bash "$ROOT/apps/mobile/e2e/make-cli-backup.sh" "$OUT/rtb-e2e-backup.zip" || exit 1
adb push "$OUT/rtb-e2e-backup.zip" /sdcard/Download/rtb-e2e-backup.zip

# Give the freshly booted system a moment to settle before driving the UI.
sleep 20
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true

export MAESTRO_CLI_NO_ANALYTICS=1 MAESTRO_DRIVER_STARTUP_TIMEOUT=180000
maestro --version
maestro test "$ROOT/apps/mobile/.maestro" ${MAESTRO_EXCLUDE_TAGS:+--exclude-tags "$MAESTRO_EXCLUDE_TAGS"} \
  --format junit --output "$OUT/maestro-junit.xml" --debug-output "$OUT/maestro-debug"
STATUS=$?

if [ $STATUS -ne 0 ]; then
  echo "::group::Screen at failure (text, id, description)"
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb pull /sdcard/ui.xml "$OUT/ui.xml" >/dev/null 2>&1
  python3 "$ROOT/apps/mobile/e2e/ui-summary.py" "$OUT/ui.xml" || true
  echo "::endgroup::"
fi
kill $LOGCAT 2>/dev/null
echo "::group::Self-test results from the device"
grep -E 'RTB_SELFTEST_(RESULT|CRASH|CHECK)' "$OUT/logcat.txt" | sed 's/.*RTB_SELFTEST/RTB_SELFTEST/' || echo "(none)"
echo "::endgroup::"
echo "::group::JavaScript errors"
grep -E 'ReactNativeJS|FATAL EXCEPTION|AndroidRuntime' "$OUT/logcat.txt" | grep -iE 'error|exception|fatal' | head -50 || true
echo "::endgroup::"
exit $STATUS
