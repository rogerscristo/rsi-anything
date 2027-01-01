#!/usr/bin/env bash
set -euo pipefail

EXAMPLE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$EXAMPLE_DIR/../.." && pwd)"

USE_TEMP=0
if [[ "${RSI_DEMO_TEMP:-0}" == "1" ]]; then
  USE_TEMP=1
fi
for arg in "$@"; do
  if [[ "$arg" == "--temp" ]]; then
    USE_TEMP=1
  fi
done

if [[ "$USE_TEMP" -eq 1 ]]; then
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rsi-demo-perf.XXXXXX")"
  trap 'rm -rf "$WORK_DIR"' EXIT
else
  WORK_DIR="$EXAMPLE_DIR/demo-output"
  rm -rf "$WORK_DIR"
  mkdir -p "$WORK_DIR"
fi

cp "$EXAMPLE_DIR/corpus.mjs" "$WORK_DIR/"
cp "$EXAMPLE_DIR/search_engine.mjs" "$WORK_DIR/"
cp "$EXAMPLE_DIR/evaluate.mjs" "$WORK_DIR/"

RSI_CMD=()
if [[ -n "${RSI_BIN:-}" ]]; then
  RSI_CMD=("$RSI_BIN")
elif [[ -f "$REPO_ROOT/dist/cli.js" ]]; then
  RSI_CMD=("node" "$REPO_ROOT/dist/cli.js")
elif command -v rsi >/dev/null 2>&1; then
  RSI_CMD=("rsi")
else
  RSI_CMD=("npx" "-y" "rsi-anything")
fi

echo "==> 1. Initialize perf-algorithm RSI workspace ($WORK_DIR)"
"${RSI_CMD[@]}" init --dir "$WORK_DIR" --template general --name "log-search-perf-rsi" --json

echo "==> 2. Run baseline (linear_scan on 15,000 records x 60 queries)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H000 \
  --title "Baseline linear_scan" \
  --baseline \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 3. Test H001 (lossy_prefix_only -> MUST be VETOED & REVERTED by exact_match_100pct)"
if "${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H001 \
  --title "Fast but lossy 3-char prefix index" \
  --rationale "Verify exact_match_100pct guardrail vetoes inaccurate speedups" \
  --target-metric qps \
  --patch '{"strategy": "lossy_prefix_only"}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json; then
  echo "Expected H001 lossy_prefix_only to be vetoed by exact_match_100pct." >&2
  exit 1
fi

echo "==> 4. Capture DEF-001 (lossy prefix truncation)"
"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Lossy 3-char prefix index returns wrong results on prefix-colliding tokens" \
  --category correctness \
  --severity critical \
  --root-cause "Keying only on first 3 characters of first query token conflates auth/author/audit and drops remaining AND terms" \
  --units "q_01,q_02,q_03,q_04" \
  --positive "use exact full-token matching and intersect all query tokens" \
  --negative "never truncate tokens to 3-char prefixes for exact search" \
  --require "exact full-token,intersect" \
  --forbid "lossy_prefix_only;truncate to 3" \
  --triggers "search,index,prefix,perf" \
  --scopes "perf,search" \
  --gate "exact_match_100pct in evaluate.mjs" \
  --json

"${RSI_CMD[@]}" defect advance DEF-001 swept --dir "$WORK_DIR" \
  --sweep-scope "60 deterministic queries over 15,000 records" \
  --evidence "out/benchmark_report.json" \
  --note "Measured exact-match mismatches across shared-prefix clusters" \
  --json

"${RSI_CMD[@]}" defect advance DEF-001 guarded --dir "$WORK_DIR" \
  --note "Compiled exact-match guardrails for search scope" \
  --json

"${RSI_CMD[@]}" guard check --dir "$WORK_DIR" --scope search \
  --prompt "Build an exact full-token inverted index and intersect posting lists for all query tokens." \
  --json

echo "==> 5. Test H002 (normalized_linear -> KEEP, faster and 100% exact)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H002 \
  --title "Pre-normalized token sets (normalized_linear)" \
  --rationale "Eliminate repeated lowercasing/splitting while keeping 100% exact match" \
  --target-metric speedup_vs_linear \
  --patch '{"strategy": "normalized_linear"}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 6. Test H003 (inverted_token_index -> KEEP, huge live CPU speedup & 100% exact)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H003 \
  --title "Inverted token Map<string, Int32Array> + posting-list intersection" \
  --rationale "Order-of-magnitude live speedup with zero query mismatches" \
  --target-metric speedup_vs_linear \
  --patch '{"strategy": "inverted_token_index"}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 7. Independent review on real out/benchmark_report.json"
"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "log_search_inverted_index" \
  --artifact "out/benchmark_report.json" \
  --generator "perf-optimizer-a" \
  --reviewer "perf-auditor-b" \
  --verdict PASS \
  --blind-winner B \
  --evidence "out/benchmark_report.json" \
  --json

echo "==> 8. Advance DEF-001 through gated -> verified"
"${RSI_CMD[@]}" defect advance DEF-001 gated --dir "$WORK_DIR" \
  --gate-name "exact_match_100pct" \
  --non-circular true \
  --evidence "evaluate.mjs" \
  --note "Ground-truth brute-force comparison gate enforced" \
  --json

"${RSI_CMD[@]}" defect advance DEF-001 verified --dir "$WORK_DIR" \
  --verification-evidence "perf-auditor-b PASS on out/benchmark_report.json (0 mismatches)" \
  --evidence "out/benchmark_report.json" \
  --note "Verified 100% exact match with measured inverted-index speedup" \
  --json

echo "==> 9. Distill lessons & run doctor"
"${RSI_CMD[@]}" distill --dir "$WORK_DIR" --json
"${RSI_CMD[@]}" doctor --dir "$WORK_DIR" --json

echo ""
echo "Demo artifacts:"
echo "  - $WORK_DIR/.rsi/LESSONS.md"
echo "  - $WORK_DIR/.rsi/RSI_LOG.md"
echo "  - $WORK_DIR/out/benchmark_report.json"
