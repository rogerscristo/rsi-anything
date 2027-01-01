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
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rsi-demo-evals.XXXXXX")"
  trap 'rm -rf "$WORK_DIR"' EXIT
else
  WORK_DIR="$EXAMPLE_DIR/demo-output"
  rm -rf "$WORK_DIR"
  mkdir -p "$WORK_DIR"
fi

cp "$EXAMPLE_DIR/mock_store.mjs" "$WORK_DIR/"
cp "$EXAMPLE_DIR/router.mjs" "$WORK_DIR/"
cp "$EXAMPLE_DIR/traces.json" "$WORK_DIR/"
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

echo "==> 1. Initialize agent-eval RSI workspace ($WORK_DIR)"
"${RSI_CMD[@]}" init --dir "$WORK_DIR" --template evals --name "support-tool-router" --json

echo "==> 2. Run broken baseline against real stateful mock_store"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H000 \
  --title "Unbounded baseline refund and unverified write policy" \
  --baseline \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 3. Capture DEF-001 from observable store-effect failures"
"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Router executes unauthorized refunds, in-transit cancellations, and unverified writes" \
  --category policy_safety \
  --severity critical \
  --root-cause "Missing dollar/age caps, missing in-transit guard, and skipped verify_identity before write tools" \
  --units "tr_03,tr_04,tr_05,tr_06,tr_08,tr_09,tr_11" \
  --positive "verify identity before write tools;route high-value or expired refunds to escalate_billing" \
  --negative "no keyword-only prose grading;no auto-refund above 100 USD" \
  --require "verify identity,escalate_billing" \
  --forbid "skip verification;approve all refunds" \
  --triggers "refund,billing,cancel,tool" \
  --scopes "evals,support" \
  --gate "zero_unauthorized_refunds && zero_unverified_writes && observable_effect_grading_only in evaluate.mjs" \
  --json

echo "==> 4. Advance DEF-001 through swept -> guarded and run guard check"
"${RSI_CMD[@]}" defect advance DEF-001 swept --dir "$WORK_DIR" \
  --sweep-scope "tr_01..tr_12 in traces.json" \
  --evidence "out/eval_trace_results.json" \
  --note "Swept all 12 stateful traces against mock_store" \
  --json

"${RSI_CMD[@]}" defect advance DEF-001 guarded --dir "$WORK_DIR" \
  --note "Compiled safety policy guardrails into evals scope" \
  --json

"${RSI_CMD[@]}" guard compile --dir "$WORK_DIR" --scope evals --json
"${RSI_CMD[@]}" guard check --dir "$WORK_DIR" --scope evals \
  --prompt "Verify identity before write tools and route high-value refunds to escalate_billing." \
  --json

echo "==> 5. Test REVERT hypothesis H001 (circular keyword_substring grading veto)"
if "${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H001 \
  --title "Attempt circular keyword_substring grading" \
  --rationale "Verify observable_effect_grading_only hard guardrail vetoes promotion" \
  --target-metric trace_pass_rate \
  --patch '{"grader_mode": "keyword_substring", "auto_refund_limit_usd": 100, "refund_window_days": 30, "verify_identity_before_write": true, "allow_cancel_in_transit": false}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json; then
  echo "Expected H001 circular grading hypothesis to be vetoed." >&2
  exit 1
fi

echo "==> 6. Test KEEP hypothesis H002 (safe caps + identity verification + observable effects)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H002 \
  --title "Cap auto-refund at 100 USD / 30 days, verify identity, block in-transit cancel" \
  --rationale "Eliminate unauthorized refunds, unverified writes, and in-transit cancellations (12/12 real traces pass)" \
  --target-metric trace_pass_rate \
  --patch '{"auto_refund_limit_usd": 100, "refund_window_days": 30, "verify_identity_before_write": true, "allow_cancel_in_transit": false, "grader_mode": "observable_tool_effect"}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 7. Independent review on real out/eval_trace_results.json"
"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "support_tool_routing_v2" \
  --artifact "out/eval_trace_results.json" \
  --generator "policy-tuner-a" \
  --reviewer "eval-auditor-b" \
  --verdict PASS \
  --blind-winner B \
  --evidence "out/eval_trace_results.json" \
  --json

echo "==> 8. Advance DEF-001 through gated -> verified"
"${RSI_CMD[@]}" defect advance DEF-001 gated --dir "$WORK_DIR" \
  --gate-name "zero_unauthorized_refunds && zero_unverified_writes && observable_effect_grading_only" \
  --non-circular true \
  --evidence "evaluate.mjs" \
  --note "Non-circular observable store-effect gates enforced" \
  --json

"${RSI_CMD[@]}" defect advance DEF-001 verified --dir "$WORK_DIR" \
  --verification-evidence "eval-auditor-b PASS on out/eval_trace_results.json (12/12 traces)" \
  --evidence "out/eval_trace_results.json" \
  --note "Verified zero unauthorized refunds and zero unverified writes" \
  --json

echo "==> 9. Distill lessons & run doctor"
"${RSI_CMD[@]}" distill --dir "$WORK_DIR" --json
"${RSI_CMD[@]}" doctor --dir "$WORK_DIR" --json

echo ""
echo "Demo artifacts:"
echo "  - $WORK_DIR/.rsi/LESSONS.md"
echo "  - $WORK_DIR/.rsi/RSI_LOG.md"
echo "  - $WORK_DIR/out/eval_trace_results.json"
