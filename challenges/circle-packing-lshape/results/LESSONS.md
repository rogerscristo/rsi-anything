# LESSONS — exp-lshape-gemini

- Template: `general`
- Iterations: 8
- Best Score: 2.2678 (iter 7)
- Min Improvement Delta: 0.000001
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 1.8571 | baseline | naive uniform grid seed | - |
| 2 | KEEP | 2.0185 | +0.1613 | H001: greedy max-clearance + relax/inflate | - |
| 3 | KEEP | 2.2622 | +0.2437 | H002: multi-start balanced penalty continuation | - |
| 4 | OUTER_ESCALATE | 2.2612 | -0.0010 | H003: PHR-ALM + L-BFGS quasi-Newton | - |
| 5 | KEEP | 2.2633 | +0.0011 | H004: equal-radius-first + PHR-ALM L-BFGS | - |
| 6 | KEEP | 2.2671 | +0.0038 | H005: L-arm seeds + Jensen split/teleport ILS | - |
| 7 | KEEP | 2.2678 | +0.0006 | H006: sqrt PHR-ALM + symmetry + Metropolis ILS | - |
| 8 | OUTER_ESCALATE | 0.0000 | -2.2678 | H007: p-norm anneal + dual-manifold symmetric ILS | exact_count_26, finite_positive_radii, inside_lshape_domain, outside_pillar_obstacle, zero_overlap, runtime_under_5s |

## Kept Mutations

### Iter 1 (BASELINE, score 1.8571) — naive uniform grid seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 1.8571 with all guardrails passing.

### Iter 2 (KEEP, score 2.0185) — H001: greedy max-clearance + relax/inflate
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 1.8571 to 2.0185 (delta +0.1613 >= min delta 0.0000).

### Iter 3 (KEEP, score 2.2622) — H002: multi-start balanced penalty continuation
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.0185 to 2.2622 (delta +0.2437 >= min delta 0.0000).

### Iter 5 (KEEP, score 2.2633) — H004: equal-radius-first + PHR-ALM L-BFGS
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.2622 to 2.2633 (delta +0.0011 >= min delta 0.0000).

### Iter 6 (KEEP, score 2.2671) — H005: L-arm seeds + Jensen split/teleport ILS
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.2633 to 2.2671 (delta +0.0038 >= min delta 0.0000).

### Iter 7 (KEEP, score 2.2678) — H006: sqrt PHR-ALM + symmetry + Metropolis ILS
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 2.2671 to 2.2678 (delta +0.0006 >= min delta 0.0000).

## Reverted & Escalated Experiments

- **Iter 4 (OUTER_ESCALATE)** score 2.2612 [H003: PHR-ALM + L-BFGS quasi-Newton]: Composite score 2.2612 did not beat 2.2622; top bottleneck "sum_radii" requires OUTER_LOOP_GENERATION.
- **Iter 8 (OUTER_ESCALATE)** score 0.0000 [H007: p-norm anneal + dual-manifold symmetric ILS]: Guardrail veto (exact_count_26, finite_positive_radii, inside_lshape_domain, outside_pillar_obstacle, zero_overlap, runtime_under_5s); top bottleneck "zero_overlap" requires OUTER_LOOP_GENERATION.

## Active Outer-Loop Patches

### zero_overlap (critical)
- Fault Units: solution.mjs
- Diagnosis: 0 circle pair(s) overlap beyond tolerance 1e-9.
- Prescription: Shrink overlapping radii or add projection/relaxation steps enforcing hypot(dx, dy) >= r1 + r2.
- Prompt Patch: Address zero_overlap: 0 circle pair(s) overlap beyond tolerance 1e-9.. Action: Shrink overlapping radii or add projection/relaxation steps enforcing hypot(dx, dy) >= r1 + r2..

### inside_lshape_domain (critical)
- Fault Units: solution.mjs
- Diagnosis: 0 circle(s) violate L-shape domain bounds or cut into the notch (0.55, 1] x (0.55, 1].
- Prescription: Enforce outer bounds [r, 1-r], keep centers out of (0.55, 1] x (0.55, 1], and enforce hypot(max(0, 0.55-x), max(0, 0.55-y)) >= r.
- Prompt Patch: Address inside_lshape_domain: 0 circle(s) violate L-shape domain bounds or cut into the notch (0.55, 1] x (0.55, 1].. Action: Enforce outer bounds [r, 1-r], keep centers out of (0.55, 1] x (0.55, 1], and enforce hypot(max(0, 0.55-x), max(0, 0.55-y)) >= r..

### outside_pillar_obstacle (critical)
- Fault Units: solution.mjs
- Diagnosis: 0 circle(s) intersect the forbidden pillar at (0.28, 0.28), r=0.11.
- Prescription: Cap r <= hypot(x - 0.28, y - 0.28) - 0.11 and repel centers away from (0.28, 0.28).
- Prompt Patch: Address outside_pillar_obstacle: 0 circle(s) intersect the forbidden pillar at (0.28, 0.28), r=0.11.. Action: Cap r <= hypot(x - 0.28, y - 0.28) - 0.11 and repel centers away from (0.28, 0.28)..
