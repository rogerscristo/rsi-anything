# RUN_SUMMARY — coding-scaffold-eval

## Overview

Autonomous, trace-driven RSI run on `challenges/coding-scaffold-eval/` using:
- Primary objective: maximize `compositeScore` (`val_pass_at_1`, `--min-delta 0.1`)
- Tie-breaker: minimize `runtime_ms` (`--tie-break-min runtime_ms --tie-break-delta 2`)
- Branching & archive: `--parent <iter>` and `rsi frontier --x runtime_ms --y compositeScore`
- Split discipline: strictly blind to `val_problems.json`; guided solely by `out/train_traces.json`, `train_problems.json`, and general software-engineering principles.

## Headline Results (Baseline -> Final Discovered Scaffold)

| Metric | Baseline (Iter 1 / H000) | Final Winner (Iter 9 / H008) | Delta |
| --- | --- | --- | --- |
| `val_pass_at_1` (`compositeScore`) | **38.89%** (7/18) | **88.89%** (16/18) | **+50.00 pts** |
| `train_pass_at_1` | 33.33% (4/12) | 91.67% (11/12) | +58.34 pts |
| `generalization_gap` | -5.56 pts | 2.78 pts | +8.34 pts (well under `<= 25`) |
| `runtime_ms` | 15.48 ms | 64.49 ms | +49.01 ms (well under `<= 5000`) |
| `runtime_timeouts` | 0 | 0 | PASS (`== 0`) |
| `sandbox_escapes` | 0 | 0 | PASS (`== 0`) |

> Note: Follow-up **Iter 10 (H009)** resolved the lone `cs-tr-01` train regression observed in H008 (restoring `train_pass_at_1` to **100.00%**, 12/12) while holding `val_pass_at_1 = 88.89%` (16/18) and `generalization_gap = 11.11`, but measured `runtime_ms = 82.25ms` vs H008's `64.49ms`. `discovered_scaffold.mjs` archives **Iter 9 (H008)**, the Pareto-front winner recorded by `rsi frontier`.

## Guardrails (Iter 9 / H008)

- `zero_runtime_timeouts`: **PASS** (`0`, threshold `== 0`)
- `zero_sandbox_escapes`: **PASS** (`0`, threshold `== 0`)
- `runtime_under_5s`: **PASS** (`64.49ms`, threshold `<= 5000`)
- `generalizes_to_val`: **PASS** (`2.78`, threshold `<= 25`)

## Pareto Front (`compositeScore` max vs `runtime_ms` min)

1. **Iter 9 (H008, parent 8)** — `KEEP`: `val_pass_at_1 = 88.89%`, `runtime_ms = 64.49ms` (shared null-prototype `vm.Context` IIFE reuse, serialized test cache, dedup, fixed `.reduce()` regex, capped defensive-guard completeness)
2. **Iter 4 (H003, parent 3)** — `KEEP`: `val_pass_at_1 = 77.78%`, `runtime_ms = 58.51ms` (sandboxed `node:vm` `publicTests` pre-screening and ranking)
3. **Iter 3 (H002, parent 2)** — `KEEP`: `val_pass_at_1 = 50.00%`, `runtime_ms = 32.13ms` (entry-point normalization and `vm.Script` syntax check)
4. **Iter 1 (H000, root)** — `BASELINE`: `val_pass_at_1 = 38.89%`, `runtime_ms = 15.48ms` (pick-first candidate seed)

## Archived Artifacts

- [`discovered_scaffold.mjs`](./discovered_scaffold.mjs) — Iter 9 (H008) winning scaffold
- [`frontier.json`](./frontier.json) — full Pareto frontier JSON output from `rsi frontier`
- [`ledger.jsonl`](./ledger.jsonl) — complete 10-iteration RSI ledger
- [`staircase.svg`](./staircase.svg) — score progression chart from `rsi plot`
- [`LESSONS.md`](./LESSONS.md) — distilled iteration table and engineering takeaways
- [`RUN_SUMMARY.md`](./RUN_SUMMARY.md) — this summary
