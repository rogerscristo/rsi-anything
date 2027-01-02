# Chiptune Boss-Theme Synth — Agent Playbook

You are evolving a zero-dependency JavaScript synthesizer (`compose.mjs`) that renders an **8-second seamless 8-bit boss-theme loop (`22050 Hz`, `176,400` mono samples)** into real 16-bit PCM `.wav` audio, a spectrogram PNG, and an animated waveform/spectrogram `.mp4` via `/opt/homebrew/bin/ffmpeg`.

- **Editable file**: `compose.mjs` ONLY.
- **Read-only files**: `evaluate.mjs`, `seed.mjs`.
- **Objective**: maximize `compositeScore` (`0..100`) while passing all 5 non-circular DSP guardrails AND sounding like an unmistakable, driving NES/GameBoy boss theme.

## Contract & Hard Rules

1. **Edit ONLY `compose.mjs`.** Keep zero external dependencies.
2. Export `renderTrack(sampleRate = 22050, durationSec = 8)` returning a `Float32Array` of exact length `sampleRate * durationSec` (`176400`) with finite samples in `[-1, 1]`.
3. **Pass all 5 guardrails (`nonCircular: true`):**
   - `valid_audio_length`: exact `176400` finite samples
   - `zero_clipping`: peak `|sample| <= 0.98` (0 clipped samples)
   - `no_dc_offset`: `|mean(samples)| <= 0.02`
   - `seamless_audio_loop`: `|samples[0] - samples[N-1]| <= 0.05` (no loop click/pop)
   - `runtime_under_5s`: synthesis finishes in `<= 5000 ms`

## 4-Channel NES/GameBoy Synthesis Target

Over an exact 8-second grid (`120 BPM` = 4 bars / 16 beats, or `150 BPM` = 5 bars / 20 beats):

1. **Pulse 1 (Lead):** 25% or 50% duty cycle square wave with punchy ADSR envelope, subtle vibrato, and a heroic/tense minor motif (e.g., D minor, E minor, or harmonic minor) that evolves from phrase A (`0–4s`) to phrase B (`4–8s`).
2. **Pulse 2 (Harmony / Arpeggio):** 12.5% or 25% duty cycle wave playing rapid chord arpeggios or counter-melody slightly softer and lower/offset than the lead. Remember to subtract the duty-cycle DC bias (`duty` offset) so the mix stays centered at zero.
3. **Triangle (Bass):** Stepped 4-bit quantized triangle wave driving root/octave/fifth boss-theme basslines in `60–250 Hz`.
4. **Noise (Percussion):** Deterministic LFSR noise generator shaped with tight pitch/amplitude decay for kick (low-frequency pitch-swept triangle/sine punch), crisp snare, and 16th-note hi-hats (`1600–8000 Hz`).

## Scoring Axes (20 pts each = 100 pts)

1. `loudness_and_dynamics` — RMS loudness in `-18..-10 dBFS`, healthy crest factor (`7..18 dB`), and real 16th-note envelope variation (`envCV` in `0.25..0.85`).
2. `multi_band_spectrum` — balanced energy across bass (`60–250 Hz`), mid melody (`250–1600 Hz`), and bright upper harmonics/hi-hats (`1600–8000 Hz`), plus temporal transient variance in high & bass bands.
3. `melodic_pitch_variety` — distinct melody notes (`>= 6`), pitch transitions (`>= 12`) across 32 quarter-second windows, and musical 12-bin chromagram entropy (`0.40..0.88`).
4. `rhythmic_pulse_and_groove` — periodic beat autocorrelation (`90–180 BPM`), subdivision grid alignment, and strong/weak rhythmic contrast (`P90/P25`).
5. `harmonic_clarity_and_structure` — phrase A (`0–4s`) vs phrase B (`4–8s`) share key/instrumentation while clearly developing melodically/rhythmically, with tonal clarity (top-5 pitch classes dominate, not white noise).

## Iteration Loop

1. Run baseline or iteration:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
2. **Multimodal spectrogram inspection:**
   - Open `out/latest_spectrogram.png` with `read_file` to visually inspect bass energy (`60–250 Hz`), lead melody note contours (`250–1600 Hz`), vertical noise-drum transients (`1600–8000 Hz`), and A/B phrase structure across the 8-second timeline.
   - Optionally play `out/latest_track.wav` or watch `out/latest_visualizer.mp4` for human listening review.
3. Refine `compose.mjs` (fix DC bias/headroom/loop seam first, then add 4-channel synthesis, chord progression, arpeggios, drum fills, and A/B boss-theme phrasing).
4. Repeat until all guardrails pass, score climbs, and the spectrogram shows rich bass, melody, arp, and drum texture with clean A/B development.
5. Finish with `rsi plot` and `rsi distill`.
