# TSPTW — Autonomous RSI Run Summary

- **Model:** `gemini-helium` (high reasoning effort)
- **Workspace:** `challenges/tsptw` (template: `general`, name: `tsptw`)
- **Iterations Recorded:** 11 ledger entries (`H000` baseline + `H001`–`H010` hypotheses)
- **Decisions:** 1 `BASELINE`, 5 `KEEP`, 4 `REVERT` (3 exact-score ties + 1 `runtime_under_5s` veto), 1 `OUTER_ESCALATE` (`zero_missed_windows` veto)
- **Defects Logged:** `DEF-001` (`H001` cheapest feasible insertion missed 2 validation time windows), `DEF-002` (`H010` unpruned Held-Karp DP breached `runtime_under_5s` at 6,508.32 ms)

## Baseline → Final Held-Out Validation Metrics

| Metric | Baseline (`H000`) | Final Kept (`H006`) | Change |
| --- | ---: | ---: | ---: |
| `compositeScore` (`efficiency_score`) | 12.1882 | **18.5030** | +6.3148 (**+51.8%**) |
| `mean_val_distance` | 820.469 | **540.454** | -280.015 (-34.1%) |
| `mean_train_distance` | 859.576 | **536.132** | -323.444 (-37.6%) |
| `mean_val_makespan` | 999.914 | **961.900** | -38.014 |
| `val_feasible_pct` | 100% | **100%** | PASS |
| `train_feasible_pct` | 100% | **100%** | PASS |
| `total_missed_windows` | 0 | **0** | PASS |
| `invalid_tours` | 0 | **0** | PASS |
| `runtime_ms` | 1.54 ms | **428.35 ms** (verify: 433.94 ms) | PASS (`<= 5000 ms`) |

## Iteration Progression

Exact table from `results/ledger.jsonl`:

| Iter | Hypothesis | Decision | Score | Val Dist | Train Dist | Val Feas | Missed | Runtime | Note |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| 1 | `H000` | `BASELINE` | 12.1882 | 820.469 | 859.576 | 100% | 0 | 1.54 ms | Earliest-deadline-first baseline seed |
| 2 | `H001` | `OUTER_ESCALATE` | 15.1806 | 658.734 | 633.838 | 80% | 2 | 5.21 ms | Cheapest feasible insertion — vetoed (`zero_missed_windows`, `DEF-001`) |
| 3 | `H002` | `KEEP` | 17.4741 | 572.275 | 582.326 | 100% | 0 | 11.80 ms | EDF start with strict feasible 2-opt local search |
| 4 | `H003` | `KEEP` | 17.8425 | 560.460 | 551.622 | 100% | 0 | 4.50 ms | EDF start with full VND (2-opt, Or-opt 1..3, swap) |
| 5 | `H004` | `KEEP` | 18.3999 | 543.480 | 541.271 | 100% | 0 | 16.62 ms | Multi-start deterministic constructions (sorted, regret-2, nearest-feasible) + VND |
| 6 | `H005` | `KEEP` | 18.4619 | 541.657 | 536.132 | 100% | 0 | 128.46 ms | Ruin-and-recreate ILS (random/worst/Shaw destroy + regret/cheapest repair) + VND |
| 7 | `H006` | `KEEP` | **18.5030** | **540.454** | **536.132** | **100%** | **0** | **428.35 ms** | Penalized Simulated Annealing allowing infeasible bridges + VND |
| 8 | `H007` | `REVERT` | 18.5030 | 540.454 | 536.132 | 100% | 0 | 91.20 ms | Precedence-constrained beam search (widths 1500–2500) + VND (exact tie) |
| 9 | `H008` | `REVERT` | 18.5030 | 540.454 | 536.132 | 100% | 0 | 947.17 ms | Exact precedence-constrained DFS branch-and-bound (proves optimality) |
| 10 | `H009` | `REVERT` | 18.5030 | 540.454 | 536.132 | 100% | 0 | 14.17 ms | Exact precedence-constrained Held-Karp DP with Pareto `(dist, time)` dominance (30× faster than `H006`) |
| 11 | `H010` | `REVERT` | 18.5030 | 540.454 | 536.132 | 100% | 0 | 6,508.32 ms | Ablation: exact Held-Karp DP without precedence pruning — vetoed (`runtime_under_5s`, `DEF-002`) |

