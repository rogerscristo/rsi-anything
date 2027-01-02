# AtCoder Heuristic Challenge (Grid Delivery & Warehouse Routing)

A zero-dependency AHC / ALE-Bench style optimization benchmark. An AI coding agent evolves `solver.mjs` on a 12x12 obstacle grid with carry capacity `3`, `18` pickup/drop-off orders, and a fixed `180`-step budget across 10 train seeds (`1001..1010`) and 10 unseen validation seeds (`2001..2010`).

- **Starting seed (`seed.mjs` / `solver.mjs`)**: FIFO 1-at-a-time BFS shortest path.
- **Score (`compositeScore`)**: `val_mean_score` across the 10 unseen validation seeds.
- **Hard guardrails**: `valid_actions`, `within_step_limit`, `runtime_under_5s`, `generalizes_to_val`.
- **Artifact**: `out/train_traces.json` (train split summary only; val traces are never leaked).

## Files

- `solver.mjs` — **editable** solver (`export function solveGridDelivery(instance)`).
- `seed.mjs` — read-only copy of the baseline for resetting.
- `engine.mjs` — read-only deterministic grid simulator & `bfsPath` helper.
- `evaluate.mjs` — read-only verifier printing `EvaluationReport` JSON.
- `program.md` — concise agent playbook.

## Quick Start (Any Agent Harness)

```bash
cd challenges/atcoder-heuristic
node evaluate.mjs
rsi init --name atcoder-heuristic --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "FIFO BFS seed"
```

Then point your agent at `program.md` and let it iterate on `solver.mjs`. Finish with `rsi plot` and `rsi distill`.

## Swapping in an Official AtCoder / ALE-Bench Verifier

To score against an official Rust/C++/Python AHC or ALE-Bench visualizer/tester binary instead of the built-in simulator, point `RSI_EXTERNAL_VERIFIER` at a thin 10-line wrapper that runs your solver + external verifier and prints the same `EvaluationReport` JSON:

```js
// wrapper.mjs
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { solveGridDelivery } from "./solver.mjs";

const verifier = process.env.RSI_EXTERNAL_VERIFIER; // e.g. "./target/release/vis"
const actions = solveGridDelivery(JSON.parse(execFileSync(verifier, ["--dump-input"], { encoding: "utf8" })));
writeFileSync("/tmp/ahc_out.txt", actions.join("\n") + "\n");
const score = Number(execFileSync(verifier, ["--input", "in/0000.txt", "--output", "/tmp/ahc_out.txt"], { encoding: "utf8" }).match(/Score\s*=\s*(\d+)/)?.[1] ?? 0);
console.log(JSON.stringify({ compositeScore: score, metrics: { score }, guardrails: [{ name: "external_verifier", passed: score > 0, nonCircular: true, value: score, threshold: "> 0", detail: `AHC score=${score}` }], bottlenecks: [], graderVersion: "1.0.0", summary: `score=${score}`, timestamp: new Date().toISOString() }));
```

Then run `RSI_EXTERNAL_VERIFIER=./target/release/vis rsi run --exec "node wrapper.mjs" --label "ahc run"`.

## Reset

```bash
cp seed.mjs solver.mjs
rm -rf out .rsi
```
