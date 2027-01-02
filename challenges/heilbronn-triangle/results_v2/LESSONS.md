# LESSONS — heilbronn-frontier

- Template: `general`
- Iterations: 12
- Best Score: 0.0365 (iter 12)
- Min Improvement Delta: 0.000001
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 0.0149 | baseline | [H000] Inscribed-circle baseline seed | - |
| 2 | KEEP | 0.0290 | +0.0141 | [H001] Fast flat-array barycentric SA (free topology) | - |
| 3 | KEEP | 0.0345 | +0.0055 | [H002] D1 bilateral mirror symmetry orbits (11 DOF) | - |
| 4 | OUTER_ESCALATE | 0.0297 | -0.0048 | [H003] 5-boundary/6-interior reduced-space SA + minimax SLP | - |
| 5 | OUTER_ESCALATE | 0.0000 | -0.0345 | [H004] 7-boundary/4-interior reduced-space SA + minimax SLP | - |
| 6 | OUTER_ESCALATE | 0.0312 | -0.0034 | [H005] 6-boundary/5-interior (2-2-2) 16-DOF SA + exact SLP | - |
| 7 | KEEP | 0.0365 | +0.0020 | [H006] D1 mirror exact SLP + symmetry-breaking free SLP | - |
| 8 | OUTER_ESCALATE | 0.0342 | -0.0024 | [H007] Pigeonhole-legal 5-bnd/6-int (2-2-1, apex+2-1-1) SLP | - |
| 9 | OUTER_ESCALATE | 0.0329 | -0.0036 | [H008] Asymmetric 2-2-2 (90 restarts, 16-DOF SLP, basin hopping) | - |
| 10 | KEEP | 0.0365 | +0.0000 | [H009] Ultra-precision KKT SLP + symmetry-breaking verification | - |
| 11 | OUTER_ESCALATE | 0.0345 | -0.0020 | [H010] Zero-GC lean D1-mirror SA + top-5 exact KKT SLP | - |
| 12 | KEEP | 0.0365 | +0.0000 | [H011] Zero-GC D1-mirror SA + IEEE-754 exact KKT SLP | - |

## Kept Mutations

### Iter 1 (BASELINE, score 0.0149) — [H000] Inscribed-circle baseline seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 0.0149 with all guardrails passing.

### Iter 2 (KEEP, score 0.0290) — [H001] Fast flat-array barycentric SA (free topology)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 0.0149 to 0.0290 (delta +0.0141 >= min delta 0.0000).

### Iter 3 (KEEP, score 0.0345) — [H002] D1 bilateral mirror symmetry orbits (11 DOF)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 0.0290 to 0.0345 (delta +0.0055 >= min delta 0.0000).

### Iter 7 (KEEP, score 0.0365) — [H006] D1 mirror exact SLP + symmetry-breaking free SLP
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 0.0345 to 0.0365 (delta +0.0020 >= min delta 0.0000).

### Iter 10 (KEEP, score 0.0365) — [H009] Ultra-precision KKT SLP + symmetry-breaking verification
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "runtime_ms" (min): 463.5900 -> 256.8600 (delta -206.7300) with composite score 0.0365 (best 0.0365).

### Iter 12 (KEEP, score 0.0365) — [H011] Zero-GC D1-mirror SA + IEEE-754 exact KKT SLP
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "runtime_ms" (min): 256.8600 -> 178.1100 (delta -78.7500) with composite score 0.0365 (best 0.0365).

## Reverted & Escalated Experiments

- **Iter 4 (OUTER_ESCALATE)** score 0.0297 [[H003] 5-boundary/6-interior reduced-space SA + minimax SLP]: Composite score 0.0297 did not beat 0.0345; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.
- **Iter 5 (OUTER_ESCALATE)** score 0.0000 [[H004] 7-boundary/4-interior reduced-space SA + minimax SLP]: Composite score 0.0000 did not beat 0.0345; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.
- **Iter 6 (OUTER_ESCALATE)** score 0.0312 [[H005] 6-boundary/5-interior (2-2-2) 16-DOF SA + exact SLP]: Composite score 0.0312 did not beat 0.0345; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.
- **Iter 8 (OUTER_ESCALATE)** score 0.0342 [[H007] Pigeonhole-legal 5-bnd/6-int (2-2-1, apex+2-1-1) SLP]: Composite score 0.0342 did not beat 0.0365; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.
- **Iter 9 (OUTER_ESCALATE)** score 0.0329 [[H008] Asymmetric 2-2-2 (90 restarts, 16-DOF SLP, basin hopping)]: Composite score 0.0329 did not beat 0.0365; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.
- **Iter 11 (OUTER_ESCALATE)** score 0.0345 [[H010] Zero-GC lean D1-mirror SA + top-5 exact KKT SLP]: Composite score 0.0345 did not beat 0.0365; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.

## Active Outer-Loop Patches

### min_triangle_area (medium)
- Fault Units: solution.mjs
- Diagnosis: min_triangle_area=0.034491 (worst triple 0,5,10) trails reference SOTA (~0.0365) by 0.002009.
- Prescription: Use multi-start simulated annealing, smooth log-sum-exp/soft-min gradient ascent, or boundary-aware perturbation focusing on vertices of the smallest triangle(s).
- Prompt Patch: Address min_triangle_area: min_triangle_area=0.034491 (worst triple 0,5,10) trails reference SOTA (~0.0365) by 0.002009.. Action: Use multi-start simulated annealing, smooth log-sum-exp/soft-min gradient ascent, or boundary-aware perturbation focusing on vertices of the smallest triangle(s)..
