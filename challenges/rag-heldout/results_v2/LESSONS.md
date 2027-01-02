# LESSONS — rag-heldout-frontier

- Template: `general`
- Iterations: 10
- Best Score: 100.0000 (iter 9)
- Min Improvement Delta: 0.01
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 33.3300 | baseline | [H000] Naive 100-char overlap seed | - |
| 2 | KEEP | 100.0000 | +66.6700 | [H001] Section-aware chunking + stopword tokenization — Baseline sliced 100-char chunks mid-fact and matched substrings including stopwords; splitting on Markdown headings with title prefixes preserves complete facts. | - |
| 3 | KEEP | 100.0000 | +0.0000 | [H002] Decoupled heading-metadata BM25 on section chunks — Remove redundant '# Title > Section' text prefixes from chunk.text by storing heading metadata in a WeakMap, and replace term-overlap with BM25+stemming+IDF+field boosts. | - |
| 4 | REVERT | 98.8300 | -1.1700 | [H003] Sentence-level chunking + metadata BM25 — Split sections into individual backtick-aware sentences while keeping doc/section heading metadata in WeakMap to slash returned context chars. | - |
| 5 | REVERT | 98.8300 | -1.1700 | [H004] Contextual sentence BM25 + factual salience — Train traces on iter 4 showed setup sentences outranking adjacent fact sentences (tr-03, tr-05). Add out-of-band neighbor context + factual config/numeric salience while keeping single-sentence chunks. | - |
| 6 | REVERT | 98.8300 | -1.1700 | [H005] Two-stage section-routed sentence BM25 — Replace noisy sibling-neighbor TF with true two-stage retrieval: section-level BM25 routes to the right section, then sentence-level BM25 + question-focus + config-literal cues rank the exact answer sentence. | - |
| 7 | REVERT | 97.2800 | -2.7200 | [H006] Normalized intra-section reranking + answerability cues — Normalize sentence BM25 within each section so rare setup nouns do not drown out answer sentences, then combine section BM25 routing with factual answerability (config assignment, numeric/duration/port cues) and question-focus hits. | - |
| 8 | KEEP | 100.0000 | +0.0000 | [H007] Adaptive confidence-gated top-K on section BM25 — Branch back to Pareto-best iter 3 after H006 answerability heuristics overfit train (100% train, 97.28 val). Prune tail sections scoring <60% of top-1 BM25 score to slash context chars without hurting rank-1 precision. | - |
| 9 | KEEP | 100.0000 | +0.0000 | [H008] Parent-child adaptive granularity BM25 — Combine iter 8 section confidence gate (0.65) with intra-section child-sentence BM25 zoom: return only the winning verbatim sentence when it decisively beats siblings (<0.62 ratio), else fall back to the parent section chunk to hold MRR=1.0. | - |
| 10 | REVERT | 100.0000 | +0.0000 | [H009] Parent-child BM25 + query-term coverage guard — H008 missed tr-05 on train (9/10) by zooming into a setup sentence that lacked query terms present elsewhere in the same section. Require the child sentence to retain >=90% of IDF-weighted query terms matched in the parent body before zooming in. | - |

## Kept Mutations

### Iter 1 (BASELINE, score 33.3300) — [H000] Naive 100-char overlap seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 33.3300 with all guardrails passing.

### Iter 2 (KEEP, score 100.0000) — [H001] Section-aware chunking + stopword tokenization — Baseline sliced 100-char chunks mid-fact and matched substrings including stopwords; splitting on Markdown headings with title prefixes preserves complete facts.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 33.3300 to 100.0000 (delta +66.6700 >= min delta 0.0100).

### Iter 3 (KEEP, score 100.0000) — [H002] Decoupled heading-metadata BM25 on section chunks — Remove redundant '# Title > Section' text prefixes from chunk.text by storing heading metadata in a WeakMap, and replace term-overlap with BM25+stemming+IDF+field boosts.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "avg_context_chars" (min): 1002.2000 -> 828.7000 (delta -173.5000) with composite score 100.0000 (best 100.0000).

### Iter 8 (KEEP, score 100.0000) — [H007] Adaptive confidence-gated top-K on section BM25 — Branch back to Pareto-best iter 3 after H006 answerability heuristics overfit train (100% train, 97.28 val). Prune tail sections scoring <60% of top-1 BM25 score to slash context chars without hurting rank-1 precision.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "avg_context_chars" (min): 828.7000 -> 312.3000 (delta -516.4000) with composite score 100.0000 (best 100.0000).

### Iter 9 (KEEP, score 100.0000) — [H008] Parent-child adaptive granularity BM25 — Combine iter 8 section confidence gate (0.65) with intra-section child-sentence BM25 zoom: return only the winning verbatim sentence when it decisively beats siblings (<0.62 ratio), else fall back to the parent section chunk to hold MRR=1.0.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "avg_context_chars" (min): 312.3000 -> 158.2000 (delta -154.1000) with composite score 100.0000 (best 100.0000).

## Reverted & Escalated Experiments

- **Iter 4 (REVERT)** score 98.8300 [[H003] Sentence-level chunking + metadata BM25 — Split sections into individual backtick-aware sentences while keeping doc/section heading metadata in WeakMap to slash returned context chars.]: Composite score 98.8300 below required 100.0100 (best 100.0000 + min delta 0.0100).
- **Iter 5 (REVERT)** score 98.8300 [[H004] Contextual sentence BM25 + factual salience — Train traces on iter 4 showed setup sentences outranking adjacent fact sentences (tr-03, tr-05). Add out-of-band neighbor context + factual config/numeric salience while keeping single-sentence chunks.]: Composite score 98.8300 below required 100.0100 (best 100.0000 + min delta 0.0100).
- **Iter 6 (REVERT)** score 98.8300 [[H005] Two-stage section-routed sentence BM25 — Replace noisy sibling-neighbor TF with true two-stage retrieval: section-level BM25 routes to the right section, then sentence-level BM25 + question-focus + config-literal cues rank the exact answer sentence.]: Composite score 98.8300 below required 100.0100 (best 100.0000 + min delta 0.0100).
- **Iter 7 (REVERT)** score 97.2800 [[H006] Normalized intra-section reranking + answerability cues — Normalize sentence BM25 within each section so rare setup nouns do not drown out answer sentences, then combine section BM25 routing with factual answerability (config assignment, numeric/duration/port cues) and question-focus hits.]: Composite score 97.2800 below required 100.0100 (best 100.0000 + min delta 0.0100).
- **Iter 10 (REVERT)** score 100.0000 [[H009] Parent-child BM25 + query-term coverage guard — H008 missed tr-05 on train (9/10) by zooming into a setup sentence that lacked query terms present elsewhere in the same section. Require the child sentence to retain >=90% of IDF-weighted query terms matched in the parent body before zooming in.]: Composite score 100.0000 below required 100.0100 (best 100.0000 + min delta 0.0100).

## Active Outer-Loop Patches

### val_recall_at_3 (high)
- Fault Units: tr-01, tr-04, tr-05, tr-06, tr-08, tr-10
- Diagnosis: Held-out val Recall@3=33.33%, MRR=0.3333 (train missed 6/10).
- Prescription: Inspect out/train_traces.json, then improve section/heading-aware chunking, overlap, stopword filtering, BM25/TF-IDF weighting, title/heading boost, and light stemming.
- Prompt Patch: Address val_recall_at_3: Held-out val Recall@3=33.33%, MRR=0.3333 (train missed 6/10).. Action: Inspect out/train_traces.json, then improve section/heading-aware chunking, overlap, stopword filtering, BM25/TF-IDF weighting, title/heading boost, and light stemming..
