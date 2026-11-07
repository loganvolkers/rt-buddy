# Runs once: build, pack and install the CLI like a user would, and start the
# local fake OpenTimestamps calendars.
setup_suite() {
  CLI_DIR="$(cd "$BATS_TEST_DIRNAME/../.." && pwd)"
  export CLI_DIR
  (cd "$CLI_DIR" && node build.mjs)
  local tarball
  tarball=$(cd "$CLI_DIR" && pnpm pack --pack-destination "$BATS_SUITE_TMPDIR" | tail -1)
  npm install --global --prefix "$BATS_SUITE_TMPDIR/prefix" "$tarball" --no-audit --no-fund --loglevel=error
  export PATH="$BATS_SUITE_TMPDIR/prefix/bin:$PATH"

  export FAKE_CAL_PORT=$((20000 + RANDOM % 20000))
  node "$CLI_DIR/dist/fake-calendar.cjs" --port "$FAKE_CAL_PORT" >/dev/null 2>&1 &
  echo $! > "$BATS_SUITE_TMPDIR/fake-cal.pid"
  for _ in $(seq 50); do curl -sf "http://127.0.0.1:$FAKE_CAL_PORT/__requests" >/dev/null && break; sleep 0.1; done
  export RTB_CALENDARS="http://127.0.0.1:$FAKE_CAL_PORT/a,http://127.0.0.1:$FAKE_CAL_PORT/b"
  export RTB_PASSPHRASE='bats case passphrase'
}

teardown_suite() {
  kill "$(cat "$BATS_SUITE_TMPDIR/fake-cal.pid")" 2>/dev/null || true
}
