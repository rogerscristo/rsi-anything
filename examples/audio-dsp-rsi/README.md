# Audio DSP Loudness & Anti-Click RSI

Pure Node.js (`>= 20`, zero external dependencies) example synthesizing and processing real playable 16-bit PCM mono 16kHz `.wav` files while `rsi-anything` optimizes DSP parameters under hard PCM sample guardrails.

## What's Inside

- `generate_raw_clips.mjs` — Pure Node.js RIFF/WAVE synthesizer creating 4 real 1.0s clips (`clip_01.wav` .. `clip_04.wav`, 32,044 bytes each) with real defects:
  - `15 dB` volume spread (`-26 dBFS` quiet clip vs `-11 dBFS` loud clip).
  - Non-zero start/end phase discontinuities (audible edge click/pop).
  - `+0.06` DC offset bias on `clip_03.wav`.
- `evaluate.mjs` — Parses the raw `.wav` PCM bytes, applies candidate DSP settings (`targetRmsDbfs`, `removeDcOffset`, `fadeMs`, `softLimiterCeiling`), writes real playable processed `.wav` files to `out/iter_<N>/`, re-reads those written files from disk, and enforces 4 hard guardrails:
  - `zero_clipped_samples`: `0` samples with `|sample| >= 32767`
  - `loudness_spread_ok`: `max(rmsDb) - min(rmsDb) <= 1.0 dB`
  - `zero_boundary_clicks`: max normalized amplitude in first/last 2ms `<= 0.02`
  - `dc_offset_ok`: max normalized mean DC bias `<= 0.005`
- `run-demo.sh` — Runs the full loop: synthesize WAV clips -> baseline -> vetoed `REVERT` (`targetRmsDbfs: -4.0` without limiter causing real clipping) -> defect capture & guard compile -> winning `KEEP` (`-16.0 dBFS`, DC removal, 25ms fade, `0.891` soft limiter) -> defect verification -> independent review hashing `out/dsp_report.json` -> `distill` -> `doctor` (`ok: true, errors: 0, warnings: 0`).

## Run

```bash
# Default mode (writes playable WAVs and reports to ./demo-output)
./run-demo.sh

# CI / clean temp mode (removes temp directory on exit)
RSI_DEMO_TEMP=1 ./run-demo.sh
# or:
./run-demo.sh --temp
```
