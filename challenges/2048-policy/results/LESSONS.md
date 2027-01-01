# LESSONS — 2048-policy-val

- Template: `general`
- Iterations: 11
- Best Score: 88301.6000 (iter 11)
- Min Improvement Delta: 10
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 2533.2000 | baseline | [H000] Fixed-priority baseline | - |
| 2 | KEEP | 4039.2000 | +1506.0000 | [H001] Greedy 1-ply merge score + empty cell bonus | - |
| 3 | OUTER_ESCALATE | 3498.8000 | -540.4000 | [H002] 1-ply snake-gradient corner weights + empty bonus | - |
| 4 | KEEP | 7077.2000 | +3038.0000 | [H003] 1-ply log2 monotonicity, smoothness, corner lock, merge potential | - |
| 5 | KEEP | 31556.0000 | +24478.8000 | [H004] Fast 16-bit lookup tables + 2-ply expectimax | - |
| 6 | KEEP | 60170.0000 | +28614.0000 | [H005] Adaptive 2-to-3-ply expectimax + negative-score loss fix | - |
| 7 | KEEP | 64933.2000 | +4763.2000 | [H006] Continuous cprob-pruned expectimax (cprob=0.015, maxDepth=2) | - |
| 8 | REVERT | 119536.0000 | +54602.8000 | [H007] Zero-GC flat TT + MAX_DEPTH=3, cprob=0.010 | runtime_under_5s |
| 9 | REVERT | 112820.0000 | +47886.8000 | [H008] Persistent cross-move zero-GC TT + MAX_DEPTH=3, cprob=0.024 | runtime_under_5s |
| 10 | REVERT | 96612.8000 | +31679.6000 | [H009] Hybrid 3-to-4-ply cprob expectimax + skip low-p4 + L2 TT | runtime_under_5s |
| 11 | KEEP | 88301.6000 | +23368.4000 | [H010] Speed-tuned hybrid 3-to-4-ply expectimax (empty<=3, cprob=0.045, L2 TT) | - |

## Kept Mutations

### Iter 1 (BASELINE, score 2533.2000) — [H000] Fixed-priority baseline
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 2533.2000 with all guardrails passing.

### Iter 2 (KEEP, score 4039.2000) — [H001] Greedy 1-ply merge score + empty cell bonus
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2533.2000 to 4039.2000 (delta +1506.0000 >= min delta 10.0000).

### Iter 4 (KEEP, score 7077.2000) — [H003] 1-ply log2 monotonicity, smoothness, corner lock, merge potential
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 4039.2000 to 7077.2000 (delta +3038.0000 >= min delta 10.0000).

### Iter 5 (KEEP, score 31556.0000) — [H004] Fast 16-bit lookup tables + 2-ply expectimax
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 7077.2000 to 31556.0000 (delta +24478.8000 >= min delta 10.0000).

### Iter 6 (KEEP, score 60170.0000) — [H005] Adaptive 2-to-3-ply expectimax + negative-score loss fix
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 31556.0000 to 60170.0000 (delta +28614.0000 >= min delta 10.0000).

### Iter 7 (KEEP, score 64933.2000) — [H006] Continuous cprob-pruned expectimax (cprob=0.015, maxDepth=2)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 60170.0000 to 64933.2000 (delta +4763.2000 >= min delta 10.0000).

### Iter 11 (KEEP, score 88301.6000) — [H010] Speed-tuned hybrid 3-to-4-ply expectimax (empty<=3, cprob=0.045, L2 TT)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 64933.2000 to 88301.6000 (delta +23368.4000 >= min delta 10.0000).

## Reverted & Escalated Experiments

- **Iter 3 (OUTER_ESCALATE)** score 3498.8000 [[H002] 1-ply snake-gradient corner weights + empty bonus]: Composite score 3498.8000 did not beat 4049.2000; top bottleneck "val_mean_score" requires OUTER_LOOP_GENERATION.
- **Iter 8 (REVERT)** score 119536.0000 [[H007] Zero-GC flat TT + MAX_DEPTH=3, cprob=0.010]: Guardrail veto (runtime_under_5s); score delta 54602.8000 cannot override failed guardrails.
- **Iter 9 (REVERT)** score 112820.0000 [[H008] Persistent cross-move zero-GC TT + MAX_DEPTH=3, cprob=0.024]: Guardrail veto (runtime_under_5s); score delta 47886.8000 cannot override failed guardrails.
- **Iter 10 (REVERT)** score 96612.8000 [[H009] Hybrid 3-to-4-ply cprob expectimax + skip low-p4 + L2 TT]: Guardrail veto (runtime_under_5s); score delta 31679.6000 cannot override failed guardrails.

## Active Outer-Loop Patches

### val_mean_score (medium)
- Fault Units: policy.mjs
- Diagnosis: valMean=60170.0, maxTile=8192, reached1024=100%, reached2048=80%.
- Prescription: Evaluate post-move boards with snake-gradient corner weighting, monotonicity, empty-cell bonus, smoothness, and shallow expectimax within the 5s budget.
- Prompt Patch: Address val_mean_score: valMean=60170.0, maxTile=8192, reached1024=100%, reached2048=80%.. Action: Evaluate post-move boards with snake-gradient corner weighting, monotonicity, empty-cell bonus, smoothness, and shallow expectimax within the 5s budget..
