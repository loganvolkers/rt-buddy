#!/usr/bin/env bash
# Regenerate screenshot baselines inside the same container CI uses.
set -euo pipefail
ROOT=$(cd "$(dirname "$0")/../../.." && pwd)
docker run --rm -v "$ROOT:/work" -w /work/apps/mobile -e CI=1 mcr.microsoft.com/playwright:v1.63.0-noble \
  npx playwright test -c storybook-tests/playwright.config.ts --update-snapshots "$@"
