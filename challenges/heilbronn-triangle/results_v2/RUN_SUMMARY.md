# Heilbronn Triangle (`n = 11`) — Autonomous Frontier RSI Run v2 Summary

- **Model**: `gemini-helium` (high reasoning effort)
- **RSI Config**: `--min-delta 0.000001 --tie-break-min runtime_ms --tie-break-delta 50`
- **Features exercised**: `--parent <iter>` multi-branch lineage, `rsi frontier --x runtime_ms --y compositeScore`, tie-break runtime optimization (`KEEP` on equal composite score)
- **Iterations run**: 12 total (`H000` baseline + `H001`–`H011` hypotheses)
- **Kept vs escalated**: 5 kept (`H001`, `H002`, `H006`, `H009`, `H011`), 6 `OUTER_ESCALATE` (`H003`, `H004`, `H005`, `H007`, `H008`, `H010`), 0 guardrail vetoes
- **Baseline → Final `min_triangle_area`**: `0.014907` → **`0.036530`** (`0.036529889880020`, 17 tight triangles within `4.768e-14`; delta **`+0.021623`**)
- **Previous v1 vs v2 comparison**: Broke cleanly past the v1 ceiling (`0.035756` in `3956.65 ms`, `98.0%`) to **`0.036530` in `178.11 ms` (`100.1%` of ref SOTA `~0.0365`)** — **`+0.000774` higher score AND `22.2×` faster**!
- **Baseline → Final `mean_triangle_area` / `max_triangle_area`**: `0.108445` / `0.217222` → **`0.165164` / `0.609473`**
- **Guardrails**: `exact_count_11` PASS, `finite_coords` PASS, `inside_unit_triangle` PASS (`0` violations), `runtime_under_5s` PASS across all 12 iterations
- **Runtime**: `0.04 ms` (baseline) → **`178.11 ms`** (winning `H011` solver; `H006` reached `0.036530` at `463.59 ms`, then `H009` tie-break kept `256.86 ms`, then `H011` tie-break kept `178.11 ms`)

## Multi-Parent Iteration Progression

| Iter | Parent | Hypothesis | Decision | `min_triangle_area` | Delta | Mean | Max | Runtime | Topology / Notes |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | — | `H000`: Inscribed-circle baseline seed | `BASELINE` | `0.014907` | — | `0.108445` | `0.217222` | `0.04 ms` | Untouched `seed.mjs` (`40.8%` of `0.0365`) |
| 2 | 1 | `H001`: Fast flat-array barycentric SA (free topology) | `KEEP` | `0.029028` | `+0.014121` | `0.167533` | `0.628372` | `41.03 ms` | Free 22-DOF SA discovered `[1,1,1]` 3-bnd / 8-int |
| 3 | 1 | `H002`: D1 bilateral mirror symmetry orbits (11 DOF) | `KEEP` | `0.034539` | `+0.005511` | `0.164017` | `0.745371` | `115.36 ms` | Discovered exact D1-mirror `apex + 2-1-1` (5-bnd / 6-int) |
| 4 | 1 | `H003`: 5-boundary/6-interior reduced-space SA + minimax SLP | `OUTER_ESCALATE` | `0.029701` | `-0.004838` | `0.154054` | `0.650920` | `317.31 ms` | Included invalid `3-1-1` start; pushed to `[2,2,2]` |
| 5 | 1 | `H004`: 7-boundary/4-interior reduced-space SA + minimax SLP | `OUTER_ESCALATE` | `0.000000` | `-0.034539` | `0.137230` | `0.390416` | `151.39 ms` | Empirical proof of pigeonhole bound (≥3 collinear on edge) |
| 6 | 1 | `H005`: 6-boundary/5-interior (`2-2-2`) 16-DOF SA + exact SLP | `OUTER_ESCALATE` | `0.031182` | `-0.003357` | `0.171490` | `0.724357` | `305.59 ms` | Asymmetric 16-DOF baseline |
| 7 | 3 | `H006`: D1 mirror exact SLP + symmetry-breaking free SLP | `KEEP` | **`0.036530`** | **`+0.001991`** | `0.165164` | `0.609473` | `463.59 ms` | **Breakthrough (`100.1%` of `0.0365`)!** D1-mirror 6-bnd (`2-2-2` + midline), 17 tight triangles |
| 8 | 4 | `H007`: Pigeonhole-legal 5-bnd/6-int (`2-2-1`, `apex+2-1-1`) SLP | `OUTER_ESCALATE` | `0.034172` | `-0.002358` | `0.175677` | `0.748493` | `340.25 ms` | Dropped illegal `3-1-1`: `+0.004471` jump vs `H003` |
| 9 | 6 | `H008`: Asymmetric `2-2-2` (90 restarts, 16-DOF SLP, basin hopping) | `OUTER_ESCALATE` | `0.032895` | `-0.003635` | `0.161156` | `0.658723` | `877.94 ms` | Unconstrained `2-2-2` trailed D1-mirror by `0.003635` |
| 10 | 7 | `H009`: Ultra-precision KKT SLP + symmetry-breaking verification | `KEEP` (tie-break) | **`0.036530`** | `0` (`-206.73 ms`) | `0.165164` | `0.609473` | `256.86 ms` | `0.036529889880026`, spread `1.862e-14`; symmetry-breaking confirmed optimal |
| 11 | 10 | `H010`: Zero-GC lean D1-mirror SA + top-5 exact KKT SLP | `OUTER_ESCALATE` | `0.034491` | `-0.002039` | `0.169583` | `0.614928` | `96.81 ms` | Entered Pareto front (`96.81 ms` at `0.0345`); missed `0.03653` basin |
| 12 | 10 | `H011`: Zero-GC D1-mirror SA + IEEE-754 exact KKT SLP | `KEEP` (tie-break) | **`0.036530`** | `0` (`-78.75 ms`) | `0.165164` | `0.609473` | **`178.11 ms`** | `0.036529889880020`, spread `4.768e-14`, 17 tight triangles |

