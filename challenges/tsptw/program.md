# TSPTW — Agent Playbook

You are evolving a fast, deterministic Traveling Salesman Problem with Time Windows (TSPTW) solver in `solver.mjs`, evaluated on **10 train seeds** (`1001..1010`) and **10 unseen held-out validation seeds** (`2001..2010`), each with 18 customers plus depot `0`.

- **Baseline seed**: Earliest Deadline First (`sort` by ascending `latest`).
- **Objective**: maximize `compositeScore` (= `10000 / mean_val_distance`; higher is better).

## Hard Rules

1. **NEVER edit `generator.mjs`, `evaluate.mjs`, or `seed.mjs`.**
2. **Edit ONLY `solver.mjs`.** Keep the exported signature `export function solveTsptw(instance)`.
3. **Zero external dependencies.** Pure JavaScript ES module.
4. **No overfitting / seed hardcoding.** Do not inspect or branch on `instance.seed`.
5. **Stay strictly valid:**
   - `valid_tour`: return a permutation of `1..instance.numCustomers` (depot `0` is implicit)
   - `zero_missed_windows`: zero missed deadlines across all 20 train & validation instances
   - `runtime_under_5s`: all 20 instances must solve and verify in `<= 5000 ms`

## Iteration Loop

1. Inspect train-only diagnostics in `out/train_traces.json` and visually inspect train seed `1001` in `out/latest_route.svg` (cyan = direct, amber = waiting, red dashed = missed window). Held-out validation tours are never exported.
2. Hypothesize an algorithmic improvement in `solver.mjs` (cheapest feasible insertion, regret insertion, time-window-aware 2-opt, Or-opt / relocate / swap local search, forward time-slack feasibility checking, simulated annealing, iterated local search / LNS, dynamic programming / beam search).
3. Run:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
4. **If KEEP**: commit `solver.mjs` with the score delta.
5. **If REVERT**: revert `solver.mjs` (`git checkout -- solver.mjs`). Log feasibility or timeout issues with `rsi defect add`.
6. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
