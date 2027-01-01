# Example: RAG Chunking RSI (`auroradb-rag-chunking`)

A zero-dependency pure Node.js markdown chunker and Okapi BM25 retrieval benchmark over 10 original technical docs for the fictional database **AuroraDB**:

- **`corpus/`** — 10 markdown documents (`01_transactions.md` through `10_caching.md`) packed with concrete config keys, timeouts, and error codes.
- **`qa_gold.json`** — 15 ground-truth questions requiring an exact `expectedDoc` and `requiredFact` substring.
- **`retriever.mjs`** — real markdown heading-aware/fixed-window chunker + Okapi BM25 scorer (`chunkChars`, `overlapChars`, `splitOnHeadings`, `bm25K1`, `bm25B`, `topK`, `titleBoost`).
- **`evaluate.mjs`** — indexes all corpus files live, runs all 15 queries, writes per-query diagnostics to `out/retrieval_results.json`, and enforces:
  - `context_budget_ok` (`avgContextChars <= 1600`)
  - `zero_empty_chunks` (`emptyChunks === 0`)

## Run It

```bash
node evaluate.mjs
bash run-demo.sh          # writes artifacts to ./demo-output/
RSI_DEMO_TEMP=1 bash run-demo.sh   # CI/temp mode with auto-cleanup
```
