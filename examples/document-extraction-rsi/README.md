# Document Extraction & Arithmetic Reconciliation RSI

Pure Node.js (`>= 20`, zero external dependencies) example showing how `rsi-anything` drives iterative improvement of a real plain-text OCR invoice parser across US and European formats while enforcing hard arithmetic and non-regression guardrails.

## What's Inside

- `invoices/inv_01.txt` .. `invoices/inv_06.txt` — 6 fictional messy OCR-style invoices covering US decimals (`$1,250.50`), European comma decimals (`€1.250,50`), multi-line wrapped item descriptions, discounts/credits (`-$45.00`, `-€120,00`), and Sales Tax / VAT lines.
- `gold.json` — Expected `vendor`, `invoiceNumber`, `currency`, `subtotal`, `tax`, `total`, and `lineItemCount` for all 6 invoices.
- `extractor.mjs` — Pure Node.js invoice parser toggled by candidate config flags (`parseEuropeanDecimals`, `mergeWrappedLines`, `handleNegativeCredits`, `strictTotalCheck`, `dropTaxLineShortcut`).
- `evaluate.mjs` — Parses all 6 real invoices, writes `out/extracted_invoices.json`, and enforces:
  - `math_reconciliation_exact`: `|(subtotal + tax) - total| <= 0.01` on every invoice (`== 0` mismatches).
  - `us_locale_no_regression`: US invoices (`inv_01`, `inv_02`) stay 100% exact when European parsing is turned on.
- `run-demo.sh` — Runs the full loop: baseline -> defect capture & guard compile -> vetoed `REVERT` shortcut (`dropTaxLineShortcut: true`) -> winning `KEEP` config (6/6 exact reconciliation) -> defect verification -> independent review hashing `out/extracted_invoices.json` -> `distill` -> `doctor` (`ok: true, errors: 0, warnings: 0`).

## Run

```bash
# Default mode (writes artifacts to ./demo-output for inspection)
./run-demo.sh

# CI / clean temp mode (removes temp directory on exit)
RSI_DEMO_TEMP=1 ./run-demo.sh
# or:
./run-demo.sh --temp
```
