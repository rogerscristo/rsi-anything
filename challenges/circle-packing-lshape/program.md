# Circle Packing (L-Shape + Pillar) — Agent Playbook

You are optimizing a real algorithm in `solution.mjs` to pack `n = 26` non-overlapping circles of variable radii inside a **non-convex L-shaped domain with a forbidden circular pillar**, maximizing `sum(r_i)`.

This is a contamination-free benchmark: no published optimal coordinates exist for this geometry.

## Domain Geometry

1. **Outer bounding box:** `[0, 1] x [0, 1]`
2. **Cut-out forbidden notch:** `(0.55, 1.0] x (0.55, 1.0]`
   - For every circle `(x, y, r)`: center must NOT satisfy `x > 0.55 && y > 0.55`, AND `hypot(max(0, 0.55 - x), max(0, 0.55 - y)) >= r - 1e-9`.
3. **Forbidden circular pillar:** center `(0.28, 0.28)`, radius `R_OBS = 0.11`
   - For every circle `(x, y, r)`: `hypot(x - 0.28, y - 0.28) >= r + 0.11 - 1e-9`.
4. **Valid area:** `1 - 0.45² - π · 0.11² ≈ 0.759487`.

## Hard Rules

1. **NEVER edit `evaluate.mjs` or `seed.mjs`.**
2. **Edit ONLY `solution.mjs`.** Keep the exported signature `export function packCircles(n = 26)`.
3. **Zero external dependencies.** Use pure JavaScript (ES module).
4. **Stay strictly valid:**
   - `exact_count_26`: return exactly 26 circles
   - `finite_positive_radii`: finite `x, y, r` with `r > 0`
   - `inside_lshape_domain`: inside `[0, 1] x [0, 1]` and completely outside notch `(0.55, 1.0] x (0.55, 1.0]` (tolerance `1e-9`)
   - `outside_pillar_obstacle`: clear circular pillar at `(0.28, 0.28)`, `r = 0.11` (tolerance `1e-9`)
   - `zero_overlap`: `hypot(xi - xj, yi - yj) >= ri + rj - 1e-9`
   - `runtime_under_5s`: finish within 5000 ms

## Iteration Loop

1. Inspect the current packing visually via `out/latest_lshape.svg` and check `evaluate.mjs` output.
2. Hypothesize an algorithmic improvement in `solution.mjs` (variable radii, curved/arm-aware seeding around the pillar and re-entrant corner `(0.55, 0.55)`, contact-based radius inflation, multi-start simulated annealing, force-directed relaxation, SLSQP/gradient ascent, exact feasibility projection).
3. Run:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
4. **If KEEP**: commit `solution.mjs` with a concise message recording the score delta.
5. **If REVERT**: revert `solution.mjs` (`git checkout -- solution.mjs`) or inspect why it regressed. If an overlap, domain, or obstacle violation occurred, log it:
   ```bash
   rsi defect add --title "<violation issue>" --severity critical --fault-unit solution.mjs
   ```
6. Repeat until improvements plateau or you exhaust your iteration budget.
7. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
