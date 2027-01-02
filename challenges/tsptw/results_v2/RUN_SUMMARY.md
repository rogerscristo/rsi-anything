# TSPTW RSI v2 Run Summary — Tie-Break, Branching Lineage & Pareto Frontier

Unscripted autonomous RSI session on `challenges/tsptw/` starting fresh from `seed.mjs` (EDF), using:
- `--tie-break-min runtime_ms --tie-break-delta 1`
- `--parent <iter>` explicit branching lineage
- `rsi frontier --x runtime_ms --y compositeScore` Pareto inspection

All diagnostics used only `out/train_traces.json` and train seeds `1001..1010`; validation seeds `2001..2010` were never inspected or branched on. `evaluate.mjs`, `generator.mjs`, and `seed.mjs` were never edited.

## Headline Result

| Metric | Baseline (`H000`, Iter 1) | Best Promoted (`H007`, Iter 8) | Delta |
| --- | ---: | ---: | ---: |
| `compositeScore` | `12.1882` | `18.5030` | `+6.3148` (`+51.8%`) |
| `mean_val_distance` | `820.469` | `540.454` | `-280.015` (`-34.1%`) |
| `mean_train_distance` | `859.576` | `536.132` | `-323.444` (`-37.6%`) |
| `runtime_ms` | `1.42 ms` | `9.05 ms` | `+7.63 ms` (vs `19.15 ms` initial exact DP: **`-10.10 ms` / `2.12x` faster**) |
| `val_feasible_pct` / `train_feasible_pct` | `100% / 100%` | `100% / 100%` | `0` missed windows, `0` invalid tours |

## Full Iteration Ledger (10 Iterations: 1 Baseline, 6 Keep, 3 Revert)

| Iter | Parent | Hypothesis | Decision | `compositeScore` | `mean_val_distance` | `mean_train_distance` | `runtime_ms` | Outcome / Reason |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | --- |
| 1 | - | `H000` EDF baseline seed | `BASELINE` | `12.1882` | `820.469` | `859.576` | `1.42` | Baseline recorded |
| 2 | 1 | `H001` Cheapest feasible insertion | `KEEP` | `16.0347` | `623.649` | `610.447` | `2.19` | `+3.8465` |
| 3 | 2 | `H002` Insertion + VND local search | `KEEP` | `18.0593` | `553.731` | `558.819` | `4.27` | `+2.0246` |
| 4 | 3 | `H003` Deterministic ILS (60 iters) | `KEEP` | `18.4460` | `542.123` | `540.239` | `24.99` | `+0.3867` (later dominated by exact DP) |
| 5 | 3 | `H004` Exact precedence-pruned Held-Karp DP | `KEEP` | `18.5030` | `540.454` | `536.132` | `19.15` | `+0.0570` — hits global optimum |
| 6 | 5 | `H005` Exact DP + window tightening & reachability | `KEEP` | `18.5030` | `540.454` | `536.132` | `14.22` | **Tie-break KEEP**: `19.15 -> 14.22 ms` (`-4.93 ms`) |
| 7 | 6 | `H006` Exact DP + UB & min-out/min-in LB | `REVERT` | `18.5030` | `540.454` | `536.132` | `18.38` | `splice()` UB + per-transition LB slower than `14.22 ms` |
| 8 | 6 | `H007` Zero-alloc typed-array exact DP | `KEEP` | `18.5030` | `540.454` | `536.132` | `9.05` | **Tie-break KEEP**: `14.22 -> 9.05 ms` (`-5.17 ms`) |
| 9 | 8 | `H008` Reusable workspace + inlined DP + reachability | `REVERT` | `18.5030` | `540.454` | `536.132` | `11.65` | Inner `O(n)` `byLatest` reachability loop regressed runtime |
| 10 | 8 | `H009` Reusable workspace exact DP (no reachability loop) | `REVERT` | `18.5030` | `540.454` | `536.132` | `8.33` | `-0.72 ms` faster, below `--tie-break-delta 1` hysteresis threshold |

## Branching Tree (`--parent`)

```
1 (H000 BASELINE, 12.1882, 1.42 ms)
└── 2 (H001 KEEP, 16.0347, 2.19 ms)
    └── 3 (H002 KEEP, 18.0593, 4.27 ms)
        ├── 4 (H003 KEEP, 18.4460, 24.99 ms) [dominated by Iter 5]
        └── 5 (H004 KEEP, 18.5030, 19.15 ms) [global optimum]
            └── 6 (H005 TIE-BREAK KEEP, 18.5030, 14.22 ms)
                ├── 7 (H006 REVERT, 18.5030, 18.38 ms)
                └── 8 (H007 TIE-BREAK KEEP, 18.5030, 9.05 ms) [promoted winner]
                    ├── 9 (H008 REVERT, 18.5030, 11.65 ms)
                    └── 10 (H009 REVERT, 18.5030, 8.33 ms) [Pareto-optimal, < 1ms delta]
```

## Tie-Break Promotions Observed

`--tie-break-min runtime_ms --tie-break-delta 1` promoted two faster exact-optimum solvers without churn on sub-threshold noise:
1. **Iter 5 → Iter 6 (`H005`)**: `compositeScore = 18.5030` tied, `runtime_ms: 19.1500 -> 14.2200` (`-4.9300 ms`).
2. **Iter 6 → Iter 8 (`H007`)**: `compositeScore = 18.5030` tied, `runtime_ms: 14.2200 -> 9.0500` (`-5.1700 ms`).
3. **Iter 8 → Iter 10 (`H009`)**: `compositeScore = 18.5030` tied, `runtime_ms: 9.0500 -> 8.3300` (`-0.7200 ms`) — correctly held back by `--tie-break-delta 1`, while still visible on `rsi frontier`.

## Final Pareto Frontier (`compositeScore` max vs `runtime_ms` min)

| Iter | Parent | Decision | `compositeScore` | `runtime_ms` | Algorithm |
| ---: | ---: | --- | ---: | ---: | --- |
| 10 | 8 | `REVERT` | `18.5030` | `8.3300` | Reusable workspace exact DP (no reachability loop) |
| 3 | 2 | `KEEP` | `18.0593` | `4.2700` | Insertion + VND local search |
| 2 | 1 | `KEEP` | `16.0347` | `2.1900` | Cheapest feasible insertion |
| 1 | - | `BASELINE` | `12.1882` | `1.4200` | EDF baseline seed |

*(Promoted winning artifact `discovered_solver.mjs` is Iter 8 / `H007`, the fastest `KEEP` solution at `18.5030`, `9.05 ms`.)*

## Artifacts in `results_v2/`

- `discovered_solver.mjs` — Promoted Iter 8 (`H007`) zero-allocation typed-array exact DP
- `ledger.jsonl` — Full 10-iteration RSI ledger with `parentIteration` and tie-break reasons
- `frontier.json` — Raw `rsi frontier --x runtime_ms --y compositeScore --json` output
- `staircase.svg` — Generated `rsi plot` progression chart
- `LESSONS.md` — Distilled `rsi distill` lessons
- `RUN_SUMMARY.md` — This summary
