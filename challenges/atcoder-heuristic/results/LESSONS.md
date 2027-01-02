# LESSONS — atcoder-heuristic

- Template: `general`
- Iterations: 11
- Best Score: 4583.0000 (iter 11)
- Min Improvement Delta: 1
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 1877.3000 | baseline | [H000] FIFO 1-at-a-time BFS seed | - |
| 2 | KEEP | 2776.5000 | +899.2000 | [H001] All-pairs BFS matrix + nearest-neighbor 1-at-a-time | - |
| 3 | KEEP | 3931.3000 | +1154.8000 | [H002] Key-cell BFS + capacity-3 opportunistic batched greedy | - |
| 4 | OUTER_ESCALATE | 3895.1000 | -36.2000 | [H003] Batched greedy with detour alignment and value/step density | - |
| 5 | OUTER_ESCALATE | 3472.3000 | -459.0000 | [H004] Best-insertion constructive capacity-3 PDP routing | - |
| 6 | KEEP | 4559.8000 | +628.5000 | [H005] Stage-bucketed beam search (width=128) with coalesced drops | - |
| 7 | REVERT | 4551.6000 | -8.2000 | [H006] Integer-keyed A*-guided beam search (width=256) | - |
| 8 | REVERT | 4559.8000 | +0.0000 | [H007] Beam search (width=128) + Simulated Annealing (12k iters) | - |
| 9 | KEEP | 4570.0000 | +10.2000 | [H008] Beam (width=128) + LNS ruin-and-recreate (400 iters, Shaw + swaps) | - |
| 10 | KEEP | 4578.7000 | +8.7000 | [H009] Wide beam (512) + zero-copy LNS (800 iters, T=120, k=2..5) | - |
| 11 | KEEP | 4583.0000 | +4.3000 | [H010] Beam (1024) + O(1) detour-pruned LNS (2500 iters, reheat) | - |

## Kept Mutations

### Iter 1 (BASELINE, score 1877.3000) — [H000] FIFO 1-at-a-time BFS seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 1877.3000 with all guardrails passing.

### Iter 2 (KEEP, score 2776.5000) — [H001] All-pairs BFS matrix + nearest-neighbor 1-at-a-time
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 1877.3000 to 2776.5000 (delta +899.2000 >= min delta 1.0000).

### Iter 3 (KEEP, score 3931.3000) — [H002] Key-cell BFS + capacity-3 opportunistic batched greedy
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2776.5000 to 3931.3000 (delta +1154.8000 >= min delta 1.0000).

### Iter 6 (KEEP, score 4559.8000) — [H005] Stage-bucketed beam search (width=128) with coalesced drops
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 3931.3000 to 4559.8000 (delta +628.5000 >= min delta 1.0000).

### Iter 9 (KEEP, score 4570.0000) — [H008] Beam (width=128) + LNS ruin-and-recreate (400 iters, Shaw + swaps)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 4559.8000 to 4570.0000 (delta +10.2000 >= min delta 1.0000).

### Iter 10 (KEEP, score 4578.7000) — [H009] Wide beam (512) + zero-copy LNS (800 iters, T=120, k=2..5)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 4570.0000 to 4578.7000 (delta +8.7000 >= min delta 1.0000).

### Iter 11 (KEEP, score 4583.0000) — [H010] Beam (1024) + O(1) detour-pruned LNS (2500 iters, reheat)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 4578.7000 to 4583.0000 (delta +4.3000 >= min delta 1.0000).

## Reverted & Escalated Experiments

- **Iter 4 (OUTER_ESCALATE)** score 3895.1000 [[H003] Batched greedy with detour alignment and value/step density]: Composite score 3895.1000 did not beat 3932.3000; top bottleneck "val_mean_score" requires OUTER_LOOP_GENERATION.
- **Iter 5 (OUTER_ESCALATE)** score 3472.3000 [[H004] Best-insertion constructive capacity-3 PDP routing]: Composite score 3472.3000 did not beat 3932.3000; top bottleneck "val_mean_score" requires OUTER_LOOP_GENERATION.
- **Iter 7 (REVERT)** score 4551.6000 [[H006] Integer-keyed A*-guided beam search (width=256)]: Composite score 4551.6000 below required 4560.8000 (best 4559.8000 + min delta 1.0000).
- **Iter 8 (REVERT)** score 4559.8000 [[H007] Beam search (width=128) + Simulated Annealing (12k iters)]: Composite score 4559.8000 below required 4560.8000 (best 4559.8000 + min delta 1.0000).

## Active Outer-Loop Patches

### val_mean_score (medium)
- Fault Units: solver.mjs
- Diagnosis: valMean=3472.3 delivering 88.3% of orders across 175.1 avg steps.
- Prescription: Precompute all-pairs BFS distances between key cells, batch up to capacity=3 parcels simultaneously, and optimize pickup/dropoff ordering via beam search, simulated annealing, or LNS.
- Prompt Patch: Address val_mean_score: valMean=3472.3 delivering 88.3% of orders across 175.1 avg steps.. Action: Precompute all-pairs BFS distances between key cells, batch up to capacity=3 parcels simultaneously, and optimize pickup/dropoff ordering via beam search, simulated annealing, or LNS..
