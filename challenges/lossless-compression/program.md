# Lossless Compression — Agent Playbook

You are evolving a **pure JavaScript** lossless compression kernel in `codec.mjs`, evaluated on a deterministic mixed corpus (JSON logs, TypeScript source, CSV telemetry, natural prose) split into 4 train samples and 4 unseen held-out validation samples.

- **Baseline seed**: PackBits-style Run-Length Encoding (RLE).
- **Objective**: maximize `compositeScore` (= `val_compression_ratio = val_raw_bytes / val_compressed_bytes`; higher is better).

## Hard Rules

1. **NEVER edit `corpus.mjs`, `evaluate.mjs`, or `seed.mjs`.**
2. **Edit ONLY `codec.mjs`.** Keep the exported signatures:
   - `export function compress(input)` (`Uint8Array -> Uint8Array`)
   - `export function decompress(input)` (`Uint8Array -> Uint8Array`)
3. **Pure JavaScript only.** No `node:zlib`, `CompressionStream`, `DecompressionStream`, `node:fs`, `child_process`, or external dependencies.
4. **Stay stateless across calls.** `evaluate.mjs` decompresses samples in reverse order and checks exact bytes.
5. **Stay strictly valid:**
   - `bit_exact_roundtrip`: every byte of every train & val payload matches after `decompress(compress(x))`
   - `runtime_under_5s`: all compress + decompress passes finish within `5000 ms`
   - `no_builtin_zlib_cheat`: no disallowed built-in compression references in `codec.mjs`

## Iteration Loop

1. Inspect per-sample train compression stats in `out/train_traces.json` (`json`, `typescript`, `csv`, `prose`).
2. Hypothesize an algorithmic improvement in `codec.mjs` (LZ77/LZSS with hash-chain or lazy matching, LZ4-style token framing, canonical Huffman coding for literals/lengths/distances, BWT + MTF + RLE + entropy coding, adaptive range coding / rANS, or lightweight context modeling).
3. Run:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
4. **If KEEP**: commit `codec.mjs` with the score delta.
5. **If REVERT**: revert `codec.mjs` (`git checkout -- codec.mjs`). Log roundtrip/timeout defects with `rsi defect add`.
6. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
