# Circle Packing — L-Shape + Pillar (`n = 26`)

An anti-contamination, zero-dependency geometric optimization benchmark where no published coordinates exist in any LLM pretraining corpus. An AI coding agent mutates real packing code in `solution.mjs` against the read-only verifier `evaluate.mjs` to maximize the sum of radii of 26 non-overlapping variable-radius circles inside a **non-convex L-shaped domain with a forbidden circular pillar**.

## Geometry

- **Outer bounding box:** `[0, 1] x [0, 1]`
- **Forbidden cut-out notch:** `(0.55, 1.0] x (0.55, 1.0]` (exact signed distance from circle center to `[0.55, 1] x [0.55, 1]` must be `>= r - 1e-9` and center outside the notch)
- **Forbidden circular pillar:** center `(0.28, 0.28)`, radius `0.11` (`hypot(x - 0.28, y - 0.28) >= r + 0.11 - 1e-9`)
- **Valid area:** `1 - 0.45² - π · 0.11² ≈ 0.759487`
- **Visual artifact:** each run writes a dark-mode SVG to `out/iter_<iter>_lshape.svg` and `out/latest_lshape.svg`, rendering the L-shape boundary, hatched forbidden notch, amber/red pillar, and all 26 circles (red dashed lines mark any overlaps).

## Files

- `solution.mjs` — **editable** algorithm (`export function packCircles(n = 26)`).
- `seed.mjs` — read-only copy of the naive uniform-grid baseline for resetting.
- `evaluate.mjs` — read-only strict verifier printing `EvaluationReport` JSON.
- `program.md` — concise agent playbook.

## Quick Start (Any Agent Harness)

```bash
cd challenges/circle-packing-lshape
node evaluate.mjs                          # smoke-test the seed & generate out/latest_lshape.svg
rsi init --name circle-packing-lshape --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "naive grid seed"
```

Then point your agent at `program.md` and let it iterate on `solution.mjs`. Finish with `rsi plot` and `rsi distill`.

## Reset

```bash
cp seed.mjs solution.mjs
rm -rf out .rsi
```
