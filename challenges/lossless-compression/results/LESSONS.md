# LESSONS — lossless-compression

- Template: `general`
- Iterations: 15
- Best Score: 9.9006 (iter 14)
- Min Improvement Delta: 0.005
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 1.0019 | baseline | [H000] PackBits RLE baseline seed | - |
| 2 | KEEP | 4.4900 | +3.4881 | [H001] Fast LZ4-style byte-aligned LZ77 | - |
| 3 | KEEP | 5.8780 | +1.3880 | [H002] LZ77 3-byte hash chains + lazy matching + compact LZSS | - |
| 4 | KEEP | 7.7596 | +1.8816 | [H003] LZ77 + Canonical Huffman (DEFLATE-style) | - |
| 5 | OUTER_ESCALATE | 0.0000 | -7.7596 | [H004] Optimal backward-DP LZ77 (Zopfli-lite) + Canonical Huffman | bit_exact_roundtrip |
| 6 | KEEP | 8.2272 | +0.4676 | [H004b] Optimal backward-DP LZ77 (Zopfli-lite) + Canonical Huffman (null-guard fix) | - |
| 7 | REVERT | 7.7197 | -0.5075 | [H005] BWT + MTF + RUNA/RUNB RLE0 + Canonical Huffman (bzip2-style) | - |
| 8 | KEEP | 8.3473 | +0.1201 | [H006] BWT + MTF-1 + Context-Adaptive 32-bit Binary Range Coder | - |
| 9 | REVERT | 7.9951 | -0.3522 | [H007] LZMA-lite (rep0-3, 12-state ctx, match-byte lits, 32-bit RC) | - |
| 10 | REVERT | 8.2126 | -0.1347 | [H008] PPMd-lite Order-5 exact trie + Method-D escape + exclusion + 32-bit RC | - |
| 11 | KEEP | 9.5755 | +1.2282 | [H009] PPM-SEE Order-8 exact trie + binary SEE + 0-bit deterministic coding | - |
| 12 | REVERT | 7.8335 | -1.7420 | [H010] PPM-SEE Order-8 + Exact Match Predictor (LZP/PPM hybrid) | - |
| 13 | KEEP | 9.7117 | +0.1362 | [H011] PPM-SEE Order-12 + rate-4 deterministic SEE + prevEsc + faster rescale | - |
| 14 | KEEP | 9.9006 | +0.1889 | [H012] Stateless dual-codec container (PPM-SEE Order-12 + BWT-MTF1-RC) | - |
| 15 | REVERT | 9.7117 | -0.1889 | [H013] Dual-codec: PPM-SEE Order-12 + BWT-WFC-RC (rate-4 isZero) | - |

## Kept Mutations

### Iter 1 (BASELINE, score 1.0019) — [H000] PackBits RLE baseline seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 1.0019 with all guardrails passing.

### Iter 2 (KEEP, score 4.4900) — [H001] Fast LZ4-style byte-aligned LZ77
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 1.0019 to 4.4900 (delta +3.4881 >= min delta 0.0050).

### Iter 3 (KEEP, score 5.8780) — [H002] LZ77 3-byte hash chains + lazy matching + compact LZSS
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 4.4900 to 5.8780 (delta +1.3880 >= min delta 0.0050).

### Iter 4 (KEEP, score 7.7596) — [H003] LZ77 + Canonical Huffman (DEFLATE-style)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 5.8780 to 7.7596 (delta +1.8816 >= min delta 0.0050).

### Iter 6 (KEEP, score 8.2272) — [H004b] Optimal backward-DP LZ77 (Zopfli-lite) + Canonical Huffman (null-guard fix)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 7.7596 to 8.2272 (delta +0.4676 >= min delta 0.0050).

### Iter 8 (KEEP, score 8.3473) — [H006] BWT + MTF-1 + Context-Adaptive 32-bit Binary Range Coder
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 8.2272 to 8.3473 (delta +0.1201 >= min delta 0.0050).

### Iter 11 (KEEP, score 9.5755) — [H009] PPM-SEE Order-8 exact trie + binary SEE + 0-bit deterministic coding
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 8.3473 to 9.5755 (delta +1.2282 >= min delta 0.0050).

### Iter 13 (KEEP, score 9.7117) — [H011] PPM-SEE Order-12 + rate-4 deterministic SEE + prevEsc + faster rescale
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 9.5755 to 9.7117 (delta +0.1362 >= min delta 0.0050).

### Iter 14 (KEEP, score 9.9006) — [H012] Stateless dual-codec container (PPM-SEE Order-12 + BWT-MTF1-RC)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 9.7117 to 9.9006 (delta +0.1889 >= min delta 0.0050).

## Reverted & Escalated Experiments

- **Iter 5 (OUTER_ESCALATE)** score 0.0000 [[H004] Optimal backward-DP LZ77 (Zopfli-lite) + Canonical Huffman]: Guardrail veto (bit_exact_roundtrip); top bottleneck "bit_exact_roundtrip" requires OUTER_LOOP_GENERATION.
- **Iter 7 (REVERT)** score 7.7197 [[H005] BWT + MTF + RUNA/RUNB RLE0 + Canonical Huffman (bzip2-style)]: Composite score 7.7197 below required 8.2322 (best 8.2272 + min delta 0.0050).
- **Iter 9 (REVERT)** score 7.9951 [[H007] LZMA-lite (rep0-3, 12-state ctx, match-byte lits, 32-bit RC)]: Composite score 7.9951 below required 8.3523 (best 8.3473 + min delta 0.0050).
- **Iter 10 (REVERT)** score 8.2126 [[H008] PPMd-lite Order-5 exact trie + Method-D escape + exclusion + 32-bit RC]: Composite score 8.2126 below required 8.3523 (best 8.3473 + min delta 0.0050).
- **Iter 12 (REVERT)** score 7.8335 [[H010] PPM-SEE Order-8 + Exact Match Predictor (LZP/PPM hybrid)]: Composite score 7.8335 below required 9.5805 (best 9.5755 + min delta 0.0050).
- **Iter 15 (REVERT)** score 9.7117 [[H013] Dual-codec: PPM-SEE Order-12 + BWT-WFC-RC (rate-4 isZero)]: Composite score 9.7117 below required 9.9056 (best 9.9006 + min delta 0.0050).

## Active Outer-Loop Patches

### bit_exact_roundtrip (critical)
- Fault Units: codec.mjs
- Diagnosis: 8 sample(s) failed roundtrip (Cannot read properties of undefined (reading 'length')).
- Prescription: Verify framing lengths, bit-reader bounds, sliding-window offsets, and exact tail flushing.
- Prompt Patch: Address bit_exact_roundtrip: 8 sample(s) failed roundtrip (Cannot read properties of undefined (reading 'length')).. Action: Verify framing lengths, bit-reader bounds, sliding-window offsets, and exact tail flushing..
