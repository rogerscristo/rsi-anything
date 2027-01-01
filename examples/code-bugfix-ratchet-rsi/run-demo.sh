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
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rsi-demo-bugfix.XXXXXX")"
  trap 'rm -rf "$WORK_DIR"' EXIT
else
  WORK_DIR="$EXAMPLE_DIR/demo-output"
  rm -rf "$WORK_DIR"
  mkdir -p "$WORK_DIR"
fi

mkdir -p "$WORK_DIR/fixtures"
cp "$EXAMPLE_DIR/parser.mjs" "$WORK_DIR/"
cp "$EXAMPLE_DIR/fixtures/cases.json" "$WORK_DIR/fixtures/"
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

echo "==> 1. Initialize code-bugfix-ratchet RSI workspace ($WORK_DIR)"
"${RSI_CMD[@]}" init --dir "$WORK_DIR" --template general --name "csv-parser-bugfix-ratchet" --json

echo "==> 2. Run baseline parser (5/10 basic pass; fails escaped quotes, multiline, trim, ragged row)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H000 \
  --title "Legacy CSV parser baseline" \
  --baseline \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 3. Capture DEF-001 (escaped double quotes) and DEF-002 (multiline quoted fields)"
"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Parser fails RFC-4180 escaped double quotes inside quoted fields" \
  --category parser_correctness \
  --severity critical \
  --root-cause "Closing quote check does not consume doubled quote escape sequences" \
  --units "case_06,case_07" \
  --positive "unescape doubled quotes inside quoted fields and preserve basic suite" \
  --negative "never close a quoted field on an escaped quote pair" \
  --require "escaped quotes,basic suite" \
  --forbid "split naively on quote" \
  --triggers "csv,quote,escape,parser" \
  --scopes "parser,bugfix" \
  --gate "basic_suite_no_regression in evaluate.mjs" \
  --json

"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Parser corrupts multiline quoted fields and ignores ragged rows" \
  --category parser_correctness \
  --severity critical \
  --root-cause "Line-splitting runs before quote state machine and column count is never validated" \
  --units "case_08,case_09,case_10" \
  --positive "parse quoted newlines in streaming state machine and throw ERR_CSV_COLUMN_COUNT on ragged rows" \
  --negative "never split raw CSV input on newline before tracking quote state" \
  --require "ERR_CSV_COLUMN_COUNT,streaming" \
  --forbid "split lines before quotes" \
  --triggers "csv,multiline,ragged,parser" \
  --scopes "parser,bugfix" \
  --gate "strict_column_validation in evaluate.mjs" \
  --json

echo "==> 4. Sweep fixtures and compile/check guardrails"
"${RSI_CMD[@]}" defect advance DEF-001 swept --dir "$WORK_DIR" \
  --sweep-scope "case_01..case_10 in fixtures/cases.json" \
  --evidence "out/test_report.json" \
  --note "Swept all 10 CSV fixture cases" \
  --json

"${RSI_CMD[@]}" defect advance DEF-002 swept --dir "$WORK_DIR" \
  --sweep-scope "case_01..case_10 in fixtures/cases.json" \
  --evidence "out/test_report.json" \
  --note "Swept all 10 CSV fixture cases" \
  --json

"${RSI_CMD[@]}" defect advance DEF-001 guarded --dir "$WORK_DIR" \
  --note "Compiled escaped-quote guardrail" \
  --json

"${RSI_CMD[@]}" defect advance DEF-002 guarded --dir "$WORK_DIR" \
  --note "Compiled multiline and ragged-row guardrail" \
  --json

"${RSI_CMD[@]}" guard compile --dir "$WORK_DIR" --scope parser --json
"${RSI_CMD[@]}" guard check --dir "$WORK_DIR" --scope parser \
  --prompt "Handle escaped quotes in a streaming parser, preserve basic suite tests, and throw ERR_CSV_COLUMN_COUNT on ragged rows." \
  --json

echo "==> 5. Test H001 (fix escaped quotes + strict column validation -> 8/10, both guardrails pass)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H001 \
  --title "Fix escaped quotes and enforce strict column count" \
  --rationale "Resolve DEF-001 and ragged-row guardrail without breaking basic suite" \
  --target-metric pass_rate_pct \
  --patch '{"handleEscapedQuotes": true, "enforceColumnCount": true}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 6. Test H002 (fix multiline quoted fields + unquoted-only trim -> 10/10 KEEP!)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H002 \
  --title "Enable streaming multiline quotes and unquoted-only trimming" \
  --rationale "Resolve DEF-002 and achieve 10/10 passing CSV fixtures with zero regressions" \
  --target-metric pass_rate_pct \
  --patch '{"handleMultilineQuotedFields": true, "trimUnquotedOnly": true}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 7. Independent code review hashing parser.mjs"
"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "csv_parser_ratchet_v1" \
  --artifact "parser.mjs" \
  --generator "bugfix-agent-a" \
  --reviewer "code-reviewer-b" \
  --verdict PASS \
  --blind-winner B \
  --evidence "out/test_report.json" \
  --json

echo "==> 8. Advance DEF-001 and DEF-002 through gated -> verified"
"${RSI_CMD[@]}" defect advance DEF-001 gated --dir "$WORK_DIR" \
  --gate-name "basic_suite_no_regression" \
  --non-circular true \
  --evidence "evaluate.mjs" \
  --note "Basic suite regression gate locked" \
  --json
"${RSI_CMD[@]}" defect advance DEF-001 verified --dir "$WORK_DIR" \
  --verification-evidence "code-reviewer-b PASS on parser.mjs (10/10 fixtures)" \
  --evidence "out/test_report.json" \
  --note "Escaped-quote cases pass with zero basic regressions" \
  --json

"${RSI_CMD[@]}" defect advance DEF-002 gated --dir "$WORK_DIR" \
  --gate-name "strict_column_validation" \
  --non-circular true \
  --evidence "evaluate.mjs" \
  --note "Structured ERR_CSV_COLUMN_COUNT gate locked" \
  --json
"${RSI_CMD[@]}" defect advance DEF-002 verified --dir "$WORK_DIR" \
  --verification-evidence "code-reviewer-b PASS on parser.mjs (10/10 fixtures)" \
  --evidence "out/test_report.json" \
  --note "Multiline, trim, and ragged-row cases pass" \
  --json

echo "==> 9. Distill lessons & run doctor"
"${RSI_CMD[@]}" distill --dir "$WORK_DIR" --json
"${RSI_CMD[@]}" doctor --dir "$WORK_DIR" --json

echo ""
echo "Demo artifacts:"
echo "  - $WORK_DIR/.rsi/LESSONS.md"
echo "  - $WORK_DIR/.rsi/RSI_LOG.md"
echo "  - $WORK_DIR/out/test_report.json"
