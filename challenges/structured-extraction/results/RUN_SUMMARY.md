# Structured Extraction — Autonomous RSI Run Summary

- **Objective**: Maximize held-out `compositeScore` on `val_docs.json` (never read/inspected) while passing all 4 guardrails and minimizing `runtime_ms` via tie-break (`--min-delta 0.1 --tie-break-min runtime_ms --tie-break-delta 0.2`).
- **Workspace**: `challenges/structured-extraction/` (editable target: `extractor.mjs` only).
- **Result**:
  - `compositeScore`: **60.17 -> 100.00** (+39.83, 18/18 held-out val docs perfect)
  - `train_composite_score`: **61.50 -> 100.00** (12/12 train docs perfect)
  - Guardrails: **2/4 -> 4/4** (`schema_valid` 30/30, `zero_hallucinated_currency_or_ids` 0 hallucinated, `arithmetic_consistency_rate` 66.67% -> 100.00%, `runtime_under_5s` pass)
  - `runtime_ms`: **1.63 ms** (naive seed) -> **8.14 ms** (Iter 7, first 100.00) -> **3.54 ms** (Iter 8 tie-break KEEP, **3.66 ms** on final standalone verification; Iter 9 reached **3.36 ms** but was reverted for delta `-0.18 ms` vs threshold `0.20 ms`).

## Iteration Lineage

| Iter | Parent | Hypothesis | Decision | Val Score | Train Score | Arith % | Halluc. | Runtime (ms) | Guardrails | Change |
| --- | --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- | --- |
| 1 | - | H000 | BASELINE | 60.17 | 61.50 | 66.67% | 3 | 1.63 | 2/4 | Naive regex extractor seed |
| 2 | 1 | H001 | OUTER_ESCALATE | 72.67 | 73.58 | 66.67% | 0 | 1.93 | 3/4 | Multi-currency ISO/prefix mapping & international docId headers |
| 3 | 2 | H002 | OUTER_ESCALATE | 82.67 | 83.58 | 83.33% | 0 | 2.42 | 3/4 | Locale-aware EU/space/US numeric parser & generic line-item unit parser |
| 4 | 3 | H003 | OUTER_ESCALATE | 91.00 | 91.92 | 83.33% | 0 | 2.69 | 3/4 | Credit memo negative signs & accounting parentheses |
| 5 | 4 | H004 | BASELINE | 97.78 | 98.33 | 100.00% | 0 | 4.42 | 4/4 | Tax-inclusive back-calculation & missing optional field defaults |
| 6 | 5 | H005 | KEEP | 99.44 | 100.00 | 100.00% | 0 | 8.66 | 4/4 | OCR digit repair, `DD/MM/YYYY` hints, dot & month-name dates |
| 7 | 6 | H006 | KEEP | 100.00 | 100.00 | 100.00% | 0 | 8.14 | 4/4 | Generalize headers, `US$`, inline date hints, safe paren-neg, tax-incl verbs |
| 8 | 7 | H007 | KEEP | 100.00 | 100.00 | 100.00% | 0 | 3.54 | 4/4 | Tie-break KEEP: single-pass line scan, integer leap-year date validation, combined ISO regex, fast-path amount parsing |
| 9 | 8 | H008 | REVERT | 100.00 | 100.00 | 100.00% | 0 | 3.36 | 4/4 | Zero-split `indexOf` scanner & lazy EU context (`-0.18 ms`, below `0.20 ms` tie-break delta) |

## Defect Ratchet (6/6 Verified)

Captured from baseline `out/train_traces.json` and `.rsi/next_gen_patches.json`, compiled with `rsi guard compile --scope extractor`, pre-flight checked with `rsi guard check --scope extractor` before H001–H006, and advanced `open -> swept -> guarded -> gated -> verified`:

| ID | Severity | Fault Unit | Gate | Final Stage | Title |
| --- | --- | --- | --- | --- | --- |
| DEF-001 | high | `eu_decimal_format` | `arithmetic_consistency_rate` | verified | EU decimal separator misparse |
| DEF-002 | high | `currency_symbol_mapping` | `zero_hallucinated_currency_or_ids` | verified | Currency symbol and prefix mapping gap |
| DEF-003 | critical | `credit_memo_negative_total` | `arithmetic_consistency_rate` | verified | Credit memo loses negative sign |
| DEF-004 | medium | `ocr_date_normalization` | `schema_valid` | verified | OCR and locale date normalization gap |
| DEF-005 | high | `tax_inclusive_subtotal` | `arithmetic_consistency_rate` | verified | Tax-inclusive total lacks subtotal/tax back-calculation |
| DEF-006 | medium | `missing_optional_fields` | `arithmetic_consistency_rate` | verified | Missing optional fields break arithmetic consistency |

## Pareto Frontier (`rsi frontier`)

- Eligible (4/4 guardrails): 5/9 iterations (Iters 5–9).
- Best official `KEEP` artifact (`results/discovered_extractor.mjs`): **Iter 8 (H007)** — `val_composite_score=100.00`, `runtime_ms=3.54 ms` (`3.66 ms` standalone re-verify).
- Pareto-dominant speed point (`results/frontier.json`): **Iter 9 (H008)** — `val_composite_score=100.00`, `runtime_ms=3.36 ms` (reverted by `--tie-break-delta 0.2` hysteresis).

## Archived Artifacts

- `results/discovered_extractor.mjs`
- `results/frontier.json`
- `results/staircase.svg`
- `results/ledger.jsonl`
- `results/LESSONS.md`
- `results/RUN_SUMMARY.md`
