# LESSONS — circle-packing-n26

- Template: `general`
- Iterations: 10
- Best Score: 2.6360 (iter 8)
- Min Improvement Delta: 0.0001
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 2.1667 | baseline | [H000] Naive 6x5 grid seed | - |
| 2 | KEEP | 2.3636 | +0.1970 | [H001] Staggered hexagonal lattice search (uniform radius) | - |
| 3 | KEEP | 2.5344 | +0.1708 | [H002] Variable-radius greedy contact inflation on hex and 5x5+1 seeds | - |
| 4 | OUTER_ESCALATE | 2.4126 | -0.1218 | [H003] Force-directed repulsion with simultaneous radius inflation | - |
| 5 | KEEP | 2.6274 | +0.0930 | [H004] Quadratic-penalty Adam continuation on sum(r_i) | - |
| 6 | OUTER_ESCALATE | 2.6105 | -0.0169 | [H005] L-BFGS with Armijo backtracking on penalty continuation | - |
| 7 | KEEP | 2.6277 | +0.0003 | [H006] Augmented Lagrangian (ALM) with Adam warm-start and L-BFGS inner solver | - |
| 8 | KEEP | 2.6360 | +0.0083 | [H007] Two-phase funnel: fast multi-start Adam + ALM/L-BFGS + exact LP Newton solver | - |
| 9 | REVERT | 2.6360 | +0.0000 | [H008] Basin-deduplicated funnel + cavity-relocation basin-hopping + high-precision LP | - |
| 10 | OUTER_ESCALATE | 2.6330 | -0.0029 | [H009] Sunflower + heterogeneous multi-seed sweep + tightened LP barrier (5e-12) | - |

## Kept Mutations

### Iter 1 (BASELINE, score 2.1667) — [H000] Naive 6x5 grid seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 2.1667 with all guardrails passing.

### Iter 2 (KEEP, score 2.3636) — [H001] Staggered hexagonal lattice search (uniform radius)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.1667 to 2.3636 (delta +0.1970 >= min delta 0.0001).

### Iter 3 (KEEP, score 2.5344) — [H002] Variable-radius greedy contact inflation on hex and 5x5+1 seeds
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.3636 to 2.5344 (delta +0.1708 >= min delta 0.0001).

### Iter 5 (KEEP, score 2.6274) — [H004] Quadratic-penalty Adam continuation on sum(r_i)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.5344 to 2.6274 (delta +0.0930 >= min delta 0.0001).

### Iter 7 (KEEP, score 2.6277) — [H006] Augmented Lagrangian (ALM) with Adam warm-start and L-BFGS inner solver
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.6274 to 2.6277 (delta +0.0003 >= min delta 0.0001).

### Iter 8 (KEEP, score 2.6360) — [H007] Two-phase funnel: fast multi-start Adam + ALM/L-BFGS + exact LP Newton solver
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.6277 to 2.6360 (delta +0.0083 >= min delta 0.0001).

## Reverted & Escalated Experiments

- **Iter 4 (OUTER_ESCALATE)** score 2.4126 [[H003] Force-directed repulsion with simultaneous radius inflation]: Composite score 2.4126 did not beat 2.5345; top bottleneck "sum_radii" requires OUTER_LOOP_GENERATION.
- **Iter 6 (OUTER_ESCALATE)** score 2.6105 [[H005] L-BFGS with Armijo backtracking on penalty continuation]: Composite score 2.6105 did not beat 2.6275; top bottleneck "sum_radii" requires OUTER_LOOP_GENERATION.
- **Iter 9 (REVERT)** score 2.6360 [[H008] Basin-deduplicated funnel + cavity-relocation basin-hopping + high-precision LP]: Composite score 2.6360 below required 2.6361 (best 2.6360 + min delta 0.0001).
- **Iter 10 (OUTER_ESCALATE)** score 2.6330 [[H009] Sunflower + heterogeneous multi-seed sweep + tightened LP barrier (5e-12)]: Composite score 2.6330 did not beat 2.6361; top bottleneck "sum_radii" requires OUTER_LOOP_GENERATION.

## Active Outer-Loop Patches

### sum_radii (medium)
- Fault Units: solution.mjs
- Diagnosis: sum_radii=2.633035 trails reference SOTA (~2.635) by 0.001965.
- Prescription: Replace uniform grid with variable-radius packing, hexagonal seeding, force-directed relaxation, SLSQP/gradient ascent, or simulated annealing with exact feasibility projection.
- Prompt Patch: Address sum_radii: sum_radii=2.633035 trails reference SOTA (~2.635) by 0.001965.. Action: Replace uniform grid with variable-radius packing, hexagonal seeding, force-directed relaxation, SLSQP/gradient ascent, or simulated annealing with exact feasibility projection..
