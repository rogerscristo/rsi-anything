# Lossless Compression Challenge (Pure JS)

A zero-dependency algorithmic discovery benchmark where an AI coding agent evolves a pure-JavaScript lossless codec in `codec.mjs` against a mixed-genre corpus (JSON logs, TypeScript source, CSV telemetry, and natural prose) split into train and unseen held-out validation payloads.

- **Starting seed (`seed.mjs` / `codec.mjs`)**: PackBits-style RLE baseline.
- **Score (`compositeScore`)**: `val_compression_ratio` (`val_raw_bytes / val_compressed_bytes`, higher is better).
- **Hard guardrails**: `bit_exact_roundtrip`, `runtime_under_5s`, `no_builtin_zlib_cheat`.
- **Artifact**: `out/train_traces.json` (per-sample train breakdown only).

## Files

- `codec.mjs` — **editable** codec (`export function compress(input)` / `export function decompress(input)`).
- `seed.mjs` — read-only copy of the naive RLE baseline for resetting.
- `corpus.mjs` — read-only deterministic train/val payload generator.
- `evaluate.mjs` — read-only strict roundtrip verifier & anti-cheat checker printing `EvaluationReport` JSON.
- `program.md` — concise agent playbook.

## Quick Start (Any Agent Harness)

```bash
cd challenges/lossless-compression
node evaluate.mjs
rsi init --name lossless-compression --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "naive RLE seed"
```

Then point your agent at `program.md` and let it iterate on `codec.mjs`. Finish with `rsi plot` and `rsi distill`.

## Reset

```bash
cp seed.mjs codec.mjs
rm -rf out .rsi
```
