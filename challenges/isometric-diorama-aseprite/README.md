# Isometric Cozy Floating Island Campfire Diorama — Aseprite RSI Benchmark

A real Aseprite-powered 8-frame pixel-art animation benchmark (`96x96`, `120ms/frame`). An agent evolves `draw_diorama.lua` to craft a cozy floating island with a flickering campfire, drifting smoke and sparks, pine trees, a tiny tent/cabin, a cascading waterfall, and subtle floating bob.

## Requirements

- `/opt/homebrew/bin/aseprite`
- `/opt/homebrew/bin/ffmpeg` (for `4x` nearest-neighbor upscaled `384x384` animated GIFs)
- Node.js `>= 20` (zero external npm dependencies; `png_codec.mjs` is bundled locally)

## Files

- `draw_diorama.lua` — **editable** Aseprite Lua generator (`96x96`, 8 frames, `120ms`/frame).
- `seed.lua` — read-only naive flat diamond slab baseline (`cp seed.lua draw_diorama.lua`).
- `evaluate.mjs` — read-only verifier outputting `EvaluationReportSchema`-valid JSON and writing inspection artifacts to `out/`.
- `png_codec.mjs` — pure-Node 8-bit RGB/RGBA PNG codec.
- `program.md` — agent playbook covering guardrails, scoring axes, and iteration workflow.

## Quick Start

```bash
cd challenges/isometric-diorama-aseprite
node evaluate.mjs
rsi init --name isometric-diorama-aseprite --template sprites --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "flat static diamond seed"
```

## Inspection Artifacts

After running `evaluate.mjs`:
- `out/diorama.aseprite` — editable Aseprite source file (`96x96`, 8 frames).
- `out/sheet.png` — `768x96` horizontal 8-frame sprite sheet.
- `out/diorama_1x.gif` — native `96x96` animated GIF.
- `out/latest_contact.png` (and `out/iter_<iter>_contact.png`) — `1536x768` `4x2` nearest-neighbor contact sheet on a dark-night slate checkerboard with frame badges `0..7`.
- `out/latest_diorama.gif` (and `out/iter_<iter>_diorama.gif`) — `384x384` `4x` nearest-neighbor upscaled animated GIF.

## Reset

```bash
cp seed.lua draw_diorama.lua
rm -rf out .rsi
```
