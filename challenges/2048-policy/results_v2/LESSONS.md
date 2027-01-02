# LESSONS — 2048-policy-v2

- Template: `general`
- Iterations: 12
- Best Score: 97728.4000 (iter 9)
- Min Improvement Delta: 10
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 2533.2000 | baseline | [H000] Fixed priority seed | - |
| 2 | KEEP | 6320.4000 | +3787.2000 | [H001] Greedy 1-ply merge score + empty cells + adjacent merges | - |
| 3 | OUTER_ESCALATE | 4499.2000 | -1821.2000 | [H002] Split 32-bit bitboard + 16-bit row LUT + symmetric line heuristic (1-ply) | - |
| 4 | REVERT | 60406.4000 | +54086.0000 | [H003] Depth-2 expectimax on split 32-bit bitboard + symmetric LUT | runtime_under_5s |
| 5 | KEEP | 29836.4000 | +23516.0000 | [H004] Depth-2 expectimax + cprob=0.005 + zero-GC 65k TT + single transpose | - |
| 6 | KEEP | 51870.8000 | +22034.4000 | [H005] Full leaf move layer + persistent 128k sound-cprob TT (depth=2, cprob=0.0025) | - |
| 7 | REVERT | 85022.8000 | +33152.0000 | [H006] Adaptive depth (empty<=3: d3, <=6: d2, else d1) + Float32 LUT + cprob=0.005 | runtime_under_5s |
| 8 | REVERT | 131394.0000 | +79523.2000 | [H007] Unified cprob-pruned expectimax (MAX_DEPTH=4, cprob=0.028) + 262k quality-preserving TT | runtime_under_5s |
| 9 | KEEP | 97728.4000 | +45857.6000 | [H008] Unified cprob=0.048 MAX_DEPTH=4 + row-empty skip + renormalized low-p4 skip | - |
| 10 | REVERT | 67753.6000 | -29974.8000 | [H009] Frontier fast-path (direct evalBoard when p2<cprob and empty>=3) | - |
| 11 | REVERT | 84210.8000 | -13517.6000 | [H010] 16-byte AoS cache-line TT (131k slots) + dirty-column skip (cprob=0.048) | - |
| 12 | REVERT | 140567.2000 | +42838.8000 | [H011] 16-byte AoS TT (262k slots) + dirty-col skip + deeper cprob=0.040 | runtime_under_5s |

## Kept Mutations

### Iter 1 (BASELINE, score 2533.2000) — [H000] Fixed priority seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 2533.2000 with all guardrails passing.

### Iter 2 (KEEP, score 6320.4000) — [H001] Greedy 1-ply merge score + empty cells + adjacent merges
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2533.2000 to 6320.4000 (delta +3787.2000 >= min delta 10.0000).

### Iter 5 (KEEP, score 29836.4000) — [H004] Depth-2 expectimax + cprob=0.005 + zero-GC 65k TT + single transpose
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 6320.4000 to 29836.4000 (delta +23516.0000 >= min delta 10.0000).

### Iter 6 (KEEP, score 51870.8000) — [H005] Full leaf move layer + persistent 128k sound-cprob TT (depth=2, cprob=0.0025)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 29836.4000 to 51870.8000 (delta +22034.4000 >= min delta 10.0000).

### Iter 9 (KEEP, score 97728.4000) — [H008] Unified cprob=0.048 MAX_DEPTH=4 + row-empty skip + renormalized low-p4 skip
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 51870.8000 to 97728.4000 (delta +45857.6000 >= min delta 10.0000).

## Reverted & Escalated Experiments

- **Iter 3 (OUTER_ESCALATE)** score 4499.2000 [[H002] Split 32-bit bitboard + 16-bit row LUT + symmetric line heuristic (1-ply)]: Composite score 4499.2000 did not beat 6330.4000; top bottleneck "val_mean_score" requires OUTER_LOOP_GENERATION.
- **Iter 4 (REVERT)** score 60406.4000 [[H003] Depth-2 expectimax on split 32-bit bitboard + symmetric LUT]: Guardrail veto (runtime_under_5s); score delta 54086.0000 cannot override failed guardrails.
- **Iter 7 (REVERT)** score 85022.8000 [[H006] Adaptive depth (empty<=3: d3, <=6: d2, else d1) + Float32 LUT + cprob=0.005]: Guardrail veto (runtime_under_5s); score delta 33152.0000 cannot override failed guardrails.
- **Iter 8 (REVERT)** score 131394.0000 [[H007] Unified cprob-pruned expectimax (MAX_DEPTH=4, cprob=0.028) + 262k quality-preserving TT]: Guardrail veto (runtime_under_5s); score delta 79523.2000 cannot override failed guardrails.
- **Iter 10 (REVERT)** score 67753.6000 [[H009] Frontier fast-path (direct evalBoard when p2<cprob and empty>=3)]: Composite score 67753.6000 below required 97738.4000 (best 97728.4000 + min delta 10.0000).
- **Iter 11 (REVERT)** score 84210.8000 [[H010] 16-byte AoS cache-line TT (131k slots) + dirty-column skip (cprob=0.048)]: Composite score 84210.8000 below required 97738.4000 (best 97728.4000 + min delta 10.0000).
- **Iter 12 (REVERT)** score 140567.2000 [[H011] 16-byte AoS TT (262k slots) + dirty-col skip + deeper cprob=0.040]: Guardrail veto (runtime_under_5s); score delta 42838.8000 cannot override failed guardrails.

## Active Outer-Loop Patches

### val_mean_score (medium)
- Fault Units: policy.mjs
- Diagnosis: valMean=85022.8, maxTile=8192, reached1024=100%, reached2048=90%.
- Prescription: Evaluate post-move boards with snake-gradient corner weighting, monotonicity, empty-cell bonus, smoothness, and shallow expectimax within the 5s budget.
- Prompt Patch: Address val_mean_score: valMean=85022.8, maxTile=8192, reached1024=100%, reached2048=90%.. Action: Evaluate post-move boards with snake-gradient corner weighting, monotonicity, empty-cell bonus, smoothness, and shallow expectimax within the 5s budget..
