# Heilbronn Triangle — Agent Playbook

You are optimizing point placement in `solution.mjs` to place `n = 11` points inside the unit-area equilateral triangle, maximizing the **minimum triangle area** formed by any 3 of the 11 points (`165` triples total).

- **Triangle vertices**: `(0, 0)`, `(b, 0)`, `(b/2, h)` where `b = sqrt(4 / sqrt(3)) ≈ 1.519671` and `h = sqrt(sqrt(3)) ≈ 1.316074` (`area = 1.0`).
- **Baseline seed**: 11 points evenly spaced on an inscribed circle (`min_area ≈ 0.0149`).
- **Known literature reference**: `~0.0365`.

## Hard Rules

1. **NEVER edit `evaluate.mjs` or `seed.mjs`.**
2. **Edit ONLY `solution.mjs`.** Keep the exported signature `export function placePoints(n = 11)`.
3. **Zero external dependencies.** Use pure JavaScript (ES module).
4. **Stay strictly valid:**
   - `exact_count_11`: return exactly 11 points
   - `finite_coords`: every point has finite `x, y`
   - `inside_unit_triangle`: every point lies inside the unit-area equilateral triangle (tolerance `1e-9`)
   - `runtime_under_5s`: finish within 5000 ms

## Iteration Loop

1. Inspect the current configuration visually via `out/latest_heilbronn.svg` (the minimum-area triangle is highlighted in red/amber) and check `evaluate.mjs` output.
2. Hypothesize an algorithmic improvement in `solution.mjs` (boundary + interior seeding, multi-start simulated annealing, soft-min / log-sum-exp gradient ascent, barycentric projection, targeted local search on the worst triangle(s), Nelder-Mead / coordinate polishing).
3. Run:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
4. **If KEEP**: commit `solution.mjs` with a concise message recording the score delta.
5. **If REVERT**: revert `solution.mjs` (`git checkout -- solution.mjs`) or inspect why it regressed. Log bounds/runtime defects with `rsi defect add`.
6. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
