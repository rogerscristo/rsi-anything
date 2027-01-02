# AuroraDB Held-Out RAG — Frontier & Tie-Break RSI Run (`results_v2`)

Autonomous, unscripted RSI run on `challenges/rag-heldout/` starting fresh from `seed.mjs` using `--tie-break-min avg_context_chars --tie-break-delta 5`, `--parent <iter>`, and `rsi frontier`. `val_qa.json` was never read, inspected, or grepped; only `out/train_traces.json` and aggregate validation scores were used.

## Headline Result

| Metric | Baseline (`H000`, iter 1) | Best (`H008`, iter 9) | Delta |
| --- | ---: | ---: | ---: |
| `compositeScore` | `33.33` | `100.00` | `+66.67` |
| `val_recall_at_3` | `33.33%` | `100.00%` | `+66.67%` |
| `val_mrr` | `0.3333` | `1.0000` | `+0.6667` |
| `train_recall_at_3` | `40.00%` | `90.00%` | `+50.00%` |
| `train_mrr` | `0.2500` | `0.9000` | `+0.6500` |
| `avg_context_chars` | `300.0` | `158.2` | `-141.8` (`-47.3%`) |
| `runtime_ms` | `5.10` | `3.75` (verified: `3.90`) | `-1.35` (`-26.5%`) |
| `chunk_count` | `170` | `162` | `-8` |
| `max_returned_per_query` | `3` | `1` | `-2` |

> **Robustness note (`H009`, iter 10):** `H008` (champion by tie-break) hits `100.00` on held-out validation at `158.2` avg chars, with one train miss (`tr-05`, `9/10`). Branch `H009` added an IDF-weighted query-term coverage guard before zooming from parent section to child sentence, recovering `train 10/10` (`train_mrr = 1.0000`) while holding `val 100.00` (`val_mrr = 1.0000`) at `215.2` avg chars (reverted by `avg_context_chars` tie-break).

## Full Iteration Ledger

| Iter | Parent | Hypothesis | Decision | `compositeScore` | `valR@3` | `valMRR` | `trainR@3` | `trainMRR` | `avg_context_chars` | `runtime_ms` | Notes |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | - | `H000` Naive 100-char overlap seed | `BASELINE` | `33.33` | `33.33%` | `0.3333` | `40.00%` | `0.2500` | `300.0` | `5.10` | Mid-fact 100-char splits + stopword noise |
| 2 | 1 | `H001` Section-aware chunking + stopword tokenization | `KEEP` | `100.00` | `100.00%` | `1.0000` | `100.00%` | `1.0000` | `1002.2` | `5.92` | Primary score promotion (`+66.67`) |
| 3 | 2 | `H002` Decoupled heading-metadata BM25 on section chunks | `KEEP` (tie-break) | `100.00` | `100.00%` | `1.0000` | `100.00%` | `1.0000` | `828.7` | `2.89` | `-173.5` chars via `WeakMap` heading metadata + cached BM25 |
| 4 | 3 | `H003` Sentence-level chunking + metadata BM25 | `REVERT` | `98.83` | `100.00%` | `0.9667` | `100.00%` | `0.9000` | `377.5` | `3.80` | Opened lower-context Pareto tradeoff (`-54.4%` chars vs iter 3) |
| 5 | 4 | `H004` Contextual sentence BM25 + factual salience | `REVERT` | `98.83` | `100.00%` | `0.9667` | `100.00%` | `0.9000` | `381.8` | `6.13` | Sibling TF + bigrams boosted setup sentences symmetrically |
| 6 | 4 | `H005` Two-stage section-routed sentence BM25 | `REVERT` | `98.83` | `100.00%` | `0.9667` | `100.00%` | `0.9500` | `388.9` | `6.22` | Fixed `tr-03` on train; `tr-05` still rank 2 |
| 7 | 6 | `H006` Normalized intra-section reranking + answerability cues | `REVERT` | `97.28` | `100.00%` | `0.9222` | `100.00%` | `1.0000` | `395.5` | `9.24` | Overfit train (`100%/1.0`), caught by blind val (`97.28`) |
| 8 | 3 | `H007` Adaptive confidence-gated top-K on section BM25 | `KEEP` (tie-break) | `100.00` | `100.00%` | `1.0000` | `100.00%` | `1.0000` | `312.3` | `2.75` | Branched back to iter 3; `-516.4` chars via 0.60 BM25 score-ratio gate |
| 9 | 8 | `H008` Parent-child adaptive granularity BM25 | `KEEP` (tie-break) | `100.00` | `100.00%` | `1.0000` | `90.00%` | `0.9000` | `158.2` | `3.75` | `-154.1` chars via child-sentence zoom (`<0.62` sibling ratio) |
| 10 | 9 | `H009` Parent-child BM25 + query-term coverage guard | `REVERT` | `100.00` | `100.00%` | `1.0000` | `100.00%` | `1.0000` | `215.2` | `4.06` | Recovered `tr-05` (`train 10/10`) while holding `val 100.00` |

## Tie-Break Promotions (`--tie-break-min avg_context_chars --tie-break-delta 5`)

1. **Iter 3 (`H002`)**: `1002.2 -> 828.7` (`-173.5` chars, `-17.3%`) at `compositeScore = 100.00`.
2. **Iter 8 (`H007`)**: `828.7 -> 312.3` (`-516.4` chars, `-62.3%`) at `compositeScore = 100.00`.
3. **Iter 9 (`H008`)**: `312.3 -> 158.2` (`-154.1` chars, `-49.3%`) at `compositeScore = 100.00`.

Total context reduction after hitting `100.00`: `1002.2 -> 158.2` (`-844.0` chars, `-84.2%`).

## Final Pareto Frontier (`compositeScore` max vs `avg_context_chars` min)

1. **Iter 9 (`H008`, `KEEP`, parent 8)**: `compositeScore = 100.00`, `avg_context_chars = 158.2`, `val_recall_at_3 = 100%`, `val_mrr = 1.0000`, `runtime_ms = 3.75` — strictly dominates all other 9 eligible iterations on the final frontier.

(Intermediate Pareto points opened during exploration: iter 4 `98.83 @ 377.5`, later dominated by iter 8 `100.00 @ 312.3` and iter 9 `100.00 @ 158.2`.)

## Archived Artifacts

- `discovered_pipeline.mjs` — winning `H008` (iter 9) pipeline, verified directly via `node evaluate.mjs`
- `ledger.jsonl` — full 10-iteration RSI ledger with parent lineage and tie-break reasons
- `frontier.json` — output of `rsi frontier --x avg_context_chars --y compositeScore --json`
- `staircase.svg` — staircase visualization from `rsi plot`
- `LESSONS.md` — distilled lessons from `rsi distill`
- `RUN_SUMMARY.md` — this summary
