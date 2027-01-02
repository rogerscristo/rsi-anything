# Circle Packing (`n = 26`) — Autonomous RSI v2 Run Summary

- **Project**: `circle-packing-v2`
- **Config**: `--min-delta 0.000001 --tie-break-min runtime_ms --tie-break-delta 25`
- **Workspace**: `challenges/circle-packing/` (fresh start from `seed.mjs`; `results/` untouched)
- **Total iterations**: 12 (1 baseline, 7 kept incl. 2 tie-break promotions, 2 reverted, 2 outer-escalated)

## Headline Results

| Metric | Baseline (Iter 1, H000) | Previous v1 | Final v2 (Iter 12, H011) | Delta vs Baseline |
| --- | --- | --- | --- | --- |
| `sum_radii` | `2.166667` | `2.635983` | `2.635983` | `+0.469316` (+21.66%) |
| `coverage_area_pct` | `56.72%` | — | `86.27%` | `+29.55 pp` |
| `min_radius` | `0.083333` | — | `0.069181` | `-0.014152` |
| `max_radius` | `0.083333` | — | `0.137010` | `+0.053677` |
| `runtime_ms` | `0.05 ms` | `1075 ms` | `159.41 ms` | `6.74x` faster than v1 (`3.90x` faster than Iter 8 peak-score) |
| `overlap_count` | `0` | `0` | `0` | Pass (`<= 1e-9` tol) |
| `bounds_violations` | `0` | `0` | `0` | Pass (`<= 1e-9` tol) |
| Guardrails | 5/5 PASS | — | 5/5 PASS | All non-circular guardrails green |

## Iteration Trajectory

| Iter | Parent | Hyp | Decision | `sum_radii` | Coverage | Runtime | Notes |
| ---: | ---: | --- | --- | ---: | ---: | ---: | --- |
| 1 | - | H000 | `BASELINE` | `2.166667` | `56.72%` | `0.05 ms` | Naive 6x5 grid seed |
| 2 | 1 | H001 | `OUTER_ESCALATE` | `2.166667` | `56.72%` | `5.11 ms` | Staggered hex uniform radius (confirmed `r = 1/12` ceiling) |
| 3 | 1 | H002 | `KEEP` | `2.533908` | `79.33%` | `165.67 ms` | Variable-radius contact-slack inflation + force relaxation |
| 4 | 3 | H003 | `KEEP` | `2.635713` | `86.23%` | `158.85 ms` | Joint Augmented Lagrangian + L-BFGS over all `3n` variables `(x, y, r)` |
| 5 | 4 | H004 | `KEEP` | `2.635880` | `86.25%` | `777.80 ms` | Multi-start structured + random ALM screening, tight polish, basin hopping |
| 6 | 5 | H005 | `OUTER_ESCALATE` | `2.631074` | `86.48%` | `2164.90 ms` | Voronoi/ruin-and-recreate raised area (`86.48%`) but missed `sum_radii` basin |
| 7 | 5 | H006 | `KEEP` | `2.635977` | `86.27%` | `375.77 ms` | Exact Active-Set Nullspace Projected-Gradient Polish (`|g + J^T lam|`: `3.5e-3 -> 1.6e-12`, 78/78 active) |
| 8 | 7 | H007 | `KEEP` | `2.635983` | `86.27%` | `621.43 ms` | Center-weighted radial radius prior + sinusoidal row-density warp unlocked `2.635983` basin |
| 9 | 8 | H008 | `REVERT` | `2.635977` | `86.27%` | `194.18 ms` | Top-2 Stage-1 pruning discarded `r6=1, yWarp=+0.06` (`2.626691` pre-polish) |
| 10 | 8 | H009 | `KEEP` (tie-break) | `2.635983` | `86.27%` | `341.88 ms` | Symmetry-reduced seeds (`row6 in {1, 2}`) + zero-alloc ring-buffer ALM + flat-buffer polish (`-279.55 ms`) |
| 11 | 10 | H010 | `REVERT` | `2.635977` | `86.27%` | `153.80 ms` | Lowered ALM `innerIter` (`150/210/280`) shifted `r6=1, yWarp=+0.06` saddle (`2.611165` pre-polish) |
| 12 | 10 | H011 | `KEEP` (tie-break) | `2.635983` | `86.27%` | `159.41 ms` | Sparse `J*J^T` assembly (3/6 nonzeros) + Cholesky `LL^T` SPD solver with H009 ALM schedule (`-182.47 ms`) |

## Pareto Frontier Highlights (`compositeScore` max vs `runtime_ms` min)

Final frontier from `frontier.json` (12/12 eligible):
1. **Iter 12 (H011, `KEEP`)** — `sum_radii = 2.635983`, `runtime_ms = 159.41 ms` (best score & fastest exact-optimum solution)
2. **Iter 11 (H010, `REVERT`)** — `sum_radii = 2.635977`, `runtime_ms = 153.80 ms` (dominated by only `5.61 ms`, `-0.000006` score)
3. **Iter 1 (H000, `BASELINE`)** — `sum_radii = 2.166667`, `runtime_ms = 0.05 ms` (trivial grid seed)

## Key Technical Discoveries

1. **KKT diagnosis broke the ALM plateau**: Iter 5 (`2.635880`) had only 74/78 active constraints and `|g + J^T lam| = 3.5e-3`. Adding an Exact Active-Set Nullspace Projected-Gradient Polish immediately reached a machine-precision 78/78 rigid KKT optimum (`2.635977`, `maxRes = 1.637e-12`).
2. **Active-Set polish performs non-trivial basin lifting**: The winning seed (`[5, 6, 5, 5, 5]` with `yWarp = +0.06` and radial prior `r = 0.11 - 0.03 * d_center`) exited ALM at only `2.626691`, yet Active-Set Nullspace Polish lifted it **`+0.009292`** directly to **`2.635983079`**. That explains why Iter 9's Stage-1 score pruning regressed.
3. **Tie-break promotions drove 3.9x speedup after peak score**: Symmetry reduction (`row6 in {1, 2}` removes vertical mirrors), zero-allocation ring-buffer L-BFGS, sparse `J*J^T` assembly, and Cholesky `LL^T` factorization cut runtime from `621.43 ms` -> `341.88 ms` -> `159.41 ms` at identical `sum_radii = 2.635983` (**6.74x faster than v1's `1075 ms`**).
4. **Area vs. sum-of-radii divergence**: Iter 6 (Voronoi/ruin-and-recreate) achieved higher area coverage (`86.48%` vs `86.27%`) yet lower `sum_radii` (`2.631074` vs `2.635983`), confirming more uniform radii favor `sum(r^2)` rather than `sum(r)`.

## Archived Artifacts (`results_v2/`)

- `discovered_solution.mjs` — final H011 pure-JS, zero-dependency implementation
- `frontier.json` — machine-readable Pareto frontier export
- `staircase.svg` — RSI score progression chart
- `after_packing.svg` — rendered final packing SVG (`iter_12_packing.svg`)
- `ledger.jsonl` — full 12-iteration ledger with parent lineage
- `LESSONS.md` — distilled lessons from `rsi distill`
- `RUN_SUMMARY.md` — this report
