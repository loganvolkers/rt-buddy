NODE_MODULES="$(cd "$BATS_TEST_DIRNAME/../../../.." && pwd)/node_modules"
load "$NODE_MODULES/bats-support/load.bash"
load "$NODE_MODULES/bats-assert/load.bash"

# Run a command with no network at all (new, empty network namespace).
offline() {
  unshare --map-root-user --net -- "$@"
}

mine() {
  curl -sf -X POST "http://127.0.0.1:$FAKE_CAL_PORT/__mine" >/dev/null
}

assert_file_exists() {
  [ -f "$1" ] || fail "expected file to exist: $1"
}

has() {
  command -v "$1" >/dev/null 2>&1
}
