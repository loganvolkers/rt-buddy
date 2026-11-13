#!/usr/bin/env bash
# Print the emulator flows to run as a JSON array, for the Android workflow's matrix.
# usage: list-flows.sh [--exclude-tags "tag1,tag2"] [flow names...]
# With names, only those flows run (tags are ignored). Unknown names are an error.
set -euo pipefail
DIR=$(cd "$(dirname "$0")/../.maestro" && pwd)
EXCLUDE=''
if [ "${1:-}" = '--exclude-tags' ]; then EXCLUDE=${2:-}; shift 2; fi

# Tags are the "- tag" lines under "tags:" in the header before the first "---".
tags_of() { awk '/^---/ { exit } /^tags:/ { t = 1; next } t && /^ *- / { sub(/^ *- */, ""); print; next } t && !/^ *- / { t = 0 }' "$1"; }

names=()
if [ $# -gt 0 ]; then
  for n in "$@"; do
    n=${n%.yaml}
    [ -f "$DIR/$n.yaml" ] && [ "$n" != config ] || { echo "No flow named '$n' in apps/mobile/.maestro" >&2; exit 1; }
    names+=("$n")
  done
else
  for f in "$DIR"/*.yaml; do
    n=$(basename "$f" .yaml)
    [ "$n" = config ] && continue
    skip=''
    for t in $(tags_of "$f"); do
      case ",$EXCLUDE," in *",$t,"*) skip=1 ;; esac
    done
    [ -z "$skip" ] && names+=("$n")
  done
fi

printf '['; sep=''
for n in "${names[@]}"; do printf '%s"%s"' "$sep" "$n"; sep=','; done
printf ']\n'
