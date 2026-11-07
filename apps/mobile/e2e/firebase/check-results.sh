#!/usr/bin/env bash
# Download Test Lab logcat for each device and check the self-test result.
# usage: check-results.sh gs://bucket/dir
set -uo pipefail
DIR=${1:?gs:// results dir}
mkdir -p ftl-results
gsutil -m cp -r "$DIR/*" ftl-results/ >/dev/null 2>&1 || true
status=0
found=0
while IFS= read -r log; do
  found=1
  device=$(basename "$(dirname "$log")")
  echo "::group::$device"
  result=$(grep -h 'RTB_SELFTEST_RESULT' "$log" | tail -1 | sed 's/.*RTB_SELFTEST_RESULT //')
  if [ -z "$result" ]; then
    echo "::error::$device: no self-test result in logcat (the Robo script may not have reached Diagnostics)"
    grep -h -E 'RTB_SELFTEST_CRASH|FATAL EXCEPTION' "$log" | head -20
    status=1
  else
    echo "$result" | python3 -c 'import json,sys; r=json.load(sys.stdin); print("ok:", r["ok"], "| engine:", r["engine"], "| speed MB/s:", r["speed"]); [print(("PASS " if c["ok"] else "FAIL "), c["name"], c["ms"], "ms", c.get("detail","")) for c in r["checks"]]; sys.exit(0 if r["ok"] else 1)' || status=1
  fi
  echo "::endgroup::"
done < <(find ftl-results -name 'logcat' -type f)
[ $found -eq 1 ] || { echo "::error::No logcat files found under $DIR"; status=1; }
exit $status
