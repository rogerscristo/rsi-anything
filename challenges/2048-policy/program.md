# 2048 Policy — Agent Playbook

You are evolving a fast, deterministic 2048 move-selection policy in `policy.mjs` scored on **10 unseen held-out validation seeds** (2001–2010), while also reporting 10 train seeds (1001–1010).

- **Baseline seed**: fixed priority `["up", "left", "right", "down"]`.
- **Objective**: maximize `compositeScore` (= `valMeanScore`).

## Hard Rules

1. **NEVER edit `game.mjs`, `evaluate.mjs`, or `seed.mjs`.**
2. **Edit ONLY `policy.mjs`.** Keep the exported signature `export function chooseMove(board, legalMoves)`. You may import read-only helpers like `step` / `getLegalMoves` from `./game.mjs`.
3. **Zero external dependencies.** Pure JavaScript ES module.
4. **Stay strictly valid:**
   - `zero_illegal_moves`: always return a direction present in `legalMoves`
   - `runtime_under_5s`: all 20 full games must finish in `<= 5000 ms`
   - `generalizes_to_val`: `valMeanScore >= trainMeanScore * 0.65`

## Iteration Loop

1. Inspect per-seed results in `out/iter_<iter>_games.json` and the `EvaluationReport` metrics (`val_mean_score`, `val_median_score`, `val_max_tile`, `pct_reached_1024`, `pct_reached_2048`, `runtime_ms`).
2. Hypothesize an improvement in `policy.mjs` (empty-cell bonus, corner anchoring, snake weight matrix, monotonicity, smoothness, merge potential, shallow expectimax with adaptive depth and transposition table).
3. Run:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
4. **If KEEP**: commit `policy.mjs` with the score delta.
5. **If REVERT**: revert `policy.mjs` (`git checkout -- policy.mjs`). Log any illegal-move, timeout, or overfitting failure with `rsi defect add`.
6. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
