#!/usr/bin/env bash
# Build a case with the real rtb CLI (stamped and confirmed against the local
# fake calendars), back it up, and write the zip to $1. The restore-cli-backup
# Speedrun flow then restores it on the phone.
set -euo pipefail
OUT=${1:?usage: make-cli-backup.sh <output.zip>}
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
RTB="node $ROOT/apps/cli/dist/rtb.cjs"
WORK=$(mktemp -d)
PORT=${FAKE_CAL_PORT:-7791}
node "$ROOT/apps/cli/dist/fake-calendar.cjs" --port "$PORT" & CAL=$!
trap 'kill $CAL 2>/dev/null; rm -rf "$WORK"' EXIT
for _ in $(seq 50); do curl -s "http://127.0.0.1:$PORT/__requests" >/dev/null && break; sleep 0.1; done
export RTB_PASSPHRASE='e2e case passphrase' RTB_BACKUP_PASSPHRASE='e2e backup passphrase'
export RTB_CALENDARS="http://127.0.0.1:$PORT/a,http://127.0.0.1:$PORT/b"
$RTB case new "Made with the CLI" --dir "$WORK/case" --file-number 910005555 >/dev/null
printf 'Lease signed 2023-01-01. Heat is included.\n' > "$WORK/lease.txt"
$RTB -C "$WORK/case" add "$WORK/lease.txt" --title "Lease agreement" --description "Clause 4: heat is included in rent." --significance "Landlord must provide heat." >/dev/null
$RTB -C "$WORK/case" stamp >/dev/null
curl -s -X POST "http://127.0.0.1:$PORT/__mine" >/dev/null
$RTB -C "$WORK/case" upgrade
$RTB -C "$WORK/case" case backup "$OUT"
