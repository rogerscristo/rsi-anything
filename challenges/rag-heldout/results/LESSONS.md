# LESSONS — rag-heldout

- Template: `general`
- Iterations: 10
- Best Score: 100.0000 (iter 2)
- Min Improvement Delta: 0.01
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 33.3300 | baseline | [H000] Naive 100-char overlap seed | - |
| 2 | KEEP | 100.0000 | +66.6700 | [H001] Markdown heading-aware section chunking (max 480 chars) | - |
| 3 | OUTER_ESCALATE | 98.8300 | -1.1700 | [H002] Whole-document chunking (zero boundary splits) | context_budget_ok |
| 4 | REVERT | 100.0000 | +0.0000 | [H003] Prepend document H1 title to each section chunk | - |
| 5 | REVERT | 100.0000 | +0.0000 | [H004] Word tokenization + stopword filtering + exact matching | - |
| 6 | REVERT | 100.0000 | +0.0000 | [H005] Okapi BM25 scoring with IDF and length norm | - |
| 7 | REVERT | 100.0000 | +0.0000 | [H006] BM25 + light stemming + code sub-tokens + heading boost | - |
| 8 | REVERT | 97.2800 | -2.7200 | [H007] Fixed 220-char overlap windows (60-char overlap) + BM25 | - |
| 9 | REVERT | 100.0000 | +0.0000 | [H008] BM25 + heading boost + doc diversity penalty (0.75x) | - |
| 10 | OUTER_ESCALATE | 91.7800 | -8.2200 | [H009] Sentence-level chunking with heading prefix + BM25 | - |

## Kept Mutations

### Iter 1 (BASELINE, score 33.3300) — [H000] Naive 100-char overlap seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 33.3300 with all guardrails passing.

### Iter 2 (KEEP, score 100.0000) — [H001] Markdown heading-aware section chunking (max 480 chars)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 33.3300 to 100.0000 (delta +66.6700 >= min delta 0.0100).

## Reverted & Escalated Experiments

- **Iter 3 (OUTER_ESCALATE)** score 98.8300 [[H002] Whole-document chunking (zero boundary splits)]: Guardrail veto (context_budget_ok); top bottleneck "context_budget_ok" requires OUTER_LOOP_GENERATION.
- **Iter 4 (REVERT)** score 100.0000 [[H003] Prepend document H1 title to each section chunk]: Composite score 100.0000 below required 100.0100 (best 100.0000 + min delta 0.0100).
- **Iter 5 (REVERT)** score 100.0000 [[H004] Word tokenization + stopword filtering + exact matching]: Composite score 100.0000 below required 100.0100 (best 100.0000 + min delta 0.0100).
- **Iter 6 (REVERT)** score 100.0000 [[H005] Okapi BM25 scoring with IDF and length norm]: Composite score 100.0000 below required 100.0100 (best 100.0000 + min delta 0.0100).
- **Iter 7 (REVERT)** score 100.0000 [[H006] BM25 + light stemming + code sub-tokens + heading boost]: Composite score 100.0000 below required 100.0100 (best 100.0000 + min delta 0.0100).
- **Iter 8 (REVERT)** score 97.2800 [[H007] Fixed 220-char overlap windows (60-char overlap) + BM25]: Composite score 97.2800 below required 100.0100 (best 100.0000 + min delta 0.0100).
- **Iter 9 (REVERT)** score 100.0000 [[H008] BM25 + heading boost + doc diversity penalty (0.75x)]: Composite score 100.0000 below required 100.0100 (best 100.0000 + min delta 0.0100).
- **Iter 10 (OUTER_ESCALATE)** score 91.7800 [[H009] Sentence-level chunking with heading prefix + BM25]: Composite score 91.7800 did not beat 100.0100; top bottleneck "val_recall_at_3" requires OUTER_LOOP_GENERATION.

## Active Outer-Loop Patches

### val_recall_at_3 (medium)
- Fault Units: pipeline.mjs
- Diagnosis: Held-out val Recall@3=93.33%, MRR=0.8889 (train missed 0/10).
- Prescription: Inspect out/train_traces.json, then improve section/heading-aware chunking, overlap, stopword filtering, BM25/TF-IDF weighting, title/heading boost, and light stemming.
- Prompt Patch: Address val_recall_at_3: Held-out val Recall@3=93.33%, MRR=0.8889 (train missed 0/10).. Action: Inspect out/train_traces.json, then improve section/heading-aware chunking, overlap, stopword filtering, BM25/TF-IDF weighting, title/heading boost, and light stemming..
