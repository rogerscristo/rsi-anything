# Shader Art Loop — Procedural 3D/Demo-Scene RSI Benchmark

A zero-dependency procedural shader animation benchmark powered by Node.js and `/opt/homebrew/bin/ffmpeg`. An agent evolves `shader.mjs` to produce a **160x120, 16-frame seamless loop (16 FPS = 1.0s)** while `evaluate.mjs` verifies RGB validity, motion, seamlessness, runtime, and 5 visual/craft scoring axes.

## Requirements

- Node.js `>= 20` (zero external npm dependencies; `png_codec.mjs` is bundled locally)
- `/opt/homebrew/bin/ffmpeg` (for `320x240` animated GIF and H.264 MP4 encoding)

## Files

- `shader.mjs` — **editable** pixel shader exporting `shadePixel(u, v, t) -> [r, g, b]`.
- `seed.mjs` — read-only naive baseline copy for resetting (`cp seed.mjs shader.mjs`).
- `evaluate.mjs` — read-only verifier outputting `EvaluationReportSchema`-valid JSON and writing inspection artifacts to `out/`.
- `png_codec.mjs` — self-contained pure-Node 8-bit RGB/RGBA PNG reader/writer (reused from `examples/2d-sprite-rsi/png_codec.mjs`).
- `program.md` — concise agent playbook covering the shader contract, guardrails, scoring axes, and multimodal visual review loop.

## Quick Start

```bash
cd challenges/shader-art-loop
node evaluate.mjs
rsi init --name shader-art-loop --template general --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "static blue gradient seed"
```

## Inspection Artifacts

After running `evaluate.mjs`:
- `out/latest_contact.png` (and `out/iter_<iter>_contact.png`) — `640x480` `4x4` contact sheet with 1px dark grid dividers and frame indices `00..15` for visual inspection via `read_file`.
- `out/latest_shader.gif` — `320x240` 2x upscaled seamless animated GIF (16 FPS).
- `out/latest_shader.mp4` — `320x240` 2x upscaled H.264 MP4 (`yuv420p`, `+faststart`, 16 FPS).

## Reset

```bash
cp seed.mjs shader.mjs
rm -rf out .rsi
```
