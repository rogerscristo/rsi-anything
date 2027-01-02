# LESSONS — structured-extraction

- Template: `general`
- Iterations: 9
- Best Score: 100.0000 (iter 8)
- Min Improvement Delta: 0.1
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 60.1700 | baseline | [H000] Naive regex extractor seed | zero_hallucinated_currency_or_ids, arithmetic_consistency_rate |
| 2 | OUTER_ESCALATE | 72.6700 | baseline | [H001] Multi-currency prefix/ISO mapping and docId headers — Eliminate USD hallucination on A$/C$/international symbols and capture Beleg Nr, Ref, Credit Memo #, Doc ID | arithmetic_consistency_rate |
| 3 | OUTER_ESCALATE | 82.6700 | baseline | [H002] Locale-aware EU/space/US numeric parser — Parse 1.417,50 and 2 500,00 and Swiss apostrophe formats across totals and line items | arithmetic_consistency_rate |
| 4 | OUTER_ESCALATE | 91.0000 | baseline | [H003] Preserve negative signs and accounting parentheses — Handle -.00, -CHF 150.00, (.00), trailing minus for credit memos and refunds | arithmetic_consistency_rate |
| 5 | BASELINE | 97.7800 | baseline | [H004] Tax-inclusive back-calc and missing-field defaults — Resolve tax_inclusive_subtotal and missing_optional_fields to pass arithmetic_consistency_rate guardrail | - |
| 6 | KEEP | 99.4400 | +1.6600 | [H005] OCR and locale date normalization — Fix OCR digit confusions, DD/MM/YYYY hints, dot dates, and month-name dates | - |
| 7 | KEEP | 100.0000 | +0.5600 | [H006] Generalize headers, date hints, and paren-neg safety — Close heldout_generalization_gap via US$, broader docId/vendor headers, inline format hints, tax-inclusive verbs, and precompiled regexes | - |
| 8 | KEEP | 100.0000 | +0.0000 | [H007] Single-pass scan and fast-path runtime optimization — Optimize runtime_ms via single-pass line scan, integer leap-year date validation, combined ISO regex, and fast-path amount parsing | - |
| 9 | REVERT | 100.0000 | +0.0000 | [H008] Zero-split scanner, lazy EU context, fast prefix dispatch — Push runtime_ms further down without losing 100.00 score using indexOf line scan, fast ISO date/lineItem parsing, and exact-match key checks | - |

## Kept Mutations

### Iter 1 (BASELINE, score 60.1700) — [H000] Naive regex extractor seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 60.1700 with failed guardrails (zero_hallucinated_currency_or_ids, arithmetic_consistency_rate); not promoted to best_config.

### Iter 5 (BASELINE, score 97.7800) — [H004] Tax-inclusive back-calc and missing-field defaults — Resolve tax_inclusive_subtotal and missing_optional_fields to pass arithmetic_consistency_rate guardrail
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 97.7800 with all guardrails passing.

### Iter 6 (KEEP, score 99.4400) — [H005] OCR and locale date normalization — Fix OCR digit confusions, DD/MM/YYYY hints, dot dates, and month-name dates
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 97.7800 to 99.4400 (delta +1.6600 >= min delta 0.1000).

### Iter 7 (KEEP, score 100.0000) — [H006] Generalize headers, date hints, and paren-neg safety — Close heldout_generalization_gap via US$, broader docId/vendor headers, inline format hints, tax-inclusive verbs, and precompiled regexes
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 99.4400 to 100.0000 (delta +0.5600 >= min delta 0.1000).

### Iter 8 (KEEP, score 100.0000) — [H007] Single-pass scan and fast-path runtime optimization — Optimize runtime_ms via single-pass line scan, integer leap-year date validation, combined ISO regex, and fast-path amount parsing
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "runtime_ms" (min): 8.1400 -> 3.5400 (delta -4.6000) with composite score 100.0000 (best 100.0000).

## Reverted & Escalated Experiments

- **Iter 2 (OUTER_ESCALATE)** score 72.6700 [[H001] Multi-currency prefix/ISO mapping and docId headers — Eliminate USD hallucination on A$/C$/international symbols and capture Beleg Nr, Ref, Credit Memo #, Doc ID]: Guardrail veto (arithmetic_consistency_rate); top bottleneck "credit_memo_negative_total" requires OUTER_LOOP_GENERATION.
- **Iter 3 (OUTER_ESCALATE)** score 82.6700 [[H002] Locale-aware EU/space/US numeric parser — Parse 1.417,50 and 2 500,00 and Swiss apostrophe formats across totals and line items]: Guardrail veto (arithmetic_consistency_rate); top bottleneck "credit_memo_negative_total" requires OUTER_LOOP_GENERATION.
- **Iter 4 (OUTER_ESCALATE)** score 91.0000 [[H003] Preserve negative signs and accounting parentheses — Handle -.00, -CHF 150.00, (.00), trailing minus for credit memos and refunds]: Guardrail veto (arithmetic_consistency_rate); top bottleneck "tax_inclusive_subtotal" requires OUTER_LOOP_GENERATION.
- **Iter 9 (REVERT)** score 100.0000 [[H008] Zero-split scanner, lazy EU context, fast prefix dispatch — Push runtime_ms further down without losing 100.00 score using indexOf line scan, fast ISO date/lineItem parsing, and exact-match key checks]: Composite score 100.0000 below required 100.1000 (best 100.0000 + min delta 0.1000).

## Active Outer-Loop Patches

### heldout_generalization_gap (medium)
- Fault Units: extractor.mjs
- Diagnosis: Train split reached 100% but held-out val score is 99.44%.
- Prescription: Generalize regexes and numeric/date normalization rules instead of overfitting to train phrasing.
- Prompt Patch: Replace train-specific literals with general locale, currency, sign, date, and tax-inclusive parsers.
