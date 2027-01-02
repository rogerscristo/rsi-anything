# LESSONS — tiny-ml-autoresearch

- Template: `general`
- Iterations: 11
- Best Score: 8.5074 (iter 11)
- Min Improvement Delta: 0.005
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 4.6510 | baseline | [H000] Unigram Laplace baseline seed | - |
| 2 | KEEP | 7.0547 | +2.4037 | [H001] Interpolated order-3 n-gram (Dirichlet backoff) | - |
| 3 | KEEP | 7.3736 | +0.3189 | [H002] Interpolated order-4 Witten-Bell n-gram | - |
| 4 | KEEP | 8.0713 | +0.6977 | [H003] Modified Kneser-Ney order-6 (continuation counts, D1/D2/D3+) | - |
| 5 | OUTER_ESCALATE | 7.9958 | -0.0755 | [H004] PPM-C order-8 with full & update exclusion | - |
| 6 | OUTER_ESCALATE | 7.9691 | -0.1022 | [H005] PPM-D order-10 with full & update exclusion | - |
| 7 | KEEP | 8.2506 | +0.1793 | [H006] Hashed n-gram + skip-gram + class logreg (AdaGrad) | - |
| 8 | KEEP | 8.4060 | +0.1554 | [H007] Rich structural hashed softmax (32K, tokens, digits, syntax, shuffled) | - |
| 9 | REVERT | 8.3843 | -0.0217 | [H008] Structural RLE-skeleton hashed softmax (64K, diff L2, dropout) | - |
| 10 | KEEP | 8.4253 | +0.0193 | [H009] Hybrid ensemble: Rich structural softmax + MKN order-6 pool | - |
| 11 | KEEP | 8.5074 | +0.0821 | [H010] 3-family ensemble: Softmax + MKN-6 + Digit-collapsed MKN-6 | - |

## Kept Mutations

### Iter 1 (BASELINE, score 4.6510) — [H000] Unigram Laplace baseline seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 4.6510 with all guardrails passing.

### Iter 2 (KEEP, score 7.0547) — [H001] Interpolated order-3 n-gram (Dirichlet backoff)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 4.6510 to 7.0547 (delta +2.4037 >= min delta 0.0050).

### Iter 3 (KEEP, score 7.3736) — [H002] Interpolated order-4 Witten-Bell n-gram
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 7.0547 to 7.3736 (delta +0.3189 >= min delta 0.0050).

### Iter 4 (KEEP, score 8.0713) — [H003] Modified Kneser-Ney order-6 (continuation counts, D1/D2/D3+)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 7.3736 to 8.0713 (delta +0.6977 >= min delta 0.0050).

### Iter 7 (KEEP, score 8.2506) — [H006] Hashed n-gram + skip-gram + class logreg (AdaGrad)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 8.0713 to 8.2506 (delta +0.1793 >= min delta 0.0050).

### Iter 8 (KEEP, score 8.4060) — [H007] Rich structural hashed softmax (32K, tokens, digits, syntax, shuffled)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 8.2506 to 8.4060 (delta +0.1554 >= min delta 0.0050).

### Iter 10 (KEEP, score 8.4253) — [H009] Hybrid ensemble: Rich structural softmax + MKN order-6 pool
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 8.4060 to 8.4253 (delta +0.0193 >= min delta 0.0050).

### Iter 11 (KEEP, score 8.5074) — [H010] 3-family ensemble: Softmax + MKN-6 + Digit-collapsed MKN-6
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 8.4253 to 8.5074 (delta +0.0821 >= min delta 0.0050).

## Reverted & Escalated Experiments

- **Iter 5 (OUTER_ESCALATE)** score 7.9958 [[H004] PPM-C order-8 with full & update exclusion]: Composite score 7.9958 did not beat 8.0763; top bottleneck "val_bpc" requires OUTER_LOOP_GENERATION.
- **Iter 6 (OUTER_ESCALATE)** score 7.9691 [[H005] PPM-D order-10 with full & update exclusion]: Composite score 7.9691 did not beat 8.0763; top bottleneck "val_bpc" requires OUTER_LOOP_GENERATION.
- **Iter 9 (REVERT)** score 8.3843 [[H008] Structural RLE-skeleton hashed softmax (64K, diff L2, dropout)]: Composite score 8.3843 below required 8.4110 (best 8.4060 + min delta 0.0050).

## Active Outer-Loop Patches

### val_bpc (medium)
- Fault Units: train.mjs
- Diagnosis: Held-out val BPC=2.0309 (train BPC=0.6350) has large headroom from unigram/low-order statistics.
- Prescription: Move beyond unigram: try interpolated n-grams (Kneser-Ney / Witten-Bell / PPM), hashed context logistic regression, or a tiny neural MLP/RNN.
- Prompt Patch: Address val_bpc: Held-out val BPC=2.0309 (train BPC=0.6350) has large headroom from unigram/low-order statistics.. Action: Move beyond unigram: try interpolated n-grams (Kneser-Ney / Witten-Bell / PPM), hashed context logistic regression, or a tiny neural MLP/RNN..
