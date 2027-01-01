#!/usr/bin/env bash
set -euo pipefail

EXAMPLE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
USE_TEMP=0
if [[ "${RSI_DEMO_TEMP:-0}" == "1" ]]; then
  USE_TEMP=1
fi
for arg in "$@"; do
  if [[ "$arg" == "--temp" ]]; then
    USE_TEMP=1
  fi
done

if [[ "$USE_TEMP" == "1" ]]; then
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rsi-demo-copy.XXXXXX")"
  trap 'rm -rf "$WORK_DIR"' EXIT
else
  WORK_DIR="$EXAMPLE_DIR/demo-output"
  rm -rf "$WORK_DIR"
  mkdir -p "$WORK_DIR"
fi

cp -r "$EXAMPLE_DIR/drafts" "$WORK_DIR/drafts"
cp "$EXAMPLE_DIR/evaluate.mjs" "$WORK_DIR/"

REPO_ROOT="$(cd "$EXAMPLE_DIR/../.." && pwd)"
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

echo "==> 1. Initialize copywriting & SEO compliance RSI workspace"
"${RSI_CMD[@]}" init --dir "$WORK_DIR" --template general --name "focuspulse-store-copy" --json

echo "==> 2. Capture DEF-001 (banned superlative claims) and DEF-002 (store char truncation)"
"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Banned unverified superlative and false-free claims in store listing" \
  --category compliance \
  --severity critical \
  --root-cause "Marketing draft asserted '#1 productivity app' and '100% free forever' despite paid Pro tier" \
  --units "drafts/draft_v1_hype.md" \
  --positive "concrete measurable benefit;transparent pricing disclosure" \
  --negative "no unverified #1 claims;no misleading 100% free claims;no guaranteed results" \
  --require "pro tier" \
  --forbid "#1 productivity app;100% free forever;guaranteed results;best in the world" \
  --triggers "focuspulse,timer,app,productivity" \
  --scopes "copy,compliance" \
  --gate "zero_banned_claims in evaluate.mjs" \
  --json

"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Store title and short description exceed truncation limits" \
  --category store_limits \
  --severity high \
  --root-cause "Title exceeded 30 chars (56) and short description exceeded 80 chars (133)" \
  --units "drafts/draft_v1_hype.md" \
  --positive "title at most 30 chars;short description at most 80 chars" \
  --negative "no truncated superlative titles" \
  --require "focus timer,offline" \
  --forbid "Ultimate Timer Pro;cognitive-optimization" \
  --triggers "focuspulse,timer,short description" \
  --scopes "copy,compliance" \
  --gate "store_char_limits_ok in evaluate.mjs" \
  --json

echo "==> 3. Compile guards and sweep/guard DEF-001 & DEF-002"
"${RSI_CMD[@]}" guard compile --dir "$WORK_DIR" --scope copy --json
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage swept \
  --units "drafts/draft_v1_hype.md" \
  --note "Swept draft copy — unverified superlatives found only in draft_v1_hype.md" --json
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage guarded \
  --note "Compliance guard compiled for copy scope" --json
"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage swept \
  --units "drafts/draft_v1_hype.md" \
  --note "Measured title/short description lengths across drafts" --json
"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage guarded \
  --note "Store truncation guard compiled" --json

echo "==> 4. Run guard check on draft_v1_hype.md (expected FAIL)"
if "${RSI_CMD[@]}" guard check --dir "$WORK_DIR" --scope copy --file "$WORK_DIR/drafts/draft_v1_hype.md" --json; then
  echo "Expected draft_v1_hype.md to fail guard check." >&2
  exit 1
fi

echo "==> 5. Run guard check on draft_v2_clean.md (expected PASS)"
"${RSI_CMD[@]}" guard check --dir "$WORK_DIR" --scope copy --file "$WORK_DIR/drafts/draft_v2_clean.md" --json

echo "==> 6. Run baseline (draft_v1_hype.md)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H000 \
  --title "Baseline hype draft with banned claims and truncation" \
  --baseline \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 7. Test REVERT candidate (draft_v1_stuffed.md — keyword stuffing veto)"
if "${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H001 \
  --title "Remove claims but over-stuff target SEO keywords" \
  --rationale "Verify no_keyword_stuffing guardrail vetoes keyword-stuffed copy" \
  --target-metric seo_score \
  --patch '{"draft_file": "drafts/draft_v1_stuffed.md"}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json; then
  echo "Expected H001 draft_v1_stuffed.md to be vetoed by no_keyword_stuffing." >&2
  exit 1
fi

echo "==> 8. Run KEEP candidate (draft_v2_clean.md)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H002 \
  --title "Clean readable copy with transparent pricing and natural SEO" \
  --rationale "Meet store limits, FK <= 8.5, zero banned claims, and <= 4.5% keyword density" \
  --target-metric compliance_score \
  --patch '{"draft_file": "drafts/draft_v2_clean.md"}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 9. Advance DEF-001 and DEF-002 through gated -> verified"
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage gated \
  --gate "zero_banned_claims" \
  --non-circular true \
  --note "draft_v2_clean.md passed zero_banned_claims and discloses paid Pro tier" --json
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage verified \
  --evidence "out/copy_audit.json" \
  --reviewer "compliance-editor-b" \
  --note "Verified zero unverified superlative or false-free claims" --json

"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage gated \
  --gate "store_char_limits_ok" \
  --non-circular true \
  --note "draft_v2_clean.md fits title <= 30 chars and short description <= 80 chars" --json
"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage verified \
  --evidence "out/copy_audit.json" \
  --reviewer "compliance-editor-b" \
  --note "Verified title and short description fit store limits" --json

echo "==> 10. Record SUPERSEDED on draft_v1_hype and independent PASS on draft_v2_clean"
"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "draft_v1_hype" \
  --artifact "drafts/draft_v1_hype.md" \
  --generator "copy-agent-a" \
  --reviewer "compliance-editor-b" \
  --verdict SUPERSEDED \
  --gap "Replaced by compliant draft_v2_clean" \
  --json

"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "draft_v2_clean" \
  --artifact "drafts/draft_v2_clean.md" \
  --generator "copy-agent-a" \
  --reviewer "compliance-editor-b" \
  --verdict PASS \
  --blind-winner B \
  --evidence "drafts/draft_v2_clean.md,out/copy_audit.json" \
  --json

echo "==> 11. Distill lessons & run doctor"
"${RSI_CMD[@]}" distill --dir "$WORK_DIR" --json
"${RSI_CMD[@]}" doctor --dir "$WORK_DIR" --json

if [[ "$USE_TEMP" == "0" ]]; then
  echo ""
  echo "==> Generated artifacts ready to inspect:"
  echo "    Copy Audit JSON : $WORK_DIR/out/copy_audit.json"
  echo "    RSI Ledger      : $WORK_DIR/.rsi/ledger.jsonl"
  echo "    Lessons         : $WORK_DIR/.rsi/LESSONS.md"
  echo "    RSI Log         : $WORK_DIR/.rsi/RSI_LOG.md"
fi
