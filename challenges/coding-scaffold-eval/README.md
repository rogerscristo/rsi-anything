# Coding Scaffold Eval (MBPP / HumanEval / LiveCodeBench Wrapper)

An external-benchmark-ready, zero-dependency coding scaffold challenge. An AI agent evolves `scaffold.mjs` (candidate extraction, static safety checks, entry-point normalization, and public-test-guided selection/repair) using train failure traces (`out/train_traces.json`) while scored blindly on 18 unseen held-out validation problems (`val_problems.json`).

## Files

- `scaffold.mjs` — **editable** scaffold (`selectAndRepair(problem, candidates)`).
- `seed.mjs` — read-only naive baseline (`return candidates[0]`).
- `train_problems.json` — 12 bundled train problems (traces written to `out/train_traces.json`).
- `val_problems.json` — 18 bundled unseen held-out validation problems (never leaked to traces).
- `evaluate.mjs` — read-only strict `node:vm` sandboxed verifier with timeouts and escape detection.
- `program.md` — concise agent playbook.

## Quick Start (Zero Dependencies)

```bash
cd challenges/coding-scaffold-eval
node evaluate.mjs
rsi init --name coding-scaffold-eval --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "naive candidates[0] seed"
```

## External Dataset Mode (MBPP / HumanEval / LiveCodeBench JSONL)

Supply an external JSONL file via `RSI_DATASET_PATH` or `--dataset`:

```bash
RSI_DATASET_PATH=/path/to/problems.jsonl node evaluate.mjs
# or
node evaluate.mjs --dataset /path/to/problems.jsonl
```

Expected JSONL format (one JSON object per line):

```json
{
  "id": "mbpp-101",
  "source": "mbpp",
  "entryPoint": "clamp",
  "prompt": "Return x clamped to [lo, hi].",
  "signature": "function clamp(x, lo, hi)",
  "publicTests": [{ "args": [5, 0, 10], "expected": 5 }],
  "hiddenTests": [{ "args": [15, 0, 10], "expected": 10 }],
  "candidates": ["function clamp(x, lo, hi) { ... }"],
  "split": "val"
}
```

Aliases `task_id`, `entry_point`, `text`, `public_tests`, `hidden_tests`, and `canonical_solution` are also accepted. If `split` is omitted, records are deterministically split 40% train / 60% val.

## Guardrails & Score

- **Score**: `compositeScore = val_pass_at_1` (`0..100`).
- **Guardrails**: `zero_runtime_timeouts`, `zero_sandbox_escapes`, `runtime_under_5s`, `generalizes_to_val`.

## Reset

```bash
cp seed.mjs scaffold.mjs
rm -rf out .rsi
```
