# Chiptune Boss-Theme Synth RSI — Run Summary

- **Challenge:** `chiptune-synth-rsi`
- **Evaluator:** `node evaluate.mjs` (non-circular DSP & loop guardrails + 5 musical axes, 20 pts each)
- **Tie-breaker:** minimize `runtime_ms` (`--tie-break-delta 2`)
- **Result:** **13.97 / 100 -> 100.00 / 100 (+86.03)**, all 5 guardrails PASS, **`runtime_ms = 18.20 ms`** (44.6% faster than Iter 6's `32.87 ms` tie-break baseline!)
- **Independent Review:** `REV-001` — `PASS` (`generator: chiptune-composer`, `reviewer: dsp-qa-critic`)

## Score Progression

| Iter | Parent | Hypothesis | Decision | Score | Runtime (ms) | Notes |
| ---: | ---: | --- | --- | ---: | ---: | --- |
| 1 | - | `H000` | BASELINE | 13.97 | 2.07 | Seed flat 440 Hz square beep; failed `seamless_audio_loop` (1.3000) |
| 2 | 1 | `H001` | BASELINE | 88.65 | 5.38 | Zero-centered Pulse 1 D harmonic minor boss lead + vibrato + 8ms cosine seam fade; all guardrails pass |
| 3 | 2 | `H002` | KEEP | 90.95 | 7.62 | Added 4-bit quantized NES Triangle octave-leap bass (`60-250 Hz`) |
| 4 | 3 | `H003` | KEEP | 98.05 | 17.45 | Added 15-bit LFSR noise snare/16th hi-hats, pitch-swept kick, Bar 4 tom fill; rebalanced bass |
| 5 | 4 | `H004` | REVERT | 97.62 | 29.36 | Continuous 12.5% duty arp improved melody/harmony but filled beat gaps (`contrast 2.40 -> 2.23`) and raised bass share (`53.9%`) |
| 6 | 4 | `H005` | KEEP | 100.00 | 32.87 | Rhythmic sidechain-gated Pulse 2 12.5% arps + tighter D-minor tonality + 50%/25% lead + HP-filtered snare |
| 7 | 6 | `H006` | REVERT | 99.64 | 20.21 | Multiplicative decay speedup (-38.5%) + 14% wrapped echo slightly filled pocket (`contrast 2.31`) |
| 8 | 6 | `H007` | REVERT | 99.73 | 20.52 | Reduced echo to 6%; turnaround note lengths still held `contrast` at `2.33` |
| 9 | 6 | `H008` | KEEP | 100.00 | 18.20 | Tie-break KEEP: zero-alloc multiplicative-decay 4-channel DSP + crisp turnaround pocket (`contrast 2.50`) |

## Final Metrics vs Baseline

| Metric | Baseline (`H000`) | Final (`H008`) |
| --- | ---: | ---: |
| `compositeScore` | 13.97 | **100.00** |
| `loudness_and_dynamics` | 1.74 | **20.00** |
| `multi_band_spectrum` | 5.54 | **20.00** |
| `melodic_pitch_variety` | 0.69 | **20.00** |
| `rhythmic_pulse_and_groove` | 0.00 | **20.00** |
| `harmonic_clarity_and_structure` | 6.00 | **20.00** |
| `rms_dbfs` (target `-18..-10`) | -3.74 | **-16.92** |
| `crest_factor_db` (target `7..18`) | 0.00 | **14.74** |
| `env_cv` (target `0.25..0.85`) | 0.0000 | **0.5078** |
| `bass / mid / high` spectrum | 0.0% / 91.4% / 8.6% | **39.0% / 44.9% / 16.1%** |
| `unique_melody_notes` / `transitions` | 1 / 0 | **9 / 29** |
| `chroma_entropy_norm` | 0.1412 | **0.8421** |
| `beat_autocorr` / `est. BPM` | 0.00 / 120 | **0.8618 / 120.27** |
| `rhythmic_contrast` (P90/P25) | 1.00 | **2.50** |
| `ab_global_similarity` / `ab_phrase_variation` | 1.00 / 0.00 | **0.9215 / 0.5408** |
| `top5_chroma_share` | 0.9986 | **0.7868** |

## Guardrails (Final `H008`)

- `valid_audio_length`: PASS (`176400`, 0 non-finite)
- `zero_clipping`: PASS (`peak = 0.7775 <= 0.98`, 0 clipped)
- `no_dc_offset`: PASS (`|mean| = 0.0005 <= 0.02`)
- `seamless_audio_loop`: PASS (`|s[0] - s[N-1]| = 0.0000 <= 0.05`)
- `runtime_under_5s`: PASS (`18.20 ms <= 5000 ms`)

## 4-Channel Musical Highlights

- **Tempo & Structure:** Exact 8.000 s loop at `120 BPM` (4 bars of 4/4, 64 sixteenth steps), Phrase A (`0–4 s`: `Dm -> Bb -> A7` driving motif) -> Phrase B (`4–8 s`: soaring high-register climax & chromatic turnaround).
- **Ch1 — Pulse 1 Lead:** Zero-centered 50% duty square core with brief 25% duty attack bite, ADSR envelope, and delayed 6 Hz pitch vibrato.
- **Ch2 — Pulse 2 Harmony/Arp:** Zero-centered 12.5% hollow duty rapid 32nd-note broken chord arpeggiator, rhythmically sidechain-gated to preserve beat punch.
- **Ch3 — Triangle Bass:** Authentic 4-bit (16-level) stepped NES triangle wave playing staccato octave-leap basslines anchored in `73–220 Hz`.
- **Ch4 — LFSR Noise Percussion:** Inlined 15-bit deterministic Galois LFSR with high-passed snare crack + `195 Hz` body, accented 16th-note closed/open hi-hats, pitch-swept kick drum with short-mode LFSR click, and a Bar 4 descending tom/snare turnaround fill.
- **Master Bus:** Smooth `tanh` soft-limiting + 8 ms cosine fade-in/out zero-click loop seam.

## Archived Artifacts (`results/`)

- `discovered_compose.mjs` — winning zero-dependency synthesizer (`H008`, `100.00/100`, `18.20 ms`)
- `before_track.wav`, `after_track.wav` — 16-bit mono 22050 Hz PCM audio
- `before_spectrogram.png`, `after_spectrogram.png` — FFmpeg magma spectrograms
- `before_visualizer.mp4`, `after_visualizer.mp4` — animated scrolling spectrogram + waveform videos
- `staircase.svg`, `frontier.json`, `ledger.jsonl`, `LESSONS.md`, `RUN_SUMMARY.md`