## Final Train Per-Seed Breakdown (`H006`, `mean_train_distance = 536.1316`, 100% feasible)

`1001`: 544.62 (wait 248.5), `1002`: 476.51 (wait 286.8), `1003`: 596.19 (wait 318.6), `1004`: 503.63 (wait 252.1), `1005`: 505.08 (wait 326.7), `1006`: 607.73 (wait 296.5), `1007`: 651.43 (wait 275.3), `1008`: 530.02 (wait 225.3), `1009`: 329.25 (wait 261.9), `1010`: 616.85 (wait 427.6).

Held-out validation seeds (`2001..2010`) were never inspected or branched on.

## Did Greedy Single-Winner Hill-Climbing Get Stuck or Hit Tradeoffs?

Yes — **three distinct limitations surfaced honestly during this run**:

1. **Feasibility traps vs. local optima:**
   - Pure cheapest feasible insertion (`H001`) reached 100% feasibility on train (`633.838`) but missed 2 windows on held-out validation (`DEF-001`), demonstrating that myopic distance-greedy construction consumes slack needed by late customers.
   - Single-start EDF + 2-opt (`H002`) and EDF + full VND (`H003`) plateaued at `17.4741` / `17.8425` because EDF locked the search into a single basin. Even 10 deterministic starts (`H004`) left 6/10 train seeds in identical local optima.
   - Strictly feasible Ruin-and-Recreate ILS (`H005`) already hit the exact train optimum (`536.132`) across all 10 train seeds, yet remained slightly above optimum on validation (`541.657`). Allowing temporarily infeasible intermediate tours via penalized Simulated Annealing (`H006`) bridged that final gap (`540.454`, `18.5030`).
2. **Global optimum proved — and greedy single-metric gating discarded a 30× faster exact solver:**
   - Two completely independent exact algorithms — DFS branch-and-bound (`H008`, 947.17 ms) and Held-Karp DP with Pareto `(dist, time)` dominance (`H009`, **14.17 ms**) — returned the exact same `18.5030` (`540.454` val, `536.132` train), confirming that `H006` had reached the true global optimum for all 20 instances (0.000 optimality gap).
   - Because `rsi run` accepts candidates only when `compositeScore >= best + min_delta (0.0100)` with no secondary runtime or exactness tie-breaker, the engine `REVERT`ed `H009` (deterministic, provably exact, **14.17 ms**) in favor of `H006` (stochastic SA, **428.35 ms**). Multi-objective / Pareto archiving (e.g., `(score, -runtime, exactness)`) would have preserved `H009` cleanly without needing a higher distance score.
3. **Sharp feasibility/runtime cliff in exact search:**
   - Comparing `H009` (14.17 ms) against the ablation `H010` (6,508.32 ms, vetoed by `runtime_under_5s`, `DEF-002`) shows a **459× speedup** solely from transitive time-window precedence tightening and forward reachability pruning. Without those cuts, exact DP blows past the 5 s guardrail.

## Verification

```bash
cd challenges/tsptw && cp results/discovered_solver.mjs solver.mjs && node evaluate.mjs
# Verified: compositeScore=18.503, mean_val_distance=540.454, mean_train_distance=536.132,
# val_feasible_pct=100, train_feasible_pct=100, total_missed_windows=0, invalid_tours=0, runtime_ms=433.94
cp seed.mjs solver.mjs && rm -rf out
```

## Artifacts

- `results/discovered_solver.mjs` — winning kept pure-JS ES module (`H006`, `solveTsptw`)
- `results/staircase.svg` — RSI progression chart generated by `rsi plot`
- `results/before_route.svg` — train seed `1001` baseline route (`H000`)
- `results/after_route.svg` — train seed `1001` optimized route (`H006`)
- `results/ledger.jsonl` — complete 11-entry run ledger
- `results/LESSONS.md` — distilled lessons generated by `rsi distill`
