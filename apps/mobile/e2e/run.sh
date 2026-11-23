#!/usr/bin/env bash
# Runs inside the emulator job: install the APK, run Speedrun, collect logs.
# usage: run.sh <apk> <output dir> [flow name...]
# With flow names, runs only those flows (e.g. capture-and-export); otherwise all of them.
# On failure, writes a report (failing step, last steps, screen, JS errors) to the
# GitHub job summary when $GITHUB_STEP_SUMMARY is set, and always to the log.
set -uo pipefail
APK=${1:?apk}; OUT=${2:?out dir}; shift 2
FLOWS=("$@")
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

# Quiet preinstalled apps that fight the emulator for CPU on a fresh boot.
# Speedrun also answers "isn't responding" dialogs if any still appear.
if command -v speedrun >/dev/null 2>&1; then
  speedrun fast-boot || true
fi

# Give the freshly booted system a moment to settle before driving the UI.
sleep 20
adb shell am broadcast -a android.intent.action.CLOSE_SYSTEM_DIALOGS >/dev/null 2>&1 || true

# Same Maestro YAML flows; Speedrun is a drop-in runner (exclude-tags included).
EXCLUDE_TAGS="${E2E_EXCLUDE_TAGS:-${MAESTRO_EXCLUDE_TAGS:-}}"
# Flows with a script in e2e/before/ start the way a real share does: the script
# sends RT Buddy an Android intent (as another app would), and the flow has no
# launchApp. They run one at a time, each right after its script.
BEFORE_DIR="$ROOT/apps/mobile/e2e/before"
TARGETS=(); SPECIAL=()
for f in "${FLOWS[@]}"; do
  n=${f%.yaml}
  if [ -f "$BEFORE_DIR/$n.sh" ]; then SPECIAL+=("$n"); else TARGETS+=("$ROOT/apps/mobile/.maestro/$n.yaml"); fi
done
if [ ${#FLOWS[@]} -eq 0 ]; then
  TARGETS=("$ROOT/apps/mobile/.maestro")
  EXCLUDE_TAGS="${EXCLUDE_TAGS:+$EXCLUDE_TAGS,}share-intent"
  for s in "$BEFORE_DIR"/*.sh; do [ -f "$s" ] && SPECIAL+=("$(basename "$s" .sh)"); done
fi
speedrun --version
STATUS=0
if [ ${#TARGETS[@]} -gt 0 ]; then
  speedrun test "${TARGETS[@]}" ${EXCLUDE_TAGS:+--exclude-tags "$EXCLUDE_TAGS"} \
    --format junit --output "$OUT/speedrun-junit.xml" --debug-output "$OUT/speedrun-debug" --flatten-debug-output || STATUS=1
fi
for n in "${SPECIAL[@]}"; do
  echo "::group::Before $n"
  bash "$BEFORE_DIR/$n.sh" || STATUS=1
  echo "::endgroup::"
  # The failure report reads speedrun-junit.xml: use it when this flow runs alone (CI runs one flow per job).
  JUNIT="$OUT/speedrun-junit.xml"
  [ ${#TARGETS[@]} -gt 0 ] || [ ${#SPECIAL[@]} -gt 1 ] && JUNIT="$OUT/speedrun-junit-$n.xml"
  speedrun test "$ROOT/apps/mobile/.maestro/$n.yaml" \
    --format junit --output "$JUNIT" --debug-output "$OUT/speedrun-debug" --flatten-debug-output || STATUS=1
done

if [ $STATUS -ne 0 ]; then
  adb exec-out screencap -p > "$OUT/screen-at-failure.png" 2>/dev/null || true
  adb shell uiautomator dump /sdcard/ui.xml >/dev/null 2>&1 && adb pull /sdcard/ui.xml "$OUT/ui.xml" >/dev/null 2>&1
fi
kill $LOGCAT 2>/dev/null
if [ $STATUS -ne 0 ]; then
  NAME=${FLOWS[*]:-all flows}
  REPORT=$(python3 "$ROOT/apps/mobile/e2e/failure-report.py" "$OUT" "$NAME" 2>&1)
  echo "::group::Failure report"
  echo "$REPORT"
  echo "::endgroup::"
  [ -n "${GITHUB_STEP_SUMMARY:-}" ] && echo "$REPORT" >> "$GITHUB_STEP_SUMMARY"
fi
echo "::group::Self-test results from the device"
grep -E 'RTB_SELFTEST_(RESULT|CRASH|CHECK)' "$OUT/logcat.txt" | sed 's/.*RTB_SELFTEST/RTB_SELFTEST/' || echo "(none)"
echo "::endgroup::"
echo "::group::JavaScript errors"
grep -E 'ReactNativeJS|FATAL EXCEPTION|AndroidRuntime' "$OUT/logcat.txt" | grep -iE 'error|exception|fatal' | head -50 || true
echo "::endgroup::"
exit $STATUS
