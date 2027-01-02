# Structured Extraction Defect-Ratchet — Agent Playbook

You are evolving a zero-dependency document extractor in `extractor.mjs` over messy real-world invoices, purchase orders, receipts, and credit memos.

- **Baseline seed**: naive US-format regex extractor (`seed.mjs`).
- **Objective**: maximize `compositeScore` (0–100 weighted field accuracy + line items + arithmetic consistency) on the **unseen held-out validation split** (`val_docs.json`) while passing every guardrail.
- **Outer-Loop showcase**: every baseline failure category maps to a named `faultUnit` in `bottlenecks[].faultUnits` with a concrete `diagnosis`, `prescription`, and `promptPatch` ready for defect capture and pre-flight guard checks.

## Hard Rules

1. **NEVER read or edit `val_docs.json`.** It is the blind held-out evaluation split.
2. **NEVER edit `evaluate.mjs`, `seed.mjs`, or `train_docs.json`.**
3. **Edit ONLY `extractor.mjs`.** Keep the exported contract:
   - `export function extractRecord(docText)` -> `{ docId, vendor, currency, date, subtotal, tax, total, lineItems: Array<{ desc, qty, unitPrice }> }`
4. **Zero external dependencies.** Pure JavaScript ES module.
5. **Pass all guardrails:**
   - `schema_valid`: every record contains all required keys with valid types and finite numbers.
   - `zero_hallucinated_currency_or_ids`: output `currency` and `docId` must be grounded in `docText` (or `null`), never invented.
   - `arithmetic_consistency_rate`: `subtotal + tax ≈ total` (within `0.02`) across `>= 85%` of documents.
   - `runtime_under_5s`: evaluation completes in `< 5000 ms`.

## Outer-Loop Defect-Ratchet Workflow

1. Run baseline evaluation and inspect **only** `out/train_traces.json` and the `bottlenecks[]` array printed to stdout:
   ```bash
   rsi init --name structured-extraction
   rsi run --baseline --exec "node evaluate.mjs" --label "naive US regex seed"
   ```
2. Capture each systemic `faultUnit` as a tracked defect with enforceable pre-flight rules:
   ```bash
   rsi defect add \
     --title "EU decimal separator misparse" \
     --severity high \
     --scope extractor \
     --loop-type OUTER_LOOP_GENERATION \
     --fault-unit eu_decimal_format \
     --positive "Normalize comma-decimal amounts (1.417,50 / 2 500,00) before parsing." \
     --negative "Never strip commas blindly without checking decimal separator position." \
     --trigger "extractor.mjs"

   rsi defect add \
     --title "Credit memo loses negative sign" \
     --severity critical \
     --scope extractor \
     --loop-type OUTER_LOOP_GENERATION \
     --fault-unit credit_memo_negative_total \
     --positive "Preserve negative signs for leading '-' and accounting parentheses ($200.00)." \
     --negative "Never drop minus signs or parentheses on credit memos." \
     --trigger "extractor.mjs"
   ```
3. Compile the active defect registry into a prompt block and run a pre-flight check against your planned change note before editing:
   ```bash
   rsi guard compile --scope extractor
   rsi guard check --prompt "Add EU decimal normalization and credit-memo sign parsing in extractor.mjs" --scope extractor
   ```
4. Edit `extractor.mjs` to fix the targeted `faultUnit` cleanly (general rules only — never hardcode doc IDs or vendor names).
5. Re-evaluate through `rsi run`:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "fix eu_decimal_format and currency prefixes"
   ```
6. **When a defect is eliminated and verified**: advance it through the ratchet stages:
   ```bash
   rsi defect advance D001 verified --gate-name arithmetic_consistency_rate --non-circular true --evidence "train_traces.json clean for eu_decimal_format"
   ```
7. **If REVERT / OUTER_ESCALATE**: inspect the failed guardrail and `bottlenecks[].promptPatch`, capture any newly uncovered `faultUnit`, and try again.
8. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