## Pareto Frontier (`runtime_ms` min vs `compositeScore` max)

| Iter | Parent | Decision | `compositeScore` | `runtime_ms` | Label |
| ---: | ---: | --- | ---: | ---: | --- |
| 12 | 10 | `KEEP` | **`0.036530`** | `178.11` | `[H011]` Zero-GC D1-mirror SA + IEEE-754 exact KKT SLP |
| 3 | 1 | `KEEP` | `0.034539` | `115.36` | `[H002]` D1 bilateral mirror symmetry orbits (11 DOF) |
| 11 | 10 | `OUTER_ESCALATE` | `0.034491` | `96.81` | `[H010]` Zero-GC lean D1-mirror SA + top-5 exact KKT SLP |
| 2 | 1 | `KEEP` | `0.029028` | `41.03` | `[H001]` Fast flat-array barycentric SA (free topology) |
| 1 | — | `BASELINE` | `0.014907` | `0.04` | `[H000]` Inscribed-circle baseline seed |

## Why Multi-Parent Frontier Branching Broke Through

1. **Exact geometric invariants cut the search space cleanly.**
   - Working in barycentric `(v, w)` simplex coordinates makes triangle area `|(v_j - v_i)(w_k - w_i) - (v_k - v_i)(w_j - w_i)|` with zero `BASE`/`HEIGHT` constants in the inner loop.
   - Pigeonhole principle (`H004` confirmed `0.000000` empirically): at most 2 points per edge (counting corners on both incident edges), so **6** is the maximum valid boundary count (`2-2-2` with 0 corners).
   - For `n = 11`, `C3` rotational symmetry is impossible (`11 mod 3 = 2`), while `D1` bilateral mirror symmetry permits `5` mirror pairs + `1` midline point (**11 DOF** instead of 22).
2. **Parallel frontier branching prevented premature lock-in.**
   - Instead of getting stuck in an asymmetric `6-boundary` vertex (`0.035756` in v1), branching five distinct families from `H000` (`--parent 1`) immediately surfaced `H002` (D1 mirror, `0.034539` in `115.36 ms`).
   - Branching directly from `H002` (`--parent 3`) to add exact reduced-space D1-mirror minimax SLP + symmetry-breaking checks (`H006`) jumped straight to **`0.036529889880...`** (`17` simultaneously tight triangles: 1 midline-symmetric + 8 mirror pairs).
   - Meanwhile, independent branches on `H003` (`--parent 4` -> `H007`, `0.034172`) and `H005` (`--parent 6` -> `H008`, `0.032895`) verified that unconstrained 5-bnd and 6-bnd search stayed far behind within the runtime budget.
3. **Runtime tie-break KEEP drove clean systems optimization.**
   - With `--tie-break-min runtime_ms --tie-break-delta 50`, `H009` (`463.59 → 256.86 ms`) and `H011` (`256.86 → 178.11 ms`) both earned tie-break `KEEP` decisions while retaining IEEE-754 machine-precision convergence (`~1.8e-14` to `4.8e-14` spread across all 17 active triangles).

## Winning `H011` Coordinates (Barycentric `u, v, w`)

```text
0: u=0.722547022085 v=0.277452977915 w=0.000000000000  (bottom edge)
1: u=0.277452977915 v=0.722547022085 w=0.000000000000  (bottom edge)
2: u=0.704348854119 v=0.000000000000 w=0.295651145881  (left edge)
3: u=0.000000000000 v=0.704348854119 w=0.295651145881  (right edge)
4: u=0.144030940893 v=0.000000000000 w=0.855969059107  (left edge)
5: u=0.000000000000 v=0.144030940893 w=0.855969059107  (right edge)
6: u=0.337039497095 v=0.155709912810 w=0.507250590095  (interior)
7: u=0.155709912810 v=0.337039497095 w=0.507250590095  (interior)
8: u=0.852732769679 v=0.065194934907 w=0.082072295414  (interior)
9: u=0.065194934907 v=0.852732769679 w=0.082072295414  (interior)
10: u=0.378106101163 v=0.378106101163 w=0.243787797675 (midline interior)
```

## Artifacts

- [`discovered_solution.mjs`](discovered_solution.mjs) — Winning `H011` pure-JS solver (`0.036530`, `178.11 ms`)
- [`ledger.jsonl`](ledger.jsonl) — Full 12-entry evaluation ledger with `parentIteration` lineage
- [`frontier.json`](frontier.json) — Machine-readable Pareto frontier (`runtime_ms` vs `compositeScore`)
- [`staircase.svg`](staircase.svg) — `rsi plot` progression chart
- [`before_heilbronn.svg`](before_heilbronn.svg) — Baseline `H000` placement (`0.014907`)
- [`after_heilbronn.svg`](after_heilbronn.svg) — Final `H011` placement (`0.036530`)
- [`LESSONS.md`](LESSONS.md) — Distilled run lessons

## Verify `discovered_solution.mjs`

```bash
cp challenges/heilbronn-triangle/results_v2/discovered_solution.mjs challenges/heilbronn-triangle/solution.mjs
node challenges/heilbronn-triangle/evaluate.mjs && cp challenges/heilbronn-triangle/seed.mjs challenges/heilbronn-triangle/solution.mjs
```
