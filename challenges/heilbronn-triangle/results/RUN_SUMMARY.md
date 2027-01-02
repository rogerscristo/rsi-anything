# Heilbronn Triangle (`n = 11`) — Autonomous RSI Run Summary

- **Model**: `gemini-helium` (high reasoning effort)
- **Iterations run**: 13 total (`H000` baseline + `H001`–`H012` hypotheses)
- **Kept vs reverted/escalated/vetoed**: 6 kept (`H002`, `H003`, `H005`, `H006`, `H008`, `H011`), 6 reverted/escalated (`H001`, `H004`, `H007`, `H009`, `H010`, `H012`), 0 guardrail vetoes
- **Baseline → Final `min_triangle_area`**: `0.014907` → **`0.035756`** (delta **`+0.020849`**)
- **Baseline → Final `mean_triangle_area` / `max_triangle_area`**: `0.10844` / `0.2172` → **`0.18194` / `0.7587`**
- **Reference comparison**: Reaches **`98.0%`** of the `evaluate.mjs` reference SOTA (`~0.0365`; remaining gap `0.000744`). Note: `H012` reached `0.035762` (`+0.000006` faster at `3319.37 ms`), properly rejected as `OUTER_ESCALATE` because the gain was below `minImprovementDelta = 0.00001`.
- **Guardrails**: `exact_count_11` PASS, `finite_coords` PASS, `inside_unit_triangle` PASS (`0` violations), `runtime_under_5s` PASS across all 13 iterations
- **Runtime**: `0.03 ms` (baseline) → **`3956.65 ms`** (winning `H011` solver)
- **Config note**: `--min-delta 0.00001` is an `rsi init` flag rather than an `rsi run` flag in `dist/cli.js`; after `H001`, `.rsi/config.json` `minImprovementDelta` was set to `0.00001` so small real gains were retained.

## Iteration Progression

| Iter | Hypothesis | Decision | `min_triangle_area` | Delta | Mean | Max | Runtime | Notes |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | `H000`: Inscribed-circle baseline seed | `BASELINE` | `0.014907` | — | `0.10844` | `0.2172` | `0.03 ms` | Untouched `seed.mjs` baseline (`40.8%` of ref SOTA) |
| 2 | `H001`: Barycentric boundary+interior geometric template sweep | `OUTER_ESCALATE` | `0.011782` | `-0.003125` | `0.15542` | `0.5833` | `3.40 ms` | Rigid symmetric splits placed points poorly relative to interior ring |
| 3 | `H002`: Single-start soft-min (LSE) Adam gradient ascent in barycentric coords | `KEEP` | `0.019628` | `+0.004721` | `0.16252` | `0.4123` | `41.59 ms` | Trapped quickly in circular local optimum (`53.8%` of ref SOTA) |
| 4 | `H003`: Single-start targeted Simulated Annealing on worst-triangle vertices | `KEEP` | `0.031528` | `+0.011900` | `0.16122` | `0.6948` | `96.16 ms` | Edge jumps escaped circular basin; locked at 6-boundary, 17-tight-triple KKT vertex |
| 5 | `H004`: Multi-start LSE Adam (240 diverse starts + top-16 deep polish) | `OUTER_ESCALATE` | `0.031073` | `-0.000455` | `0.16214` | `0.6766` | `351.78 ms` | Finite-`beta` soft-min blurred the nonsmooth minimax active set |
| 6 | `H005`: Targeted SA + exact trust-region minimax SLP (barrier-Newton) polish | `KEEP` | `0.032272` | `+0.000744` | `0.15732` | `0.6672` | `267.75 ms` | 23-var minimax LP snapped `H003`'s exact same basin straight up by `+0.000744` |
| 7 | `H006`: Symmetry-constrained search (bilateral mirror + C3 orbits) + SLP polish | `KEEP` | `0.033123` | `+0.000851` | `0.18416` | `0.7309` | `660.50 ms` | Discovered bilateral-mirror 6-boundary layout tucking points near base/apex corners |
| 8 | `H007`: Multi-start inverse-power / log-area continuation (160 starts) + SLP polish | `OUTER_ESCALATE` | `0.032889` | `-0.000234` | `0.18409` | `0.8293` | `842.77 ms` | Strong corner push (`max=0.8293`), nearly matched `H006` completely unconstrained |
| 9 | `H008`: Multi-start targeted SA funnel (40 diverse restarts) + top-14 SLP polish | `KEEP` | `0.035715` | `+0.002592` | `0.18211` | `0.7606` | `2269.65 ms` | Breakthrough asymmetric 6-boundary topology (`97.8%` of ref SOTA) |
| 10 | `H009`: 56-restart SA funnel + top-14 SLP + adaptive basin-hopping (3.85s guard) | `OUTER_ESCALATE` | `0.034496` | `-0.001219` | `0.17710` | `0.6824` | `3885.30 ms` | Adding 7-boundary starts & cutting steps/restart missed the `0.035715` basin |
| 11 | `H010`: Parallel Tempering (8-replica exchange SA, 4 epochs) + SLP polish | `OUTER_ESCALATE` | `0.033482` | `-0.002233` | `0.15774` | `0.5728` | `3571.49 ms` | Low cold-warm swap acceptance limited topology mixing to 4 trajectories |
| 12 | `H011`: H008 funnel + high-precision SLP + multi-mode basin-hopping kicks (3.95s guard) | `KEEP` | **`0.035756`** | `+0.000041` | `0.18194` | `0.7587` | `3956.65 ms` | Tighter SLP + gentle multi-mode kicks climbed ridge (`98.0%` of ref SOTA) |
| 13 | `H012`: Exact edge-locked reduced-space SLP (zero boundary barrier bias) + basin-hopping | `OUTER_ESCALATE` | `0.035762` | `+0.000006` | `0.18196` | `0.7585` | `3319.37 ms` | Locked 6 edge points cleanly (faster too); `+0.000006 < minImprovementDelta (0.00001)` |

