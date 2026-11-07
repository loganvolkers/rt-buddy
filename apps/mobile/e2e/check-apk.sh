#!/usr/bin/env bash
# Privacy guards on the built APK:
#  1. it requests exactly the permissions in expected-permissions.txt;
#  2. it contains no known tracker SDKs (Exodus Privacy signatures).
set -euo pipefail
APK=${1:?apk}
HERE=$(cd "$(dirname "$0")" && pwd)
BT=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
"$BT/aapt2" dump permissions "$APK" | sed -n "s/^uses-permission: name='\([^']*\)'.*/\1/p" | sort -u > /tmp/actual-permissions.txt
echo "Permissions requested by the APK:"; cat /tmp/actual-permissions.txt
if ! diff -u "$HERE/expected-permissions.txt" /tmp/actual-permissions.txt; then
  echo "::error::APK permissions differ from apps/mobile/e2e/expected-permissions.txt. Review the change; update the file only if it is intended."
  exit 1
fi
python3 "$HERE/scan-trackers.py" "$APK" "$BT/dexdump"
