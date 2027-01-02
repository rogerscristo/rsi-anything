# Tiny ML Autoresearch — Agent Playbook

You are running an `autoresearch`-style fixed wall-clock training loop benchmark. Evolve a character-level language model under a hard 5-second wall-clock budget to minimize held-out validation bits-per-character (`val_bpc`).

- **Baseline seed**: unigram counts with Laplace (+1) smoothing (`train.mjs` and `train.py`).
- **Objective**: maximize `compositeScore = Number((10 - valBpc).toFixed(4))` (lower `val_bpc` => higher score).

## Hard Rules

1. **NEVER edit `evaluate.mjs`, `corpus.mjs`, `seed.mjs`, or `seed.py`.**
2. **Edit ONLY `train.mjs`** (default Node.js mode) **or `train.py`** (optional `--python` mode).
3. Keep exported signature in `train.mjs`:
   - `export function trainAndEval(trainText, valText, budgetMs)` -> `{ vocab, predictProbs(context), modelName, params }`
4. **Stay strictly valid:**
   - `wall_clock_under_5s`: training completes within `5000ms`
   - `finite_val_bpc`: `val_bpc` is finite and `> 0`
   - `valid_probabilities`: every distribution is strictly positive and sums to `1` (`|sum - 1| <= 1e-3`)

## Iteration Loop

1. Run evaluation and inspect `out/train_traces.json` for train BPC broken down by character class (`alpha`, `digit`, `whitespace`, `punctuation`).
2. Test a single clean modeling hypothesis:
   - Bigram / trigram / higher-order interpolated n-gram smoothing (Witten-Bell, Kneser-Ney, PPM).
   - Hashed context n-gram logistic regression with SGD/Adam in `Float64Array`.
   - Tiny character MLP/GRU in pure JS (or PyTorch / MLX in `train.py`).
   - Tune context depth, discounting parameters, and learning-rate schedule inside `budgetMs`.
3. Run:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
   (Or with Python: `rsi run --exec "node evaluate.mjs --python" --label "<short hypothesis>"`.)
4. **If KEEP**: commit `train.mjs` (or `train.py`) with the `val_bpc` and `compositeScore` delta.
5. **If REVERT**: restore from `seed.mjs` (or `seed.py`).
6. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
