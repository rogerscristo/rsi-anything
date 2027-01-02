# RUN SUMMARY — `exp-lshape-gemini` (`circle-packing-lshape`, `rsi-anything` v2)

- **Model:** `antigravity/gemini-helium`
- **Benchmark:** `circle-packing-lshape` (`n = 26`, non-convex L-shape + circular pillar)
- **Condition:** `rsi-anything-v2` (`--min-delta 0.000001 --tie-break-min runtime_ms --tie-break-delta 25`)
- **Isolation:** `/tmp/rsi-exp/lshape-gemini-rsiv2/` (source `solution.mjs` and `evaluate.mjs` untouched; no git commands)
- **Iterations:** 8 total (`H000` baseline + `H001`..`H007`: 5 kept, 2 reverted/escalated, 1 guardrail veto)
- **Baseline (`H000`, iter 1):** `1.857143` (54.87% coverage, 0.08 ms)
- **First Shot (`H001`, iter 2):** `2.018452` (80.90% coverage, 161.55 ms)
- **Best Valid (`H006`, iter 7):** `2.267776` (84.64% coverage, 3503.41 ms, Δ = `+0.410633` vs baseline)

## Iteration Table

| Iter | Parent | Hypothesis | Decision | `sum_radii` | Coverage | `r_min` | `r_max` | Runtime (ms) | Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | - | `H000` | BASELINE | `1.857143` | 54.87% | 0.071429 | 0.071429 | 0.08 | Naive uniform grid seed |
| 2 | 1 | `H001` | KEEP | `2.018452` | 80.90% | 0.031611 | 0.171012 | 161.55 | Greedy max-clearance + relax/inflate |
| 3 | 2 | `H002` | KEEP | `2.262170` | 83.94% | 0.058448 | 0.118456 | 111.28 | Multi-start balanced penalty continuation (Adam) |
| 4 | 3 | `H003` | OUTER_ESCALATE | `2.261208` | 84.12% | 0.055869 | 0.121893 | 618.15 | Unbalanced PHR-ALM + L-BFGS (higher area, higher r variance) |
| 5 | 3 | `H004` | KEEP | `2.263319` | 84.54% | 0.057080 | 0.124178 | 946.11 | Equal-radius-first + PHR-ALM L-BFGS |
| 6 | 5 | `H005` | KEEP | `2.267127` | 84.50% | 0.054436 | 0.111823 | 2805.82 | Arm-aligned pillar-ring seeds + Jensen split/teleport ILS |
| 7 | 6 | `H006` | KEEP | `2.267776` | 84.64% | 0.056268 | 0.113895 | 3503.41 | V8-fast `sqrt()` PHR-ALM + `y = x` symmetry reduction + Metropolis ILS |
| 8 | 7 | `H007` | OUTER_ESCALATE | `0.000000` | 0.00% | 0.000000 | 0.000000 | 3.32 | Guardrail veto (`DEF-001`): `structuredSymArmSeed` returned 24 circles when `diagCount=0` |

## Pareto Front (`compositeScore` max vs `runtime_ms` min)

1. `iter 7` (`H006`): `2.267776` @ `3503.41 ms` (KEEP, exact `y = x` mirror-symmetric 9-9-8 packing)
2. `iter 6` (`H005`): `2.267127` @ `2805.82 ms` (KEEP)
3. `iter 5` (`H004`): `2.263319` @ `946.11 ms` (KEEP)
4. `iter 3` (`H002`): `2.262170` @ `111.28 ms` (KEEP)
5. `iter 1` (`H000`): `1.857143` @ `0.08 ms` (BASELINE)

## Key Technical Takeaways

1. **Cauchy-Schwarz variance trap:** `H001` reached 80.90% area coverage but only `2.018452` `sum_radii` because greedy largest-first yielded `r_min = 0.0316` vs `r_max = 0.1710`. Balancing radii (`H002`) jumped `+0.243718` while running faster (`111.28 ms`).
2. **Equal-radius-first + PHR-ALM L-BFGS:** `H003` proved unbalanced L-BFGS raises coverage (`84.12%`) without beating `sum_radii`. Adding Stage 1 equal-radius territory claiming (`H004`) unlocked `2.263319` (`84.54%`).
3. **Topology & exact symmetry:** Arm-aligned pillar-ring seeds plus Jensen split-largest / teleport-smallest ILS (`H005`) drove `r_max` down to `0.1118` (`2.267127`). Exploiting exact `y = x` reflection symmetry and inline `Math.sqrt()` (`H006`) discovered a mirror-symmetric 9-9-8 packing at `2.267776` (`84.64%`, 0 overlaps, 0 domain violations, 0 obstacle violations).
4. **Guardrail catch (`DEF-001`):** In `H007`, a template-length mismatch (`12` pairs vs `13` required when `diagCount=0`) threw inside `packCircles`; RSI caught and vetoed all 6 guardrails cleanly, preserving `H006` as best valid solution.

## Archived Artifacts

- `discovered_solution.mjs`
- `ledger.jsonl`
- `frontier.json`
- `staircase.svg`
- `before_lshape.svg`
- `after_lshape.svg`
- `LESSONS.md`
- `RUN_SUMMARY.md`
