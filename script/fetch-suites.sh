#!/usr/bin/env bash
# Fetches the public test inputs used by script/compare.mjs from facebook/hhvm
# at a pinned commit (a blobless, sparse clone).
#
#   bash script/fetch-suites.sh              # hphp/hack/test (MIT)
#   bash script/fetch-suites.sh --hphp-test  # also hphp/test (PHP/Zend licenses;
#                                            # local runs only, never vendored)
set -euo pipefail

DEST="${SUITES_DIR:-$(cd "$(dirname "$0")/.." && pwd)/.cache/suites}"
# Keep this commit in sync with README.md and script/suites.mjs.
COMMIT=507abc1229fcdbb5ff88936a1cee6d37e9ef4d93
PATHS=('/hphp/hack/test/' '/hphp/hack/LICENSE' '/hphp/hack/src/parser/syntax_error.rs' '/hphp/hack/src/parser/core/')
if [ "${1:-}" = "--hphp-test" ]; then
  PATHS+=('/hphp/test/' '/LICENSE.PHP' '/LICENSE.ZEND')
fi

dir="$DEST/hhvm"
mkdir -p "$DEST"
if [ ! -d "$dir/.git" ]; then
  git init -q "$dir"
  git -C "$dir" remote add origin https://github.com/facebook/hhvm.git
  git -C "$dir" config core.sparseCheckout true
fi
git -C "$dir" sparse-checkout set --no-cone "${PATHS[@]}"
if [ "$(git -C "$dir" rev-parse HEAD 2>/dev/null)" != "$COMMIT" ]; then
  git -C "$dir" fetch -q --depth=1 --filter=blob:none origin "$COMMIT"
  git -C "$dir" checkout -q FETCH_HEAD
fi
echo "hhvm: $COMMIT (${PATHS[*]})"
