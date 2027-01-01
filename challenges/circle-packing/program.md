# Circle Packing — Agent Playbook

You are optimizing a real algorithm in `solution.mjs` to pack `n = 26` non-overlapping circles inside the unit square `[0, 1] x [0, 1]`, maximizing `sum(r_i)`.

- **Baseline seed**: uniform 6x5 grid truncated to 26 circles (`sum_radii ≈ 2.166667`, `coverage ≈ 56.72%`).
- **Known literature reference**: `~2.635`.

## Hard Rules

1. **NEVER edit `evaluate.mjs` or `seed.mjs`.**
2. **Edit ONLY `solution.mjs`.** Keep the exported signature `export function packCircles(n = 26)`.
3. **Zero external dependencies.** Use pure JavaScript (ES module).
4. **Stay strictly valid:**
   - `exact_count_26`: return exactly 26 circles
   - `finite_positive_radii`: finite `x, y, r` with `r > 0`
   - `inside_unit_square`: `r <= x <= 1 - r` and `r <= y <= 1 - r` (tolerance `1e-9`)
   - `zero_overlap`: `hypot(xi - xj, yi - yj) >= ri + rj - 1e-9`
   - `runtime_under_5s`: finish within 5000 ms

## Iteration Loop

1. Inspect the current packing visually via `out/latest_packing.svg` and check `evaluate.mjs` output.
2. Hypothesize an algorithmic improvement in `solution.mjs` (variable radii, hexagonal/staggered seeding, contact-based radius inflation, multi-start simulated annealing, L-BFGS / penalty gradient ascent, exact shrink/projection repair).
3. Run:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
4. **If KEEP**: commit `solution.mjs` with a concise message recording the score delta.
5. **If REVERT**: revert `solution.mjs` (`git checkout -- solution.mjs`) or inspect why it regressed. If an overlap or bounds failure occurred, log it:
   ```bash
   rsi defect add --title "<overlap/bounds issue>" --severity critical --fault-unit solution.mjs
   ```
6. Repeat until improvements plateau or you beat your target budget.
7. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
