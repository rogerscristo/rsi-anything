# Structured Extraction Defect-Ratchet Challenge

A zero-dependency Outer-Loop benchmark showcasing `rsi-anything`'s defect capture (`rsi defect add`), named `faultUnits`, and pre-flight guard checks (`rsi guard compile` / `rsi guard check`) alongside blind held-out validation.

An AI coding agent improves `extractor.mjs` using only train failure traces (`out/train_traces.json`) across 12 messy real-world documents while scored blindly on 18 unseen held-out documents (`val_docs.json`).

## Files

- `extractor.mjs` — **editable** extractor (`extractRecord(docText)`).
- `seed.mjs` — read-only copy of the naive US-format baseline for resetting.
- `train_docs.json` — 12 labeled train documents (traces written to `out/train_traces.json`).
- `val_docs.json` — 18 unseen held-out validation documents (aggregate metrics only; never leaked to traces or bottlenecks).
- `evaluate.mjs` — read-only strict verifier with 4 guardrails and train-grounded `bottlenecks[].faultUnits`.
- `program.md` — concise agent playbook covering the Outer-Loop Defect-Ratchet workflow.

## Fault Units

- `eu_decimal_format` — EU comma decimals and dot/space thousands (`€1.417,50`, `2 500,00 EUR`).
- `currency_symbol_mapping` — Multi-currency symbols and prefixes (`£`, `¥`, `€`, `CHF`, `C$`, `A$`).
- `credit_memo_negative_total` — Accounting parentheses `($200.00)` and negative credit notes `-CHF 150.00`.
- `ocr_date_normalization` — OCR confusions (`2O26-O5-l4`) and `DD/MM/YYYY` / month-name dates.
- `tax_inclusive_subtotal` — GST/VAT-inclusive totals requiring net subtotal and tax back-calculation.
- `missing_optional_fields` — Receipts missing `docId`, `tax`, or `lineItems` (must return `null` / `0` / `[]`).

## Quick Start

```bash
cd challenges/structured-extraction
node evaluate.mjs
rsi init --name structured-extraction
rsi run --baseline --exec "node evaluate.mjs" --label "naive US regex seed"
```

Follow `program.md` to capture defects with `rsi defect add`, run `rsi guard compile` and `rsi guard check`, evolve `extractor.mjs`, and finish with `rsi plot` and `rsi distill`.

## Reset

```bash
cp seed.mjs extractor.mjs
rm -rf out .rsi
```
