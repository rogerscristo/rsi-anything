# Tiny ML Autoresearch (Fixed Wall-Clock Character LM)

An `autoresearch`-style fixed wall-clock training loop benchmark. Trains a small character-level language model on a bundled deterministic train/val corpus (`corpus.mjs`) within a strict 5-second wall-clock budget and independently verifies predicted next-character probability distributions on held-out validation text.

## Files

- `train.mjs` — **editable** zero-dep Node.js trainer (`trainAndEval(trainText, valText, budgetMs)`).
- `seed.mjs` — read-only unigram Laplace baseline (JS).
- `train.py` — **editable** optional Python trainer (PyTorch / MLX / NumPy ready; stdlib baseline).
- `seed.py` — read-only unigram Laplace baseline (Python).
- `corpus.mjs` — deterministic generator for structured technical logs, JSON records, and prose (24k train / 4k unseen-entity val).
- `evaluate.mjs` — read-only verifier that enforces wall-clock budget and independently checks probability validity and held-out `val_bpc`.
- `program.md` — concise agent playbook.

## Quick Start (Zero-Dep Node.js Mode)

```bash
cd challenges/tiny-ml-autoresearch
node evaluate.mjs
rsi init --name tiny-ml-autoresearch --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "unigram Laplace seed"
```

## Optional Python / PyTorch / MLX Mode

```bash
node evaluate.mjs --python
# or
RSI_ML_RUNTIME=python node evaluate.mjs
```

Set `RSI_PYTHON_BIN=/path/to/venv/bin/python` to point at a virtual environment containing PyTorch (CUDA/MPS), MLX (Apple Silicon), or NumPy. `seed.py` / `train.py` work out-of-the-box with Python stdlib alone.

## Guardrails & Score

- **Score**: `compositeScore = Number((10 - valBpc).toFixed(4))` (higher is better; exact `val_bpc` and `train_bpc` reported in `metrics`).
- **Guardrails**: `wall_clock_under_5s`, `finite_val_bpc`, `valid_probabilities`.

## Reset

```bash
cp seed.mjs train.mjs
cp seed.py train.py
rm -rf out .rsi
```
