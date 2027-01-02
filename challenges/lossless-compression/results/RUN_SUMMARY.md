# Lossless Compression — Autonomous RSI Run Summary

## Result Overview

- **Baseline (Iter 1, H000):** PackBits-style RLE
  - `compositeScore` (`val_compression_ratio`): **1.0019** (`60067 -> 59953 B`)
  - `train_compression_ratio`: **1.0020** (`59222 -> 59104 B`)
  - `runtime_ms`: **4.38 ms** (`compress_ms=2.27`, `decompress_ms=1.35`)
- **Best (Iter 14, H012):** Stateless dual-codec container (`PPM-SEE Order-12` + `BWT + MTF-1 + Context-Adaptive 32-bit Binary Range Coder`)
  - `compositeScore` (`val_compression_ratio`): **9.9006** (`60067 -> 6067 B`, **+8.8987 / 9.88x baseline ratio**)
  - `train_compression_ratio`: **9.7197** (`59222 -> 6093 B`)
  - `runtime_ms` (ledger): **212.94 ms** (`compress_ms=138.29`, `decompress_ms=74.02`)
  - `runtime_ms` (final standalone verify): **200.95 ms** (`compress_ms=133.07`, `decompress_ms=67.33`, `val_throughput_mb_s=0.7`)
- **Guardrails (Final Verify):**
  - `bit_exact_roundtrip`: **PASS** (`0` failures across all 8 train + val payloads)
  - `runtime_under_5s`: **PASS** (`200.95 ms <= 5000 ms`)
  - `no_builtin_zlib_cheat`: **PASS** (`0` forbidden references; pure JS only)
- **RSI Config:** `--min-delta 0.005 --tie-break-min runtime_ms --tie-break-delta 5`
- **Iterations:** 15 total (1 `BASELINE`, 7 `KEEP`, 6 `REVERT`, 1 `OUTER_ESCALATE`)

## Full Iteration Ledger

| Iter | Parent | Hypothesis | Title | Decision | `compositeScore` | `train_ratio` | `val_bytes` | `runtime_ms` | Failures |
|---:|---:|---|---|---|---:|---:|---:|---:|---:|
| 1 | - | H000 | PackBits RLE baseline seed | BASELINE | 1.0019 | 1.0020 | 59953 | 4.38 | 0 |
| 2 | 1 | H001 | Fast LZ4-style byte-aligned LZ77 | KEEP | 4.4900 | 4.4458 | 13378 | 3.43 | 0 |
| 3 | 2 | H002 | LZ77 3-byte hash chains + lazy matching + compact LZSS | KEEP | 5.8780 | 5.7902 | 10219 | 9.92 | 0 |
| 4 | 3 | H003 | LZ77 + Canonical Huffman (DEFLATE-style) | KEEP | 7.7596 | 7.6238 | 7741 | 14.84 | 0 |
| 5 | 4 | H004 | Optimal backward-DP LZ77 (Zopfli-lite) + Canonical Huffman | OUTER_ESCALATE | 0.0000 | 0.0000 | 0 | 90.99 | 8 |
| 6 | 4 | H004b | Optimal backward-DP LZ77 (Zopfli-lite) + Canonical Huffman (null-guard fix) | KEEP | 8.2272 | 8.0805 | 7301 | 171.37 | 0 |
| 7 | 1 | H005 | BWT + MTF + RUNA/RUNB RLE0 + Canonical Huffman (bzip2-style) | REVERT | 7.7197 | 7.6425 | 7781 | 26.30 | 0 |
| 8 | 7 | H006 | BWT + MTF-1 + Context-Adaptive 32-bit Binary Range Coder | KEEP | 8.3473 | 8.2356 | 7196 | 30.91 | 0 |
| 9 | 6 | H007 | LZMA-lite (rep0-3, 12-state ctx, match-byte lits, 32-bit RC) | REVERT | 7.9951 | 7.8711 | 7513 | 16.93 | 0 |
| 10 | 8 | H008 | PPMd-lite Order-5 exact trie + Method-D escape + exclusion + 32-bit RC | REVERT | 8.2126 | 8.0127 | 7314 | 89.02 | 0 |
| 11 | 10 | H009 | PPM-SEE Order-8 exact trie + binary SEE + 0-bit deterministic coding | KEEP | 9.5755 | 9.3395 | 6273 | 205.11 | 0 |
| 12 | 11 | H010 | PPM-SEE Order-8 + Exact Match Predictor (LZP/PPM hybrid) | REVERT | 7.8335 | 7.6663 | 7668 | 164.47 | 0 |
| 13 | 11 | H011 | PPM-SEE Order-12 + rate-4 deterministic SEE + prevEsc + faster rescale | KEEP | 9.7117 | 9.4937 | 6185 | 258.83 | 0 |
| 14 | 13 | H012 | Stateless dual-codec container (PPM-SEE Order-12 + BWT-MTF1-RC) | KEEP | 9.9006 | 9.7197 | 6067 | 212.94 | 0 |
| 15 | 14 | H013 | Dual-codec: PPM-SEE Order-12 + BWT-WFC-RC (rate-4 isZero) | REVERT | 9.7117 | 9.4937 | 6185 | 237.28 | 0 |

