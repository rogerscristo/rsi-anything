# LESSONS — chiptune-synth-rsi

- Template: `general`
- Iterations: 9
- Best Score: 100.0000 (iter 9)
- Min Improvement Delta: 0.5
- Active Reviews: 1 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 13.9700 | baseline | H000: baseline monotonous 440Hz square beep | seamless_audio_loop |
| 2 | BASELINE | 88.6500 | baseline | H001: zero-centered Pulse 1 D harmonic minor boss lead + vibrato + seamless fade | - |
| 3 | KEEP | 90.9500 | +2.3000 | H002: add 4-bit quantized Triangle driving octave-leap boss bassline (60-250 Hz) | - |
| 4 | KEEP | 98.0500 | +7.1000 | H003: add 15-bit LFSR noise drums (kick/snare/16th hats/tom fill) + rebalance bass | - |
| 5 | REVERT | 97.6200 | -0.4300 | H004: add Pulse 2 12.5% duty rapid chord arpeggio + HP-filtered crisp snare | - |
| 6 | KEEP | 100.0000 | +1.9500 | H005: rhythmic gated Pulse 2 arps + tighter D-minor tonality + 50% lead core + fast phase math | - |
| 7 | REVERT | 99.6400 | -0.3600 | H006: multiplicative decay optimization + wrapped lead echo + smooth bar transitions | - |
| 8 | REVERT | 99.7300 | -0.2700 | H007: tighten castle echo to 0.06 to restore rhythmic pocket while keeping 38% faster DSP | - |
| 9 | KEEP | 100.0000 | +0.0000 | H008: zero-alloc fast 4-channel DSP + H005 crisp rhythmic turnaround pocket | - |

## Kept Mutations

### Iter 1 (BASELINE, score 13.9700) — H000: baseline monotonous 440Hz square beep
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 13.9700 with failed guardrails (seamless_audio_loop); not promoted to best_config.

### Iter 2 (BASELINE, score 88.6500) — H001: zero-centered Pulse 1 D harmonic minor boss lead + vibrato + seamless fade
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 88.6500 with all guardrails passing.

### Iter 3 (KEEP, score 90.9500) — H002: add 4-bit quantized Triangle driving octave-leap boss bassline (60-250 Hz)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 88.6500 to 90.9500 (delta +2.3000 >= min delta 0.5000).

### Iter 4 (KEEP, score 98.0500) — H003: add 15-bit LFSR noise drums (kick/snare/16th hats/tom fill) + rebalance bass
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 90.9500 to 98.0500 (delta +7.1000 >= min delta 0.5000).

### Iter 6 (KEEP, score 100.0000) — H005: rhythmic gated Pulse 2 arps + tighter D-minor tonality + 50% lead core + fast phase math
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 98.0500 to 100.0000 (delta +1.9500 >= min delta 0.5000).

### Iter 9 (KEEP, score 100.0000) — H008: zero-alloc fast 4-channel DSP + H005 crisp rhythmic turnaround pocket
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "runtime_ms" (min): 32.8700 -> 18.2000 (delta -14.6700) with composite score 100.0000 (best 100.0000).

## Reverted & Escalated Experiments

- **Iter 5 (REVERT)** score 97.6200 [H004: add Pulse 2 12.5% duty rapid chord arpeggio + HP-filtered crisp snare]: Composite score 97.6200 below required 98.5500 (best 98.0500 + min delta 0.5000).
- **Iter 7 (REVERT)** score 99.6400 [H006: multiplicative decay optimization + wrapped lead echo + smooth bar transitions]: Composite score 99.6400 below required 100.5000 (best 100.0000 + min delta 0.5000).
- **Iter 8 (REVERT)** score 99.7300 [H007: tighten castle echo to 0.06 to restore rhythmic pocket while keeping 38% faster DSP]: Composite score 99.7300 below required 100.5000 (best 100.0000 + min delta 0.5000).

## Active Outer-Loop Patches

### multi_band_spectrum (medium)
- Fault Units: compose.mjs:bass, compose.mjs:drums, compose.mjs:lead
- Diagnosis: Band shares bass=72.2% mid=22.8% high=5.0%, highCV=0.44, bassCV=0.32.
- Prescription: Layer all 4 NES channels: triangle bass (60-250 Hz), pulse lead + harmony/arp (250-1600 Hz), and bright LFSR noise snares/hi-hats + upper harmonics (1600-8000 Hz).
- Prompt Patch: Address multi_band_spectrum: Band shares bass=72.2% mid=22.8% high=5.0%, highCV=0.44, bassCV=0.32.. Action: Layer all 4 NES channels: triangle bass (60-250 Hz), pulse lead + harmony/arp (250-1600 Hz), and bright LFSR noise snares/hi-hats + upper harmonics (1600-8000 Hz)..

### rhythmic_pulse_and_groove (medium)
- Fault Units: compose.mjs:drums, compose.mjs:rhythm
- Diagnosis: beatCorr=0.90 (@ ~120 BPM), subdivisionCorr=0.89, contrastP90/P25=1.54.
- Prescription: Add a driving 120 or 150 BPM kick/snare/hi-hat pattern synced to an integer number of bars over 8 seconds, with punchy transient attacks and rhythmic rests.
- Prompt Patch: Address rhythmic_pulse_and_groove: beatCorr=0.90 (@ ~120 BPM), subdivisionCorr=0.89, contrastP90/P25=1.54.. Action: Add a driving 120 or 150 BPM kick/snare/hi-hat pattern synced to an integer number of bars over 8 seconds, with punchy transient attacks and rhythmic rests..
