#!/usr/bin/env bash
set -euo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [[ "${1:-}" == "--temp" ]]; then
  export RSI_DEMO_TEMP=1
fi

if [[ ! -f "$REPO_ROOT/dist/cli.js" ]]; then
  echo "Building rsi-anything CLI first..."
  (cd "$REPO_ROOT" && npm run build)
fi

PASS=0
FAIL=0
FAILED_NAMES=()

for demo in "$REPO_ROOT"/examples/*/run-demo.sh; do
  name="$(basename "$(dirname "$demo")")"
  echo "================================================================"
  echo "Running example: $name"
  echo "================================================================"
  if bash "$demo"; then
    echo "PASS: $name"
    PASS=$((PASS + 1))
  else
    echo "FAIL: $name"
    FAIL=$((FAIL + 1))
    FAILED_NAMES+=("$name")
  fi
done

echo "================================================================"
echo "Examples summary: $PASS passed, $FAIL failed"
echo "================================================================"

if [[ "$FAIL" -gt 0 ]]; then
  printf 'Failed examples: %s\n' "${FAILED_NAMES[*]}"
  exit 1
fi
