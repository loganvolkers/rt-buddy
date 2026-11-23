#!/usr/bin/env bash
# Start RT Buddy the way Messages or Gmail do when you share a message to it:
# an Android SEND intent with text/plain, from a fresh install state.
# Used by .maestro/share-text-into.yaml (run.sh runs this first).
set -euo pipefail
adb shell pm clear ca.rtbuddy >/dev/null
adb shell am start -W -a android.intent.action.SEND -t text/plain \
  --es android.intent.extra.TEXT "'No, I am not fixing the heater this month.'" \
  -n ca.rtbuddy/.MainActivity
