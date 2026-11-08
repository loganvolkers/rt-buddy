#!/usr/bin/env bash
# Nightly check against the real OpenTimestamps calendars and Bitcoin.
# The case folder is kept between nights (CI cache), so each night upgrades
# the proofs stamped the night before, checks them against a public block
# explorer, and stamps a new item. Only fingerprints of a test file are sent.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/.." && pwd)
RTB="node $ROOT/apps/cli/dist/rtb.cjs"
CASE=${NIGHTLY_CASE:-$HOME/rtb-nightly-case}
export RTB_PASSPHRASE='rt-buddy nightly public test case'
unset RTB_CALENDARS

if [ ! -f "$CASE/case.json" ]; then
  $RTB case new "Nightly live timestamp check" --dir "$CASE"
fi

echo "::group::Upgrade earlier proofs"
$RTB -C "$CASE" upgrade || true
echo "::endgroup::"

node "$ROOT/scripts/check-bitcoin-claims.mjs" "$CASE/case.json"

TODAY=$(date -u +%Y-%m-%dT%H-%M)
mkdir -p "$CASE-inbox"
printf 'RT Buddy nightly check %s\n' "$TODAY" > "$CASE-inbox/nightly-$TODAY.txt"
$RTB -C "$CASE" add "$CASE-inbox/nightly-$TODAY.txt" --description "Nightly test file" --significance "Proves live stamping works"
echo "::group::Stamp with the real calendars"
$RTB -C "$CASE" stamp | tee /tmp/stamp.txt
echo "::endgroup::"
grep -q "Stamped 1" /tmp/stamp.txt || { echo "::error::Stamping with the real calendars failed"; exit 1; }
$RTB -C "$CASE" verify
