# AuroraDB Held-Out RAG — Agent Playbook

You are evolving a local document chunking and retrieval pipeline in `pipeline.mjs` over the 14-document fictional `AuroraDB` corpus.

- **Baseline seed**: fixed 100-char chunks + naive lowercase term-overlap scoring.
- **Objective**: maximize `compositeScore` = `valRecallAt3 * 0.65 + valMrr * 100 * 0.35` on the **unseen held-out validation split**.

## Hard Rules

1. **NEVER read or edit `val_qa.json`.** It is the blind held-out evaluation split.
2. **NEVER edit `evaluate.mjs`, `seed.mjs`, `train_qa.json`, or `corpus/`.**
3. **Edit ONLY `pipeline.mjs`.** Keep both exported signatures:
   - `export function chunkDocuments(docs)` -> `Array<{ id, doc, text }>`
   - `export function retrieve(query, chunks, topK = 3)` -> `Array<{ id, doc, text }>`
4. **Zero external dependencies.** Pure JavaScript ES module.
5. **Stay strictly valid:**
   - `context_budget_ok`: `avgContextChars <= 1500`
   - `zero_empty_chunks`: `emptyChunks === 0`
   - `top_k_within_limit`: return at most 3 chunks per query

## Iteration Loop

1. Run evaluation and inspect **only** `out/train_traces.json` for trace-first failure analysis (why did train queries miss—split boundary, stopword noise, missing heading context, vocabulary mismatch?).
2. Edit `pipeline.mjs` with a generalizable improvement (Markdown section/heading-aware chunking, prepending doc/section titles to chunks, sliding overlap, tokenization + stopword removal, BM25 scoring with IDF, light stemming, exact identifier/flag boosting, doc diversity).
3. Run:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
4. **If KEEP**: commit `pipeline.mjs` with the validation score delta.
5. **If REVERT**: revert `pipeline.mjs` (`git checkout -- pipeline.mjs`). Log any context-budget or empty-chunk regression with `rsi defect add`.
6. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
