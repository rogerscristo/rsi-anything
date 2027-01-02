#!/usr/bin/env python3
"""Optional Python/PyTorch/MLX starter trainer for tiny-ml-autoresearch.

Runs out-of-the-box with Python stdlib only (unigram Laplace baseline).
Swap in PyTorch (CUDA/MPS), MLX (Apple Silicon), or NumPy inside `train_and_eval`
as long as you honor `budget_ms` and return the JSON contract printed at the end.
"""

from __future__ import annotations

import argparse
import json
import math
import time


def train_and_eval(train_text: str, val_text: str, vocab: list[str], budget_ms: int) -> dict:
    del budget_ms
    t0 = time.perf_counter()

    char_to_idx = {ch: i for i, ch in enumerate(vocab)}
    counts = [1.0] * len(vocab)  # Laplace +1 smoothing
    for ch in train_text:
        idx = char_to_idx.get(ch)
        if idx is not None:
            counts[idx] += 1.0

    total = sum(counts)
    probs = [c / total for c in counts]
    prob_sum = sum(probs)
    min_prob = min(probs)
    max_sum_err = abs(prob_sum - 1.0)

    train_ms = (time.perf_counter() - t0) * 1000.0

    # Score train slice (first 4000 chars) and full val_text.
    train_slice = train_text[:4000]
    train_nll = 0.0
    for ch in train_slice:
        train_nll += -math.log2(probs[char_to_idx[ch]])
    train_bpc = train_nll / max(len(train_slice), 1)

    target_probs = [probs[char_to_idx[ch]] for ch in val_text]
    val_nll = sum(-math.log2(p) for p in target_probs)
    val_bpc = val_nll / max(len(val_text), 1)

    return {
        "model_name": "python-unigram-laplace-baseline",
        "backend": "python-stdlib",
        "params": len(vocab),
        "vocab": vocab,
        "train_ms": round(train_ms, 2),
        "train_bpc": round(train_bpc, 6),
        "val_bpc": round(val_bpc, 6),
        "min_prob": min_prob,
        "max_sum_err": max_sum_err,
        "target_probs": target_probs,
        "prob_sums": [prob_sum] * len(val_text),
    }


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", required=True, help="Path to JSON containing trainText, valText, vocab")
    parser.add_argument("--budget-ms", type=int, default=5000)
    args = parser.parse_args()

    with open(args.data, "r", encoding="utf-8") as fh:
        payload = json.load(fh)

    result = train_and_eval(
        payload["trainText"],
        payload["valText"],
        payload["vocab"],
        args.budget_ms,
    )
    print(json.dumps(result))


if __name__ == "__main__":
    main()
