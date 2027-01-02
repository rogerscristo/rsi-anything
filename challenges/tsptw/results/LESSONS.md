# LESSONS — tsptw

- Template: `general`
- Iterations: 11
- Best Score: 18.5030 (iter 7)
- Min Improvement Delta: 0.01
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 12.1882 | baseline | [H000] Earliest-deadline-first baseline seed | - |
| 2 | OUTER_ESCALATE | 15.1806 | +2.9924 | [H001] Cheapest feasible insertion constructive heuristic | zero_missed_windows |
| 3 | KEEP | 17.4741 | +5.2859 | [H002] EDF start with strict feasible 2-opt local search | - |
| 4 | KEEP | 17.8425 | +0.3684 | [H003] EDF start with full VND (2-opt, Or-opt 1..3, swap) | - |
| 5 | KEEP | 18.3999 | +0.5574 | [H004] Multi-start deterministic constructions (sorted, regret-2, nearest-feasible) + VND | - |
| 6 | KEEP | 18.4619 | +0.0620 | [H005] Ruin-and-recreate ILS (random/worst/Shaw destroy + regret/cheapest repair) + VND | - |
| 7 | KEEP | 18.5030 | +0.0411 | [H006] Penalized Simulated Annealing allowing infeasible bridges + VND | - |
| 8 | REVERT | 18.5030 | +0.0000 | [H007] Precedence-constrained beam search (widths 1500-2500) + VND | - |
| 9 | REVERT | 18.5030 | +0.0000 | [H008] Exact precedence-constrained DFS branch-and-bound | - |
| 10 | REVERT | 18.5030 | +0.0000 | [H009] Exact precedence-constrained Held-Karp DP with Pareto (dist, time) dominance | - |
| 11 | REVERT | 18.5030 | +0.0000 | [H010] Ablation: exact Held-Karp DP without precedence pruning | runtime_under_5s |

## Kept Mutations

### Iter 1 (BASELINE, score 12.1882) — [H000] Earliest-deadline-first baseline seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 12.1882 with all guardrails passing.

### Iter 3 (KEEP, score 17.4741) — [H002] EDF start with strict feasible 2-opt local search
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 12.1882 to 17.4741 (delta +5.2859 >= min delta 0.0100).

### Iter 4 (KEEP, score 17.8425) — [H003] EDF start with full VND (2-opt, Or-opt 1..3, swap)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 17.4741 to 17.8425 (delta +0.3684 >= min delta 0.0100).

### Iter 5 (KEEP, score 18.3999) — [H004] Multi-start deterministic constructions (sorted, regret-2, nearest-feasible) + VND
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 17.8425 to 18.3999 (delta +0.5574 >= min delta 0.0100).

### Iter 6 (KEEP, score 18.4619) — [H005] Ruin-and-recreate ILS (random/worst/Shaw destroy + regret/cheapest repair) + VND
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 18.3999 to 18.4619 (delta +0.0620 >= min delta 0.0100).

### Iter 7 (KEEP, score 18.5030) — [H006] Penalized Simulated Annealing allowing infeasible bridges + VND
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 18.4619 to 18.5030 (delta +0.0411 >= min delta 0.0100).

## Reverted & Escalated Experiments

- **Iter 2 (OUTER_ESCALATE)** score 15.1806 [[H001] Cheapest feasible insertion constructive heuristic]: Guardrail veto (zero_missed_windows); top bottleneck "zero_missed_windows" requires OUTER_LOOP_GENERATION.
- **Iter 8 (REVERT)** score 18.5030 [[H007] Precedence-constrained beam search (widths 1500-2500) + VND]: Composite score 18.5030 below required 18.5130 (best 18.5030 + min delta 0.0100).
- **Iter 9 (REVERT)** score 18.5030 [[H008] Exact precedence-constrained DFS branch-and-bound]: Composite score 18.5030 below required 18.5130 (best 18.5030 + min delta 0.0100).
- **Iter 10 (REVERT)** score 18.5030 [[H009] Exact precedence-constrained Held-Karp DP with Pareto (dist, time) dominance]: Composite score 18.5030 below required 18.5130 (best 18.5030 + min delta 0.0100).
- **Iter 11 (REVERT)** score 18.5030 [[H010] Ablation: exact Held-Karp DP without precedence pruning]: Guardrail veto (runtime_under_5s); score delta 0.0000 cannot override failed guardrails.

## Active Outer-Loop Patches

### mean_val_distance (medium)
- Fault Units: solver.mjs
- Diagnosis: mean_val_distance=560.46 (efficiency=17.8425) has substantial room to cut travel distance while keeping zero missed windows.
- Prescription: Combine cheapest feasible insertion with time-window-aware 2-opt/Or-opt, relocate moves, simulated annealing, or ALNS/LNS.
- Prompt Patch: Address mean_val_distance: mean_val_distance=560.46 (efficiency=17.8425) has substantial room to cut travel distance while keeping zero missed windows.. Action: Combine cheapest feasible insertion with time-window-aware 2-opt/Or-opt, relocate moves, simulated annealing, or ALNS/LNS..
