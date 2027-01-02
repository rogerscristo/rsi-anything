# 2048 Policy v2 — Autonomous RSI Run Summary

- **Workspace:** `challenges/2048-policy` (name: `2048-policy-v2`, template: `general`)
- **RSI Config:** `--min-delta 10 --tie-break-min runtime_ms --tie-break-delta 50`
- **Iterations Recorded:** 12 ledger entries (`H000` baseline + `H001`–`H011` hypotheses using `--parent <iter>` and `rsi frontier --x runtime_ms --y compositeScore`)
- **Decisions:** 1 `BASELINE`, 4 `KEEP`, 6 `REVERT` (4 `runtime_under_5s` vetoes, 2 score regressions / latency tradeoffs), 1 `OUTER_ESCALATE` (`H002`)
- **Defects Logged:** `DEF-001` (`H003`, 8,817.39 ms), `DEF-002` (`H006`, 11,837.52 ms), `DEF-003` (`H007`, 10,710.81 ms), `DEF-004` (`H011`, 7,683.66 ms)

## Baseline → Final Held-Out Validation Metrics

| Metric | Baseline (`H000`) | v1 Best (`H010`) | v2 Final (`H008`, iter 9) | Change vs Baseline | Change vs v1 |
| --- | ---: | ---: | ---: | ---: | ---: |
| `val_mean_score` | 2,533.20 | 88,301.60 | **97,728.40** | +95,195.20 (**38.6×**) | **+9,426.80 (+10.7%)** |
| `val_median_score` | 2,574.0 | 81,280.0 | **77,664.0** | +75,090.0 | -3,616.0 |
| `val_min_score` | 1,224 | 32,264 | **27,872** | +26,648 | -4,392 |
| `val_max_score` | 3,992 | 156,200 | **177,380** | +173,388 | +21,180 |
| `train_mean_score` | 2,851.20 | 99,994.80 | **96,887.20** | +94,036.00 | -3,107.60 |
| `val_max_tile` | 256 | 8,192 | **8,192** | 32× | equal |
| `pct_reached_1024` | 0% | 100% | **100%** | +100 pp | equal |
| `pct_reached_2048` | 0% | 100% | **100%** | +100 pp | equal |
| `illegal_moves` | 0 | 0 | **0** | PASS | PASS |
| `runtime_ms` | 18.83 ms | 3,321.13 ms | **4,610.63 ms** | PASS (`<= 5000 ms`, 389 ms margin) | +1,289.50 ms |

## Iteration Progression

| Iter | Parent | Hypothesis | Decision | Val Mean | Train Mean | Max Tile | 2048% | Runtime | Note |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | - | `H000` | `BASELINE` | 2,533.2 | 2,851.2 | 256 | 0% | 18.8 ms | Fixed priority seed |
| 2 | 1 | `H001` | `KEEP` | 6,320.4 | 7,653.2 | 1,024 | 0% | 56.0 ms | Greedy 1-ply merge score + empty cells + adjacent merges |
| 3 | 2 | `H002` | `OUTER_ESCALATE` | 4,499.2 | 5,046.8 | 512 | 0% | 29.5 ms | Split 32-bit bitboard + 16-bit LUT + symmetric line heuristic (1-ply) |
| 4 | 3 | `H003` | `REVERT` | 60,406.4 | 74,888.0 | 8,192 | 100% | 8,817.4 ms | Unpruned depth-2 expectimax — `runtime_under_5s` veto (`DEF-001`) |
| 5 | 3 | `H004` | `KEEP` | 29,836.4 | 31,121.2 | 4,096 | 70% | 435.9 ms | Depth-2 + `cprob=0.005` + 65k zero-GC TT + single transpose |
| 6 | 5 | `H005` | `KEEP` | 51,870.8 | 50,714.4 | 4,096 | 100% | 2,175.4 ms | Full leaf move layer + persistent 128k sound-cprob TT (`cprob=0.0025`) |
| 7 | 6 | `H006` | `REVERT` | 85,022.8 | 114,881.2 | 8,192 | 90% | 11,837.5 ms | Adaptive depth (`empty<=3: d3`) + Float32 LUT — `runtime_under_5s` veto (`DEF-002`) |
| 8 | 6 | `H007` | `REVERT` | 131,394.0 | 66,249.6 | 16,384 | 100% | 10,710.8 ms | Unified `MAX_DEPTH=4, cprob=0.028` + 262k TT — `runtime_under_5s` veto (`DEF-003`) |
| 9 | 6 | `H008` | `KEEP` | **97,728.4** | **96,887.2** | **8,192** | **100%** | **4,610.6 ms** | Unified `cprob=0.048, MAX_DEPTH=4` + row-empty skip + renormalized low-p4 skip |
| 10 | 9 | `H009` | `REVERT` | 67,753.6 | 65,179.2 | 8,192 | 100% | 2,091.9 ms | Frontier fast-path (`empty>=3`): 2.2× faster, Pareto-optimal |
| 11 | 9 | `H010` | `REVERT` | 84,210.8 | 103,617.2 | 8,192 | 100% | 3,365.3 ms | 16-byte AoS cache-line TT (131k) + dirty-col skip: 27% faster, Pareto-optimal |
| 12 | 11 | `H011` | `REVERT` | 140,567.2 | 142,485.2 | 16,384 | 100% | 7,683.7 ms | 262k AoS TT + `cprob=0.040` (hit 16,384 on val & train!) — `runtime_under_5s` veto (`DEF-004`) |

