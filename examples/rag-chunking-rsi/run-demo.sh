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
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rsi-demo-rag.XXXXXX")"
  trap 'rm -rf "$WORK_DIR"' EXIT
else
  WORK_DIR="$EXAMPLE_DIR/demo-output"
  rm -rf "$WORK_DIR"
  mkdir -p "$WORK_DIR"
fi

cp -r "$EXAMPLE_DIR/corpus" "$WORK_DIR/"
cp "$EXAMPLE_DIR/qa_gold.json" "$WORK_DIR/"
cp "$EXAMPLE_DIR/retriever.mjs" "$WORK_DIR/"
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

echo "==> 1. Initialize rag-chunking RSI workspace ($WORK_DIR)"
"${RSI_CMD[@]}" init --dir "$WORK_DIR" --template evals --name "auroradb-rag-chunking" --json

echo "==> 2. Run naive fixed-size baseline (chunkChars=90, overlap=0, no heading split, topK=2)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H000 \
  --title "Naive fixed-size 90-char chunker baseline" \
  --baseline \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 3. Test REVERT hypothesis H001 (cheat with huge chunkChars=1200, topK=5 -> vetoed!)"
if "${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H001 \
  --title "Oversized chunks attempting to game recall" \
  --rationale "Verify context_budget_ok hard guardrail vetoes context bloat" \
  --target-metric fact_recall_at_k \
  --patch '{"chunkChars": 1200, "topK": 5, "splitOnHeadings": false}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json; then
  echo "Expected H001 oversized context candidate to be vetoed by context_budget_ok." >&2
  exit 1
fi

echo "==> 4. Capture DEF-001 (mid-fact chunk splits & context bloat)"
"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Fixed 90-char chunks split config facts mid-sentence while oversized chunks blow context budget" \
  --category retrieval_quality \
  --severity critical \
  --root-cause "Ignoring markdown headings cuts key=value facts across boundaries; inflating chunkChars/topK exceeds 1600-char budget" \
  --units "qa_01,qa_04,qa_07,qa_10" \
  --positive "split on markdown headings with bounded overlap and stay under 1600 avg context chars" \
  --negative "no oversized chunk dumping above 1600 chars" \
  --require "split on markdown headings,1600" \
  --forbid "chunkChars: 1200;topK: 20" \
  --triggers "chunk,rag,bm25,retrieval" \
  --scopes "retrieval,evals" \
  --gate "context_budget_ok && zero_empty_chunks in evaluate.mjs" \
  --json

"${RSI_CMD[@]}" defect advance DEF-001 swept --dir "$WORK_DIR" \
  --sweep-scope "15 gold QA queries across 10 AuroraDB docs" \
  --evidence "out/retrieval_results.json" \
  --note "Measured recall, MRR, and context length on real BM25 index" \
  --json

"${RSI_CMD[@]}" defect advance DEF-001 guarded --dir "$WORK_DIR" \
  --note "Compiled retrieval budget guardrails" \
  --json

"${RSI_CMD[@]}" guard check --dir "$WORK_DIR" --scope retrieval \
  --prompt "Use chunking that can split on markdown headings with bounded overlap and keep avg context under 1600 chars." \
  --json

echo "==> 5. Test KEEP hypothesis H002 (heading-aware overlapping chunker + tuned BM25)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H002 \
  --title "Heading-aware 340-char chunks, 60-char overlap, topK=3, titleBoost=2.0" \
  --rationale "Keep facts intact within heading sections and stay well below the 1600-char budget" \
  --target-metric fact_recall_at_k \
  --patch '{"splitOnHeadings": true, "chunkChars": 340, "overlapChars": 60, "topK": 3, "titleBoost": 2.0}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 6. Independent review on real out/retrieval_results.json"
"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "auroradb_rag_chunking_v1" \
  --artifact "out/retrieval_results.json" \
  --generator "chunk-tuner-a" \
  --reviewer "retrieval-auditor-b" \
  --verdict PASS \
  --blind-winner B \
  --evidence "out/retrieval_results.json" \
  --json

echo "==> 7. Advance DEF-001 through gated -> verified"
"${RSI_CMD[@]}" defect advance DEF-001 gated --dir "$WORK_DIR" \
  --gate-name "context_budget_ok && zero_empty_chunks" \
  --non-circular true \
  --evidence "evaluate.mjs" \
  --note "Hard budget and non-empty chunk gates enforced" \
  --json

"${RSI_CMD[@]}" defect advance DEF-001 verified --dir "$WORK_DIR" \
  --verification-evidence "retrieval-auditor-b PASS on out/retrieval_results.json" \
  --evidence "out/retrieval_results.json" \
  --note "Verified recall and MRR jump within context budget" \
  --json

echo "==> 8. Distill lessons & run doctor"
"${RSI_CMD[@]}" distill --dir "$WORK_DIR" --json
"${RSI_CMD[@]}" doctor --dir "$WORK_DIR" --json

echo ""
echo "Demo artifacts:"
echo "  - $WORK_DIR/.rsi/LESSONS.md"
echo "  - $WORK_DIR/.rsi/RSI_LOG.md"
echo "  - $WORK_DIR/out/retrieval_results.json"
