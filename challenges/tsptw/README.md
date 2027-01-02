# TSPTW Challenge (18 Customers + Depot)

A zero-dependency combinatorial optimization benchmark on the Traveling Salesman Problem with Time Windows (TSPTW). An AI coding agent evolves `solver.mjs` against deterministic Mulberry32-generated instances in `generator.mjs` (10 train seeds `1001..1010` + 10 unseen validation seeds `2001..2010`).

- **Starting seed (`seed.mjs` / `solver.mjs`)**: Earliest Deadline First (EDF).
- **Score (`compositeScore`)**: `10000 / mean_val_distance` (higher is better).
- **Hard guardrails**: `valid_tour`, `zero_missed_windows` (all 20 instances), `runtime_under_5s`.
- **Artifacts**: `out/train_traces.json` (train split only; val tours are never leaked) and `out/latest_route.svg` (dark-mode visualization of train seed `1001`).

## Files

- `solver.mjs` — **editable** solver (`export function solveTsptw(instance)`).
- `seed.mjs` — read-only copy of the EDF baseline for resetting.
- `generator.mjs` — read-only deterministic instance generator & tour verifier.
- `evaluate.mjs` — read-only verifier printing `EvaluationReport` JSON.
- `program.md` — concise agent playbook.

## Quick Start (Any Agent Harness)

```bash
cd challenges/tsptw
node evaluate.mjs
rsi init --name tsptw --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "EDF seed"
```

Then point your agent at `program.md` and let it iterate on `solver.mjs`. Finish with `rsi plot` and `rsi distill`.

## Reset

```bash
cp seed.mjs solver.mjs
rm -rf out .rsi
```