## Pareto Frontier Highlights (`compositeScore` max vs `runtime_ms` min)

7 non-dominated points across 8 eligible iterations:
1. Iter 9 (`H008`, `KEEP`): **97,728.40** @ **4,610.63 ms** (winning valid policy)
2. Iter 11 (`H010`, `REVERT`): **84,210.80** @ **3,365.26 ms** (train mean 103,617.2; 16-byte AoS TT)
3. Iter 10 (`H009`, `REVERT`): **67,753.60** @ **2,091.92 ms** (frontier fast-path)
4. Iter 5 (`H004`, `KEEP`): **29,836.40** @ **435.91 ms**
5. Iter 2 (`H001`, `KEEP`): **6,320.40** @ **55.97 ms**
6. Iter 3 (`H002`, `OUTER_ESCALATE`): **4,499.20** @ **29.50 ms** (fast bitboard foundation branched into iter 4/5)
7. Iter 1 (`H000`, `BASELINE`): **2,533.20** @ **18.83 ms**

Note: Iter 12 (`H011`) reached `val_mean_score=140,567.20`, `train_mean_score=142,485.20`, `val_median_score=151,138`, and `val_max_tile=16,384` in `7,683.66 ms` — demonstrating that the 16-byte AoS cache-line TT enables 16k-tile play just outside the 5s runtime ceiling.

## Final Per-Seed Validation Breakdown (`H008`, iter 9)

- **Val seeds reaching 8192 (4/10):** `2003` (112,972), `2007` (177,380), `2008` (165,288), `2009` (154,872)
- **Val seeds reaching 4096 (4/10):** `2001` (76,704), `2002` (71,052), `2004` (78,624), `2005` (76,272)
- **Val seeds reaching 2048 (2/10):** `2006` (27,872), `2010` (36,248)
- **Train seeds:** 5× 8192 (max 177,896), 2× 4096, 2× 2048, 1× 1024 (mean 96,887.20)

## Verification

```bash
cd challenges/2048-policy && cp results_v2/discovered_policy.mjs policy.mjs && node evaluate.mjs
cp seed.mjs policy.mjs && rm -rf out
```

## Artifacts

- `results_v2/discovered_policy.mjs` — winning pure-JS ES module (`chooseMove`)
- `results_v2/frontier.json` — Pareto frontier snapshot from `rsi frontier --x runtime_ms --y compositeScore --json`
- `results_v2/staircase.svg` — RSI progression chart generated by `rsi plot`
- `results_v2/ledger.jsonl` — complete 12-entry run ledger
- `results_v2/LESSONS.md` — distilled lessons generated by `rsi distill`
- `results_v2/RUN_SUMMARY.md` — this summary