## Local Optima & Topology Analysis

Greedy single-winner hill-climbing **definitely got stuck in sharp KKT local optima** on this problem, and breaking through required rethinking both the **topology** and the **optimizer**:

1. **Smooth single-start gradient ascent trapped immediately (`H002`: `0.019628`).** From the inscribed-circle seed, annealed LSE Adam could not rearrange point ordering or push points onto edges/corners.
2. **Rigid combinatorial locking (`H003`: `0.031528`, `H005`: `0.032272`).** Once 6 points land on the boundary (2 per edge), the system drops from `22` DOF to `16` effective DOF. At `H003`, `17` triangles were already simultaneously tight in `[0.031528, 0.031836]`, freezing local search at a sharp nonsmooth vertex. Adding exact trust-region minimax SLP (`H005`) resolved the kink cleanly (`+0.000744`), but could not change the combinatorial active set.
3. **Smooth multi-start alone wasn't enough (`H004`: `0.031073`).** Even 240 diverse starts of pure LSE Adam fell short of a single SA run because finite-`beta` soft-min blurs the ~16 tied triangles defining the true minimax vertex.
4. **Rethinking topology unlocked large jumps (`H006`: `0.033123`, `H008`: `0.035715`).** Testing a bilateral-symmetry subspace (`H006`) revealed why corner-bracketing matters (raising `mean` from `0.15732` to `0.18416`). Moving to a 40-restart unconstrained targeted SA funnel with corner-bracketed and 2-per-edge seeds plus top-14 exact SLP polishing (`H008`) broke out to an **asymmetric** 6-boundary, 5-interior topology where two interior points align nearly parallel to the bottom edge (`w ≈ 0.0606`), jumping to **`0.035715`** (`97.8%` of ref SOTA).
5. **Sensitivity of the rugged landscape (`H009`, `H010`, `H011`, `H012`).** Even modest changes to restart initialization (`H009` adding a 7-boundary mode) or coupling (`H010` parallel tempering) missed the `0.0357` basin entirely. Preserving the `H008` funnel and adding multi-mode basin-hopping (`H011`) climbed to **`0.035756`**. Locking the 6 boundary points directly into the reduced 16-DOF tangent space (`H012`) nudged the exact same basin to `0.035762` (faster at `3.32s`), confirming that `~0.03576` is essentially the exact KKT vertex of that basin and that closing the remaining `0.00074` gap to `~0.0365` requires discovering yet another rare combinatorial basin (likely via longer/branching global search or multi-seed ensembles beyond a single `4s` deterministic run).

## Artifacts

- [`staircase.svg`](staircase.svg) — Real `rsi plot` progression chart
- [`before_heilbronn.svg`](before_heilbronn.svg) — Baseline `H000` placement (`0.014907`)
- [`after_heilbronn.svg`](after_heilbronn.svg) — Discovered `H011` placement (`0.035756`)
- [`discovered_solution.mjs`](discovered_solution.mjs) — Best kept pure-JS solver (`H011`)
- [`ledger.jsonl`](ledger.jsonl) — Raw RSI evaluation ledger (13 entries)
- [`LESSONS.md`](LESSONS.md) — Distilled run lessons

## Verify `discovered_solution.mjs` Against `evaluate.mjs`

```bash
cp challenges/heilbronn-triangle/results/discovered_solution.mjs challenges/heilbronn-triangle/solution.mjs
node challenges/heilbronn-triangle/evaluate.mjs && cp challenges/heilbronn-triangle/seed.mjs challenges/heilbronn-triangle/solution.mjs
```
