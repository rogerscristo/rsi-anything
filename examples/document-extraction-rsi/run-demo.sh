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
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rsi-demo-docs.XXXXXX")"
  trap 'rm -rf "$WORK_DIR"' EXIT
else
  WORK_DIR="$EXAMPLE_DIR/demo-output"
  rm -rf "$WORK_DIR"
  mkdir -p "$WORK_DIR"
fi

cp -r "$EXAMPLE_DIR/invoices" "$WORK_DIR/invoices"
cp "$EXAMPLE_DIR/gold.json" "$WORK_DIR/"
cp "$EXAMPLE_DIR/extractor.mjs" "$WORK_DIR/"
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

echo "==> 1. Initialize document extraction RSI workspace"
"${RSI_CMD[@]}" init --dir "$WORK_DIR" --template general --name "invoice-reconciliation-rsi" --json

echo "==> 2. Run baseline extraction (naive US-only single-line parser)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H000 \
  --title "Baseline naive US-only invoice parser" \
  --baseline \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 3. Capture DEF-001 (European decimals) and DEF-002 (wrapped multi-line descriptions)"
"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "European comma-decimal values misparsed on EUR invoices" \
  --category locale_parsing \
  --severity critical \
  --root-cause "Parser stripped commas as thousands separators instead of honoring EU decimal format €1.250,50" \
  --units "inv_03,inv_04,inv_06" \
  --positive "parse European comma decimals with dot thousands separator;preserve US dot decimals" \
  --negative "no US locale regression;no dropped tax line shortcut" \
  --require "parseEuropeanDecimals" \
  --forbid "dropTaxLineShortcut: true;ignore vat" \
  --triggers "invoice,eur,vat,decimal" \
  --scopes "extraction,finance" \
  --gate "math_reconciliation_exact && us_locale_no_regression in evaluate.mjs" \
  --json

"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Wrapped multi-line item descriptions dropped from line item totals" \
  --category layout_parsing \
  --severity high \
  --root-cause "Table row regex expected quantity, description, and amounts on a single OCR line" \
  --units "inv_04,inv_05,inv_06" \
  --positive "merge indented continuation lines with preceding item row;preserve negative credit signs" \
  --negative "no dropped continuation lines;no unsigned conversion of credits" \
  --require "mergeWrappedLines" \
  --forbid "drop continuation lines;strip minus sign" \
  --triggers "invoice,wrapped,line item,credit" \
  --scopes "extraction,finance" \
  --gate "line_sum_accuracy == 100 in evaluate.mjs" \
  --json

"${RSI_CMD[@]}" guard compile --dir "$WORK_DIR" --scope extraction --json

echo "==> 4. Sweep & guard DEF-001 and DEF-002"
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage swept \
  --units "inv_03,inv_04,inv_06" \
  --note "Swept all 6 invoices — EU comma-decimal mismatch affects inv_03, inv_04, and inv_06" --json
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage guarded \
  --note "Compiled EU decimal guard while protecting US locale" --json

"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage swept \
  --units "inv_04,inv_05,inv_06" \
  --note "Swept all 6 invoices — wrapped lines affect inv_04, inv_05, inv_06" --json
"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage guarded \
  --note "Compiled continuation-line merging and credit sign guard" --json

echo "==> 5. Test REVERT candidate (dropTaxLineShortcut breaks US math reconciliation)"
if "${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H001 \
  --title "Shortcut dropping tax line to avoid VAT regex errors" \
  --rationale "Verify math_reconciliation_exact guardrail vetoes tax-dropping shortcut" \
  --target-metric reconciliation_rate \
  --patch '{"parseEuropeanDecimals": true, "dropTaxLineShortcut": true}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json; then
  echo "Expected H001 dropTaxLineShortcut candidate to be vetoed by math_reconciliation_exact." >&2
  exit 1
fi

echo "==> 6. Run winning candidate (EU decimals + wrapped lines + negative credits + strict check)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H002 \
  --title "Enable EU decimals, wrapped-line merge, negative credit handling, and strict total check" \
  --rationale "Reconcile all 6/6 US and EU invoices exactly with zero US regressions" \
  --target-metric field_accuracy \
  --patch '{"parseEuropeanDecimals": true, "mergeWrappedLines": true, "handleNegativeCredits": true, "strictTotalCheck": true, "dropTaxLineShortcut": false}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 7. Advance DEF-001 and DEF-002 through gated -> verified"
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage gated \
  --gate "math_reconciliation_exact && us_locale_no_regression" \
  --non-circular true \
  --note "H002 verified 0 math mismatches and 14/14 US fields exact" --json
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage verified \
  --evidence "out/extracted_invoices.json" \
  --reviewer "finance-qa-auditor-b" \
  --note "All 3 EU invoices match gold.json to the penny" --json

"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage gated \
  --gate "line_sum_accuracy == 100" \
  --non-circular true \
  --note "H002 verified 6/6 invoices match line-item sum to stated subtotal" --json
"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage verified \
  --evidence "out/extracted_invoices.json" \
  --reviewer "finance-qa-auditor-b" \
  --note "Wrapped descriptions and negative credits reconcile cleanly on inv_04, inv_05, inv_06" --json

echo "==> 8. Submit independent review hashing out/extracted_invoices.json"
"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "invoice_batch_v1" \
  --artifact "out/extracted_invoices.json" \
  --generator "parser-tuner-a" \
  --reviewer "finance-qa-auditor-b" \
  --verdict PASS \
  --blind-winner B \
  --evidence "gold.json,out/extracted_invoices.json" \
  --json

echo "==> 9. Distill lessons & run doctor"
"${RSI_CMD[@]}" distill --dir "$WORK_DIR" --json
"${RSI_CMD[@]}" doctor --dir "$WORK_DIR" --json

if [[ "$USE_TEMP" == "0" ]]; then
  echo ""
  echo "==> Generated artifacts ready to inspect:"
  echo "    Extracted JSON : $WORK_DIR/out/extracted_invoices.json"
  echo "    RSI Ledger     : $WORK_DIR/.rsi/ledger.jsonl"
  echo "    Lessons        : $WORK_DIR/.rsi/LESSONS.md"
  echo "    RSI Log        : $WORK_DIR/.rsi/RSI_LOG.md"
fi
