# AuroraDB Held-Out RAG Challenge

An open-ended, zero-dependency benchmark inspired by GEPA and DSPy-style train/validation optimization. An AI coding agent mutates real chunking and retrieval code in `pipeline.mjs` using train failure traces (`out/train_traces.json`) while scored blindly on 15 unseen held-out questions (`val_qa.json`).

## Files

- `pipeline.mjs` — **editable** pipeline (`chunkDocuments(docs)` and `retrieve(query, chunks, topK)`).
- `seed.mjs` — read-only copy of the naive baseline for resetting.
- `corpus/` — 14 fictional `AuroraDB` technical Markdown documents.
- `train_qa.json` — 10 labeled train questions (traces written to `out/train_traces.json`).
- `val_qa.json` — 15 unseen held-out validation questions (aggregate metrics only; never written to traces).
- `evaluate.mjs` — read-only strict verifier enforcing context budget (`<= 1500` chars avg), non-empty chunks, and `topK <= 3`.
- `program.md` — concise agent playbook.

## Quick Start (Any Agent Harness)

```bash
cd challenges/rag-heldout
node evaluate.mjs
rsi init --name rag-heldout --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "naive 100-char overlap seed"
```

Then point your agent at `program.md` and let it iterate on `pipeline.mjs` using only `out/train_traces.json`. Finish with `rsi plot` and `rsi distill`.

## Reset

```bash
cp seed.mjs pipeline.mjs
rm -rf out .rsi
```