## Pareto Frontier (`compositeScore` max vs `runtime_ms` min)

14/15 eligible runs yielded **7 Pareto-optimal points**:

| Iter | Parent | Decision | `compositeScore` | `runtime_ms` | Hypothesis |
|---:|---:|---|---:|---:|---|
| 14 | 13 | KEEP | 9.9006 | 212.94 | `[H012]` Stateless dual-codec container (PPM-SEE Order-12 + BWT-MTF1-RC) |
| 11 | 10 | KEEP | 9.5755 | 205.11 | `[H009]` PPM-SEE Order-8 exact trie + binary SEE + 0-bit deterministic coding |
| 8 | 7 | KEEP | 8.3473 | 30.91 | `[H006]` BWT + MTF-1 + Context-Adaptive 32-bit Binary Range Coder |
| 9 | 6 | REVERT | 7.9951 | 16.93 | `[H007]` LZMA-lite (rep0-3, 12-state ctx, match-byte lits, 32-bit RC) |
| 4 | 3 | KEEP | 7.7596 | 14.84 | `[H003]` LZ77 + Canonical Huffman (DEFLATE-style) |
| 3 | 2 | KEEP | 5.8780 | 9.92 | `[H002]` LZ77 3-byte hash chains + lazy matching + compact LZSS |
| 2 | 1 | KEEP | 4.4900 | 3.43 | `[H001]` Fast LZ4-style byte-aligned LZ77 |

## Train Split Progression (`out/train_traces.json` only)

| Sample | Raw B | H000 (RLE) | H001 (LZ4) | H003 (DEFLATE) | H004b (Zopfli) | H006 (BWT-RC) | H008 (PPM-5) | H011 (PPM-12) | H012 (Dual) |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `train_json_logs` | 14833 | 14936 | 3493 | 2026 | 1883 | 1856 | 1735 | 1540 | **1540 (9.63x)** |
| `train_ts_source` | 17861 | 17664 | 1867 | 1111 | 1088 | 1176 | 1379 | 847 | **847 (21.09x)** |
| `train_csv_telemetry` | 12737 | 12605 | 6597 | 3741 | 3483 | 2991 | 3120 | 3136 | **2991 (4.26x)** |
| `train_prose` | 13791 | 13899 | 1364 | 890 | 875 | 1168 | 1157 | 715 | **715 (19.29x)** |
| **Total** | **59222** | 59104 | 13321 | 7768 | 7329 | 7191 | 7391 | 6238 | **6093 (9.72x)** |

## Key Algorithmic Findings

1. **Three orthogonal families dominated different regimes:** LZ77/Zopfli-lite excelled on repeated phrases (`ts`, `prose`) over Huffman; BWT+MTF-1+RC crushed noisy structured telemetry (`csv`: 2991 B vs 3483 B Zopfli-lite); PPM-SEE Order-12 dominated hierarchical text, source code, and prose once binary SEE replaced fixed Method-D escape weights.
2. **Binary SEE + 0-bit deterministic single-symbol coding was the single biggest entropy-coding breakthrough:** Upgrading PPMd-lite Order-5 (`8.2126`) to PPM-SEE Order-8 (`9.5755`, `+1.3629` over Order-5) eliminated the escape-weight tax on deterministic repeated runs and cut asymptotic bit cost via adaptive hit/escape probabilities.
3. **Why two reverted hypotheses regressed:**
   - **H010 (LZP/PPM hybrid, `7.8335`):** Triggering match mode unconditionally on `ord >= 3` even when `cur.syms.length > 1` replaced multi-symbol distributions with noisy recency guesses.
   - **H013 (BWT-WFC-RC, `9.7117`):** Slow weight halving threshold (`4096`) allowed global symbol frequencies to drown out local BWT clusters, falling back to PPM-SEE Order-12 on every stream.
   - **H007 (LZMA-lite, `7.9951`):** Fast (`16.93 ms`, still Pareto-optimal!), but greedy matching and `POS_STATES=4` diluted context counts on 12-18 KB inputs.
4. **Stateless dual-codec selection (`H012`)** combined the complementary strengths of PPM-SEE Order-12 (`json`, `ts`, `prose`) and BWT+MTF-1+RC (`csv`) using a 1-byte mode header (`0x00`/`0x06`/`0x0b`), pushing `val_compression_ratio` from `9.7117` to `9.9006` while actually reducing total runtime from `258.83 ms` to `212.94 ms`.

## Archived Artifacts

- `results/discovered_codec.mjs`
- `results/frontier.json`
- `results/staircase.svg`
- `results/ledger.jsonl`
- `results/LESSONS.md`
- `results/RUN_SUMMARY.md`
