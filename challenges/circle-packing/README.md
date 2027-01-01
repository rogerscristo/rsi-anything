# Circle Packing Challenge (`n = 26`)

An open-ended, zero-dependency benchmark inspired by AlphaEvolve, OpenEvolve, and ShinkaEvolve. An AI coding agent mutates real packing code in `solution.mjs` against the read-only verifier `evaluate.mjs` to maximize the sum of radii of 26 non-overlapping circles inside `[0, 1] x [0, 1]`.

- **Starting seed (`seed.mjs` / `solution.mjs`)**: uniform grid (`sum_radii = 2.166667`, `coverage = 56.72%`).
- **Known literature SOTA**: `~2.635`.
- **Visual artifact**: each run writes a dark-mode SVG to `out/iter_<iter>_packing.svg` and `out/latest_packing.svg` (red dashed lines highlight any overlapping pairs).

## Files

- `solution.mjs` — **editable** algorithm (`export function packCircles(n = 26)`).
- `seed.mjs` — read-only copy of the naive baseline for resetting.
- `evaluate.mjs` — read-only strict verifier printing `EvaluationReport` JSON.
- `program.md` — concise agent playbook.

## Quick Start (Any Agent Harness)

Works identically in Claude Code, Codex, Cursor, Antigravity, OpenCode, or any CLI agent:

```bash
cd challenges/circle-packing
node evaluate.mjs                          # smoke-test the seed & generate out/latest_packing.svg
rsi init --name circle-packing --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "naive grid seed"
```

Then point your agent at `program.md` and let it iterate on `solution.mjs`. Finish with `rsi plot` and `rsi distill`.

## Reset

```bash
cp seed.mjs solution.mjs
rm -rf out .rsi
```
