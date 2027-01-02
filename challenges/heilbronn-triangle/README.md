# Heilbronn Triangle Challenge (`n = 11`)

A zero-dependency geometric optimization benchmark inspired by AlphaEvolve and OpenEvolve. An AI coding agent mutates `solution.mjs` against the read-only verifier `evaluate.mjs` to place 11 points inside a unit-area equilateral triangle, maximizing the area of the smallest triangle formed by any triple of points.

- **Triangle geometry**: vertices `(0, 0)`, `(b, 0)`, `(b/2, h)` with `b = sqrt(4 / sqrt(3))`, `h = sqrt(sqrt(3))`, `area = 1.0`.
- **Starting seed (`seed.mjs` / `solution.mjs`)**: 11 points on an inscribed circle (well below optimal, zero collinear triples).
- **Known literature SOTA**: `~0.0365`.
- **Visual artifact**: each run writes a dark-mode SVG to `out/iter_<iter>_heilbronn.svg` and `out/latest_heilbronn.svg`, highlighting the minimum-area triangle in red/amber.

## Files

- `solution.mjs` — **editable** placement algorithm (`export function placePoints(n = 11)`).
- `seed.mjs` — read-only copy of the baseline for resetting.
- `evaluate.mjs` — read-only verifier printing `EvaluationReport` JSON.
- `program.md` — concise agent playbook.

## Quick Start (Any Agent Harness)

```bash
cd challenges/heilbronn-triangle
node evaluate.mjs
rsi init --name heilbronn-triangle --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "inscribed circle seed"
```

Then point your agent at `program.md` and let it iterate on `solution.mjs`. Finish with `rsi plot` and `rsi distill`.

## Reset

```bash
cp seed.mjs solution.mjs
rm -rf out .rsi
```
