# LESSONS — tsptw-frontier

- Template: `general`
- Iterations: 10
- Best Score: 18.5030 (iter 8)
- Min Improvement Delta: 0.01
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 12.1882 | baseline | [H000] EDF baseline seed | - |
| 2 | KEEP | 16.0347 | +3.8465 | [H001] Cheapest feasible insertion — Insert customers sorted by deadline at minimum-delta feasible slot with EDF fallback. | - |
| 3 | KEEP | 18.0593 | +2.0246 | [H002] Insertion + VND local search — Add time-window-aware relocate, swap, 2-opt, and Or-opt-2/3 VND on top of cheapest feasible insertion. | - |
| 4 | KEEP | 18.4460 | +0.3867 | [H003] Deterministic ILS (60 iters) — Escape VND local minima via deterministic ruin-and-recreate perturbations followed by cheapest feasible insertion and VND. | - |
| 5 | KEEP | 18.5030 | +0.0570 | [H004] Exact precedence-pruned Held-Karp DP — Use forced time-window precedences (50-66% pairs) with exact (distance, arrivalTime) Pareto dominance labels per (mask, last) state to find the proven global optimum. | - |
| 6 | KEEP | 18.5030 | +0.0000 | [H005] Exact DP + window tightening & reachability — Iteratively tighten earliest/latest windows along forced precedences and prune labels that cannot reach all unvisited customers before their tightened deadlines. | - |
| 7 | REVERT | 18.5030 | +0.0000 | [H006] Exact DP + UB & min-out/min-in LB — Add fast cheapest-insertion+relocate upper bound and admissible precedence-aware min-out/min-in lower bounds to prune suboptimal DP states. | - |
| 8 | KEEP | 18.5030 | +0.0000 | [H007] Zero-alloc typed-array exact DP — Replace JS Map and dynamic arrays with preallocated typed-array arenas, epoch-stamped open-addressed hash table, intrusive linked-list Pareto buckets, and feasible outMask. | - |
| 9 | REVERT | 18.5030 | +0.0000 | [H008] Reusable workspace + inlined DP + reachability — Reuse all module-level typed arrays, inline open-addressed Pareto insertion without closures, and prune dead labels via earliest-deadline unvisited reachability. | - |
| 10 | REVERT | 18.5030 | +0.0000 | [H009] Reusable workspace exact DP (no reachability loop) — Keep H008 reusable module-level typed arrays and inlined Pareto insertion while dropping the inner O(n) reachability check that regressed H008. | - |

## Kept Mutations

### Iter 1 (BASELINE, score 12.1882) — [H000] EDF baseline seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 12.1882 with all guardrails passing.

### Iter 2 (KEEP, score 16.0347) — [H001] Cheapest feasible insertion — Insert customers sorted by deadline at minimum-delta feasible slot with EDF fallback.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 12.1882 to 16.0347 (delta +3.8465 >= min delta 0.0100).

### Iter 3 (KEEP, score 18.0593) — [H002] Insertion + VND local search — Add time-window-aware relocate, swap, 2-opt, and Or-opt-2/3 VND on top of cheapest feasible insertion.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 16.0347 to 18.0593 (delta +2.0246 >= min delta 0.0100).

### Iter 4 (KEEP, score 18.4460) — [H003] Deterministic ILS (60 iters) — Escape VND local minima via deterministic ruin-and-recreate perturbations followed by cheapest feasible insertion and VND.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 18.0593 to 18.4460 (delta +0.3867 >= min delta 0.0100).

### Iter 5 (KEEP, score 18.5030) — [H004] Exact precedence-pruned Held-Karp DP — Use forced time-window precedences (50-66% pairs) with exact (distance, arrivalTime) Pareto dominance labels per (mask, last) state to find the proven global optimum.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 18.4460 to 18.5030 (delta +0.0570 >= min delta 0.0100).

### Iter 6 (KEEP, score 18.5030) — [H005] Exact DP + window tightening & reachability — Iteratively tighten earliest/latest windows along forced precedences and prune labels that cannot reach all unvisited customers before their tightened deadlines.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "runtime_ms" (min): 19.1500 -> 14.2200 (delta -4.9300) with composite score 18.5030 (best 18.5030).

### Iter 8 (KEEP, score 18.5030) — [H007] Zero-alloc typed-array exact DP — Replace JS Map and dynamic arrays with preallocated typed-array arenas, epoch-stamped open-addressed hash table, intrusive linked-list Pareto buckets, and feasible outMask.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "runtime_ms" (min): 14.2200 -> 9.0500 (delta -5.1700) with composite score 18.5030 (best 18.5030).

## Reverted & Escalated Experiments

- **Iter 7 (REVERT)** score 18.5030 [[H006] Exact DP + UB & min-out/min-in LB — Add fast cheapest-insertion+relocate upper bound and admissible precedence-aware min-out/min-in lower bounds to prune suboptimal DP states.]: Composite score 18.5030 below required 18.5130 (best 18.5030 + min delta 0.0100).
- **Iter 9 (REVERT)** score 18.5030 [[H008] Reusable workspace + inlined DP + reachability — Reuse all module-level typed arrays, inline open-addressed Pareto insertion without closures, and prune dead labels via earliest-deadline unvisited reachability.]: Composite score 18.5030 below required 18.5130 (best 18.5030 + min delta 0.0100).
- **Iter 10 (REVERT)** score 18.5030 [[H009] Reusable workspace exact DP (no reachability loop) — Keep H008 reusable module-level typed arrays and inlined Pareto insertion while dropping the inner O(n) reachability check that regressed H008.]: Composite score 18.5030 below required 18.5130 (best 18.5030 + min delta 0.0100).

## Active Outer-Loop Patches

### mean_val_distance (medium)
- Fault Units: solver.mjs
- Diagnosis: mean_val_distance=553.73 (efficiency=18.0593) has substantial room to cut travel distance while keeping zero missed windows.
- Prescription: Combine cheapest feasible insertion with time-window-aware 2-opt/Or-opt, relocate moves, simulated annealing, or ALNS/LNS.
- Prompt Patch: Address mean_val_distance: mean_val_distance=553.73 (efficiency=18.0593) has substantial room to cut travel distance while keeping zero missed windows.. Action: Combine cheapest feasible insertion with time-window-aware 2-opt/Or-opt, relocate moves, simulated annealing, or ALNS/LNS..
