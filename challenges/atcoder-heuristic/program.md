# AtCoder Heuristic (AHC / ALE-Bench Style) — Agent Playbook

You are evolving a fast, deterministic heuristic solver in `solver.mjs` for a 12x12 Grid Delivery & Warehouse Routing contest (capacity `3`, `18` pickup/drop-off orders, `180`-step budget), scored on **10 unseen held-out validation seeds** (`2001..2010`) alongside **10 train seeds** (`1001..1010`).

- **Baseline seed**: FIFO 1-at-a-time BFS shortest path delivery.
- **Objective**: maximize `compositeScore` (= `val_mean_score`).

## Hard Rules

1. **NEVER edit `engine.mjs`, `evaluate.mjs`, or `seed.mjs`.**
2. **Edit ONLY `solver.mjs`.** Keep the exported signature `export function solveGridDelivery(instance)`. You may import read-only helpers like `bfsPath` from `./engine.mjs`.
3. **Zero external dependencies.** Pure JavaScript ES module.
4. **No overfitting / seed hardcoding.** Do not inspect or branch on `instance.seed`.
5. **Stay strictly valid:**
   - `valid_actions`: emit only `"U"`, `"D"`, `"L"`, `"R"`, `"PICK"`, `"DROP"`, `"WAIT"` with legal grid moves and valid picks/drops
   - `within_step_limit`: `actions.length <= instance.maxSteps` (`180`)
   - `runtime_under_5s`: all 20 instances must solve and simulate within `5000 ms`
   - `generalizes_to_val`: `val_mean_score >= train_mean_score * 0.65`

## Iteration Loop

1. Inspect per-seed train results in `out/train_traces.json` (`score`, `delivered`, `stepsUsed`, `runtimeMs`). Held-out validation traces are never exported.
2. Hypothesize an algorithmic improvement in `solver.mjs` (all-pairs BFS distance cache, nearest-neighbor order selection, capacity-3 pickup/dropoff batching, greedy insertion, beam search, simulated annealing over task sequences, ruin-and-recreate / LNS within the 5s budget).
3. Run:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
4. **If KEEP**: commit `solver.mjs` with the score delta.
5. **If REVERT**: revert `solver.mjs` (`git checkout -- solver.mjs`). Log illegal-action, step-limit, or overfitting defects with `rsi defect add`.
6. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
