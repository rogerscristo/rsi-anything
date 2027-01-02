# LESSONS — heilbronn-triangle

- Template: `general`
- Iterations: 13
- Best Score: 0.0358 (iter 12)
- Min Improvement Delta: 0.00001
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 0.0149 | baseline | [H000] Inscribed-circle baseline seed | - |
| 2 | OUTER_ESCALATE | 0.0118 | -0.0031 | [H001] Barycentric boundary+interior geometric template sweep | - |
| 3 | KEEP | 0.0196 | +0.0047 | [H002] Single-start soft-min (LSE) Adam gradient ascent in barycentric coords | - |
| 4 | KEEP | 0.0315 | +0.0119 | [H003] Single-start targeted Simulated Annealing on worst-triangle vertices | - |
| 5 | OUTER_ESCALATE | 0.0311 | -0.0005 | [H004] Multi-start LSE Adam (240 diverse starts + top-16 deep polish) | - |
| 6 | KEEP | 0.0323 | +0.0007 | [H005] Targeted SA + exact trust-region minimax SLP (barrier-Newton) polish | - |
| 7 | KEEP | 0.0331 | +0.0009 | [H006] Symmetry-constrained search (bilateral mirror + C3 orbits) + SLP polish | - |
| 8 | OUTER_ESCALATE | 0.0329 | -0.0002 | [H007] Multi-start inverse-power / log-area continuation (160 starts) + SLP polish | - |
| 9 | KEEP | 0.0357 | +0.0026 | [H008] Multi-start targeted SA funnel (40 diverse restarts) + top-14 SLP polish | - |
| 10 | OUTER_ESCALATE | 0.0345 | -0.0012 | [H009] 56-restart SA funnel + top-14 SLP + adaptive basin-hopping (3.85s guard) | - |
| 11 | OUTER_ESCALATE | 0.0335 | -0.0022 | [H010] Parallel Tempering (8-replica exchange SA, 4 epochs) + SLP polish | - |
| 12 | KEEP | 0.0358 | +0.0000 | [H011] H008 funnel + high-precision SLP + multi-mode basin-hopping kicks (3.95s guard) | - |
| 13 | OUTER_ESCALATE | 0.0358 | +0.0000 | [H012] Exact edge-locked reduced-space SLP (zero boundary barrier bias) + basin-hopping | - |

## Kept Mutations

### Iter 1 (BASELINE, score 0.0149) — [H000] Inscribed-circle baseline seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 0.0149 with all guardrails passing.

### Iter 3 (KEEP, score 0.0196) — [H002] Single-start soft-min (LSE) Adam gradient ascent in barycentric coords
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 0.0149 to 0.0196 (delta +0.0047 >= min delta 0.0000).

### Iter 4 (KEEP, score 0.0315) — [H003] Single-start targeted Simulated Annealing on worst-triangle vertices
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 0.0196 to 0.0315 (delta +0.0119 >= min delta 0.0000).

### Iter 6 (KEEP, score 0.0323) — [H005] Targeted SA + exact trust-region minimax SLP (barrier-Newton) polish
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 0.0315 to 0.0323 (delta +0.0007 >= min delta 0.0000).

### Iter 7 (KEEP, score 0.0331) — [H006] Symmetry-constrained search (bilateral mirror + C3 orbits) + SLP polish
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 0.0323 to 0.0331 (delta +0.0009 >= min delta 0.0000).

### Iter 9 (KEEP, score 0.0357) — [H008] Multi-start targeted SA funnel (40 diverse restarts) + top-14 SLP polish
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 0.0331 to 0.0357 (delta +0.0026 >= min delta 0.0000).

### Iter 12 (KEEP, score 0.0358) — [H011] H008 funnel + high-precision SLP + multi-mode basin-hopping kicks (3.95s guard)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 0.0357 to 0.0358 (delta +0.0000 >= min delta 0.0000).

## Reverted & Escalated Experiments

- **Iter 2 (OUTER_ESCALATE)** score 0.0118 [[H001] Barycentric boundary+interior geometric template sweep]: Composite score 0.0118 did not beat 0.0249; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.
- **Iter 5 (OUTER_ESCALATE)** score 0.0311 [[H004] Multi-start LSE Adam (240 diverse starts + top-16 deep polish)]: Composite score 0.0311 did not beat 0.0315; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.
- **Iter 8 (OUTER_ESCALATE)** score 0.0329 [[H007] Multi-start inverse-power / log-area continuation (160 starts) + SLP polish]: Composite score 0.0329 did not beat 0.0331; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.
- **Iter 10 (OUTER_ESCALATE)** score 0.0345 [[H009] 56-restart SA funnel + top-14 SLP + adaptive basin-hopping (3.85s guard)]: Composite score 0.0345 did not beat 0.0357; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.
- **Iter 11 (OUTER_ESCALATE)** score 0.0335 [[H010] Parallel Tempering (8-replica exchange SA, 4 epochs) + SLP polish]: Composite score 0.0335 did not beat 0.0357; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.
- **Iter 13 (OUTER_ESCALATE)** score 0.0358 [[H012] Exact edge-locked reduced-space SLP (zero boundary barrier bias) + basin-hopping]: Composite score 0.0358 did not beat 0.0358; top bottleneck "min_triangle_area" requires OUTER_LOOP_GENERATION.

## Active Outer-Loop Patches

### min_triangle_area (medium)
- Fault Units: solution.mjs
- Diagnosis: min_triangle_area=0.035762 (worst triple 5,7,10) trails reference SOTA (~0.0365) by 0.000738.
- Prescription: Use multi-start simulated annealing, smooth log-sum-exp/soft-min gradient ascent, or boundary-aware perturbation focusing on vertices of the smallest triangle(s).
- Prompt Patch: Address min_triangle_area: min_triangle_area=0.035762 (worst triple 5,7,10) trails reference SOTA (~0.0365) by 0.000738.. Action: Use multi-start simulated annealing, smooth log-sum-exp/soft-min gradient ascent, or boundary-aware perturbation focusing on vertices of the smallest triangle(s)..
