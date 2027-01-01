# Circle Packing (`n = 26`) — Autonomous RSI Run Summary

- **Model**: `gemini-helium` (high reasoning effort)
- **Iterations run**: 10 total (`H000` baseline + `H001`–`H009` hypotheses)
- **Kept vs reverted/escalated**: 5 kept (`H001`, `H002`, `H004`, `H006`, `H007`), 4 reverted/escalated (`H003`, `H005`, `H008`, `H009`)
- **Baseline → Final `sum_radii`**: `2.166667` → **`2.635983`** (exact: `2.635983054837`, delta **`+0.469316`**)
- **Baseline → Final `coverage_area_pct`**: `56.72%` → **`86.27%`** (`r_min = 0.069181`, `r_max = 0.137010`)
- **Guardrails**: `exact_count_26` PASS, `finite_positive_radii` PASS, `inside_unit_square` PASS (`0` violations), `zero_overlap` PASS (`0` overlaps), `runtime_under_5s` PASS
- **Runtime**: `0.05 ms` (baseline) → **`1075.12 ms`** (winning `H007` solver)
- **Reference comparison**: Beats the `evaluate.mjs` reference SOTA (`2.635`) by `+0.000983` with zero remaining bottlenecks.

## Iteration Progression

| Iter | Hypothesis | Decision | `sum_radii` | Delta | Coverage | Runtime | Notes |
| --- | --- | --- | ---: | ---: | ---: | ---: | --- |
| 1 | `H000`: Naive 6x5 grid seed | `BASELINE` | `2.166667` | — | `56.72%` | `0.05 ms` | Untouched `seed.mjs` baseline |
| 2 | `H001`: Staggered hexagonal lattice search (uniform radius) | `KEEP` | `2.363636` | `+0.196969` | `67.51%` | `0.95 ms` | Best uniform-radius staggered hex partition |
| 3 | `H002`: Variable-radius greedy contact inflation on hex and 5x5+1 seeds | `KEEP` | `2.534421` | `+0.170785` | `78.61%` | `8.29 ms` | Unequal radii + 26th circle in 5x5 diamond gap |
| 4 | `H003`: Force-directed repulsion with simultaneous radius inflation | `OUTER_ESCALATE` | `2.412618` | `-0.121803` | `73.61%` | `179.09 ms` | Blind expansion starved neighbors (`r_max=0.1484`) |
| 5 | `H004`: Quadratic-penalty Adam continuation on `sum(r_i)` | `KEEP` | `2.627420` | `+0.092999` | `86.21%` | `77.83 ms` | Joint `(x, y, r)` optimization with increasing `rho` |
| 6 | `H005`: L-BFGS with Armijo backtracking on penalty continuation | `OUTER_ESCALATE` | `2.610524` | `-0.016896` | `86.76%` | `352.57 ms` | Stiff early penalty trapped topology (`r_min=0.0443`) |
| 7 | `H006`: Augmented Lagrangian (ALM) with Adam warm-start and L-BFGS inner solver | `KEEP` | `2.627681` | `+0.000261` | `85.96%` | `1222.84 ms` | Multipliers drove feasibility tight without extreme `rho` |
| 8 | `H007`: Two-phase funnel: fast multi-start Adam + ALM/L-BFGS + exact LP Newton solver | `KEEP` | **`2.635983`** | `+0.008302` | `86.27%` | `1075.12 ms` | 120+ starts screened; top 12 polished with ALM + 26-var log-barrier LP |
| 9 | `H008`: Basin-deduplicated funnel + cavity-relocation basin-hopping + high-precision LP | `REVERT` | `2.635983` | `0.000000` | `86.27%` | `3764.32 ms` | Reproduced exact optimum; 3.5x slower, below `min_delta` |
| 10 | `H009`: Sunflower + heterogeneous multi-seed sweep + tightened LP barrier (`5e-12`) | `OUTER_ESCALATE` | `2.633035` | `-0.002948` | `86.43%` | `3253.35 ms` | Alternate PRNG seed missed the `2.635983` basin |

## Artifacts

- [`staircase.svg`](staircase.svg) — Real `rsi plot` progression chart
- [`before_packing.svg`](before_packing.svg) — Baseline `H000` packing (`2.166667`)
- [`after_packing.svg`](after_packing.svg) — Discovered `H007` packing (`2.635983`)
- [`discovered_solution.mjs`](discovered_solution.mjs) — Best pure-JS solver (`H007`)
- [`ledger.jsonl`](ledger.jsonl) — Raw RSI evaluation ledger (10 entries)
- [`LESSONS.md`](LESSONS.md) — Distilled run lessons

## Verify `discovered_solution.mjs` Against `evaluate.mjs`

```bash
cp challenges/circle-packing/results/discovered_solution.mjs challenges/circle-packing/solution.mjs
node challenges/circle-packing/evaluate.mjs && cp challenges/circle-packing/seed.mjs challenges/circle-packing/solution.mjs
```
