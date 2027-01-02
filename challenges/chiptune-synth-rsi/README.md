# 8-Bit Chiptune Boss-Theme Synth — RSI Benchmark

A zero-dependency JavaScript audio synthesis benchmark that renders an **8-second seamless loop (`22050 Hz`, `176,400` samples)** into real playable 16-bit PCM `.wav` audio, a crisp spectrogram PNG, and an animated waveform/spectrogram `.mp4` via `/opt/homebrew/bin/ffmpeg`.

## Requirements

- Node.js `>= 20` (zero external npm dependencies)
- `/opt/homebrew/bin/ffmpeg` (for `out/latest_spectrogram.png` and `out/latest_visualizer.mp4`)

## Files

- `compose.mjs` — **editable** synthesizer exporting `renderTrack(sampleRate = 22050, durationSec = 8): Float32Array`.
- `seed.mjs` — read-only flat 440 Hz square-wave baseline copy for resetting (`cp seed.mjs compose.mjs`).
- `evaluate.mjs` — read-only verifier outputting `EvaluationReportSchema`-valid JSON and writing audio + visual inspection artifacts to `out/`.
- `program.md` — concise agent playbook covering the 4-channel NES/GameBoy target, guardrails, scoring axes, and spectrogram inspection workflow.

## Quick Start

```bash
cd challenges/chiptune-synth-rsi
node evaluate.mjs
rsi init --name chiptune-synth-rsi --template code-gen --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "flat 440Hz square seed"
```

## Inspection Artifacts

After running `evaluate.mjs`:
- `out/latest_track.wav` (and `out/iter_<iter>_track.wav`) — playable 16-bit mono PCM WAV (`22050 Hz`, 8 seconds).
- `out/latest_spectrogram.png` (and `out/iter_<iter>_spectrogram.png`) — `800x400` magma spectrogram with frequency/dB legend for multimodal visual inspection via `read_file`.
- `out/latest_visualizer.mp4` (and `out/iter_<iter>_visualizer.mp4`) — `800x400` H.264 animated scrolling spectrogram + waveform video with AAC audio.

## Reset

```bash
cp seed.mjs compose.mjs
rm -rf out .rsi
```
