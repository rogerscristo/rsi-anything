# LESSONS — circle-packing-v2

- Template: `general`
- Iterations: 12
- Best Score: 2.6360 (iter 12)
- Min Improvement Delta: 0.000001
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 2.1667 | baseline | [H000] Naive 6x5 grid seed | - |
| 2 | OUTER_ESCALATE | 2.1667 | +0.0000 | [H001] Staggered hexagonal row layout with exact uniform radius | - |
| 3 | KEEP | 2.5339 | +0.3672 | [H002] Variable-radius contact-slack inflation with force relaxation | - |
| 4 | KEEP | 2.6357 | +0.1018 | [H003] Joint Augmented Lagrangian L-BFGS over (x, y, r) | - |
| 5 | KEEP | 2.6359 | +0.0002 | [H004] Multi-start structured + random ALM screening with tight Stage 2 polish and basin hopping | - |
| 6 | OUTER_ESCALATE | 2.6311 | -0.0048 | [H005] Zero-alloc ring-buffer ALM + Voronoi greedy seeds + ruin-and-recreate | - |
| 7 | KEEP | 2.6360 | +0.0001 | [H006] Exact Active-Set Nullspace Projected-Gradient Polish + pruned structured ALM | - |
| 8 | KEEP | 2.6360 | +0.0000 | [H007] Center-weighted radial radius prior + sinusoidal row-density warp + Active-Set polish | - |
| 9 | REVERT | 2.6360 | -0.0000 | [H008] Zero-alloc ring-buffer ALM + two-stage top-2 screening for runtime tie-break | - |
| 10 | KEEP | 2.6360 | +0.0000 | [H009] Symmetry-reduced seeds + zero-alloc ALM + flat-buffer Active-Set polish | - |
| 11 | REVERT | 2.6360 | -0.0000 | [H010] Sparse J*J^T assembly + Cholesky LL^T SPD solver in Active-Set polish | - |
| 12 | KEEP | 2.6360 | +0.0000 | [H011] Sparse J*J^T + Cholesky LL^T polish with H009 ALM schedule | - |

## Kept Mutations

### Iter 1 (BASELINE, score 2.1667) — [H000] Naive 6x5 grid seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 2.1667 with all guardrails passing.

### Iter 3 (KEEP, score 2.5339) — [H002] Variable-radius contact-slack inflation with force relaxation
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.1667 to 2.5339 (delta +0.3672 >= min delta 0.0000).

### Iter 4 (KEEP, score 2.6357) — [H003] Joint Augmented Lagrangian L-BFGS over (x, y, r)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.5339 to 2.6357 (delta +0.1018 >= min delta 0.0000).

### Iter 5 (KEEP, score 2.6359) — [H004] Multi-start structured + random ALM screening with tight Stage 2 polish and basin hopping
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.6357 to 2.6359 (delta +0.0002 >= min delta 0.0000).

### Iter 7 (KEEP, score 2.6360) — [H006] Exact Active-Set Nullspace Projected-Gradient Polish + pruned structured ALM
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.6359 to 2.6360 (delta +0.0001 >= min delta 0.0000).

### Iter 8 (KEEP, score 2.6360) — [H007] Center-weighted radial radius prior + sinusoidal row-density warp + Active-Set polish
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.6360 to 2.6360 (delta +0.0000 >= min delta 0.0000).

### Iter 10 (KEEP, score 2.6360) — [H009] Symmetry-reduced seeds + zero-alloc ALM + flat-buffer Active-Set polish
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "runtime_ms" (min): 621.4300 -> 341.8800 (delta -279.5500) with composite score 2.6360 (best 2.6360).

### Iter 12 (KEEP, score 2.6360) — [H011] Sparse J*J^T + Cholesky LL^T polish with H009 ALM schedule
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "runtime_ms" (min): 341.8800 -> 159.4100 (delta -182.4700) with composite score 2.6360 (best 2.6360).

## Reverted & Escalated Experiments

- **Iter 2 (OUTER_ESCALATE)** score 2.1667 [[H001] Staggered hexagonal row layout with exact uniform radius]: Composite score 2.1667 did not beat 2.1667; top bottleneck "sum_radii" requires OUTER_LOOP_GENERATION.
- **Iter 6 (OUTER_ESCALATE)** score 2.6311 [[H005] Zero-alloc ring-buffer ALM + Voronoi greedy seeds + ruin-and-recreate]: Composite score 2.6311 did not beat 2.6359; top bottleneck "sum_radii" requires OUTER_LOOP_GENERATION.
- **Iter 9 (REVERT)** score 2.6360 [[H008] Zero-alloc ring-buffer ALM + two-stage top-2 screening for runtime tie-break]: Composite score 2.6360 below required 2.6360 (best 2.6360 + min delta 0.0000).
- **Iter 11 (REVERT)** score 2.6360 [[H010] Sparse J*J^T assembly + Cholesky LL^T SPD solver in Active-Set polish]: Composite score 2.6360 below required 2.6360 (best 2.6360 + min delta 0.0000).

## Active Outer-Loop Patches

### sum_radii (medium)
- Fault Units: solution.mjs
- Diagnosis: sum_radii=2.631074 trails reference SOTA (~2.635) by 0.003926.
- Prescription: Replace uniform grid with variable-radius packing, hexagonal seeding, force-directed relaxation, SLSQP/gradient ascent, or simulated annealing with exact feasibility projection.
- Prompt Patch: Address sum_radii: sum_radii=2.631074 trails reference SOTA (~2.635) by 0.003926.. Action: Replace uniform grid with variable-radius packing, hexagonal seeding, force-directed relaxation, SLSQP/gradient ascent, or simulated annealing with exact feasibility projection..
