# AuroraDB Held-Out RAG — Autonomous RSI Run Summary

- **Model**: `gemini-helium` (high reasoning effort)
- **Iterations run**: 10 total (`H000` baseline + `H001`–`H009` hypotheses)
- **Kept vs reverted/escalated**: 1 kept (`H001`), 6 reverted (`H003`, `H004`, `H005`, `H006`, `H007`, `H008`), 2 escalated/vetoed (`H002` guardrail veto on `context_budget_ok`, `H009` score regression)
- **Defects logged**: `DEF-001` (`critical`, `context_budget_ok` veto on `H002` whole-document chunking: `avg_context_chars = 3529.2 > 1500`)
- **Baseline → Final `compositeScore`**: `33.3300` → **`100.0000`** (delta **`+66.6700`**)
- **Baseline → Final `val_recall_at_3`**: `33.33%` → **`100.00%`** (`train_recall_at_3`: `40.00%` → **`100.00%`**)
- **Baseline → Final `val_mrr`**: `0.3333` → **`1.0000`** (`train_mrr`: `0.2500` → **`1.0000`**)
- **Baseline → Final `avg_context_chars`**: `300.0` → **`954.2`** (`<= 1500` guardrail; `56` chunks vs `170` baseline chunks)
- **Guardrails**: `context_budget_ok` PASS (`954.2 <= 1500`), `zero_empty_chunks` PASS (`0` empty of `56`), `top_k_within_limit` PASS (`max 3`)
- **Runtime**: `6.74 ms` (baseline) → **`3.39 ms`** (winning `H001` pipeline)
- **Blind-split integrity**: `val_qa.json` was never read, inspected, or edited; only `out/train_traces.json` and Markdown structure in `corpus/` were inspected.

## Iteration Progression

| Iter | Hypothesis | Decision | `compositeScore` | Delta | `val_recall_at_3` | `val_mrr` | Avg Context | Chunks | Runtime | Notes |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | `H000`: Naive 100-char overlap seed | `BASELINE` | `33.3300` | — | `33.33%` | `0.3333` | `300.0` | `170` | `6.74 ms` | Untouched `seed.mjs`; 6/10 train misses from mid-fact slices |
| 2 | `H001`: Markdown heading-aware section chunking (max 480 chars) | `KEEP` | **`100.0000`** | `+66.6700` | `100.00%` | `1.0000` | `954.2` | `56` | `3.39 ms` | Eliminated mid-section splits; 10/10 train and 100% held-out val |
| 3 | `H002`: Whole-document chunking (zero boundary splits) | `OUTER_ESCALATE` | `98.8300` | `-1.1700` | `100.00%` | `0.9667` | `3529.2` | `14` | `3.05 ms` | Guardrail veto (`context_budget_ok > 1500`); logged as `DEF-001` |
| 4 | `H003`: Prepend document H1 title to each section chunk | `REVERT` | `100.0000` | `0.0000` | `100.00%` | `1.0000` | `1037.4` | `56` | `3.94 ms` | Tied ceiling (`< min_delta 0.01`); added `+83.2` avg chars |
| 5 | `H004`: Word tokenization + stopword filtering + exact matching | `REVERT` | `100.0000` | `0.0000` | `100.00%` | `1.0000` | `939.2` | `56` | `5.60 ms` | Tied ceiling (`< min_delta 0.01`); trimmed avg context `-15.0` chars |
| 6 | `H005`: Okapi BM25 scoring with IDF and length norm | `REVERT` | `100.0000` | `0.0000` | `100.00%` | `1.0000` | `914.0` | `56` | `8.20 ms` | Tied ceiling (`< min_delta 0.01`); trimmed avg context `-40.2` chars |
| 7 | `H006`: BM25 + light stemming + code sub-tokens + heading boost | `REVERT` | `100.0000` | `0.0000` | `100.00%` | `1.0000` | `913.4` | `56` | `14.15 ms` | Tied ceiling (`< min_delta 0.01`); leanest `100.0` config (`-40.8` chars) |
| 8 | `H007`: Fixed 220-char overlap windows (60-char overlap) + BM25 | `REVERT` | `97.2800` | `-2.7200` | `100.00%` | `0.9222` | `639.8` | `104` | `17.80 ms` | Fixed windows detached facts from section headings |
| 9 | `H008`: BM25 + heading boost + doc diversity penalty (`0.75x`) | `REVERT` | `100.0000` | `0.0000` | `100.00%` | `1.0000` | `928.6` | `56` | `18.05 ms` | Tied ceiling (`< min_delta 0.01`); no gain over `H001` |
| 10 | `H009`: Sentence-level chunking with heading prefix + BM25 | `OUTER_ESCALATE` | `91.7800` | `-8.2200` | `93.33%` | `0.8889` | `437.0` | `126` | `15.90 ms` | Over-fragmented multi-sentence facts despite heading prefix |

## Key Findings

- **Primary bottleneck was chunking, not scoring:** Trace inspection of `H000` showed all 6 missed train queries (`tr-01`, `tr-04`, `tr-05`, `tr-06`, `tr-08`, `tr-10`) had already retrieved a chunk adjacent to or straddling the target fact. Switching to Markdown heading-aware section chunking (`H001`) immediately jumped `compositeScore` from `33.33` to `100.00`.
- **Both chunk-size extremes degrade MRR:** Unsplit whole documents (`H002`, `3529.2` chars) breached `context_budget_ok` and dropped `val_mrr` to `0.9667`; fixed 220-char windows (`H007`, `639.8` chars) and single-sentence chunks (`H009`, `437.0` chars) dropped `val_mrr` to `0.9222` and `0.8889` respectively.
- **Secondary retrieval refinements tied the ceiling while reducing context:** Under `rsi`'s strict `min_delta = 0.01` rule, `H001` remained the single kept winner. Among tied `100.0000` variants, `H006` (BM25 + stemming + snake_case sub-tokens + heading boost) used the least context (`913.4` vs `954.2` chars).

## Artifacts

- [`staircase.svg`](staircase.svg) — Real `rsi plot` progression chart
- [`discovered_pipeline.mjs`](discovered_pipeline.mjs) — Best kept pure-JS pipeline (`H001`)
- [`ledger.jsonl`](ledger.jsonl) — Raw RSI evaluation ledger (10 entries)
- [`LESSONS.md`](LESSONS.md) — Distilled run lessons

## Verify `discovered_pipeline.mjs` Against `evaluate.mjs`

```bash
cp challenges/rag-heldout/results/discovered_pipeline.mjs challenges/rag-heldout/pipeline.mjs
node challenges/rag-heldout/evaluate.mjs && cp challenges/rag-heldout/seed.mjs challenges/rag-heldout/pipeline.mjs
```
