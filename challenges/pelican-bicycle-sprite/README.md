# Pelican Riding a Bicycle — Aseprite Pixel-Art RSI Benchmark

A real Aseprite-powered 8-frame pixel-art animation benchmark (`64x64`, `100ms/frame` = 10 FPS). An agent evolves `draw_pelican.lua` while `evaluate.mjs` executes headless `/opt/homebrew/bin/aseprite`, upscales crisp nearest-neighbor inspection artifacts via `ffmpeg` and pure-Node PNG rendering, and scores pixel-level animation, anatomy, palette, outline, and loop quality.

## Requirements

- `/opt/homebrew/bin/aseprite` (tested with Aseprite `1.3.18.1`)
- `/opt/homebrew/bin/ffmpeg` (for crisp `6x` upscaled `384x384` animated GIFs)
- Node.js `>= 20` (zero external npm dependencies; `png_codec.mjs` is bundled locally)

## Files

- `draw_pelican.lua` — **editable** Aseprite Lua generator (`bg`, `bike`, `pelican` layers, 8 frames).
- `seed.lua` — read-only naive baseline copy for resetting (`cp seed.lua draw_pelican.lua`).
- `evaluate.mjs` — read-only verifier outputting `EvaluationReportSchema`-valid JSON and writing inspection artifacts to `out/`.
- `png_codec.mjs` — self-contained pure-Node 8-bit RGB/RGBA PNG reader/writer.
- `program.md` — concise agent playbook covering the loop, metrics, and multimodal review workflow.

## Quick Start

```bash
cd challenges/pelican-bicycle-sprite
node evaluate.mjs
rsi init --name pelican-bicycle-sprite --template sprites --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "naive static seed"
```

## Inspection Artifacts

After running `evaluate.mjs`:
- `out/pelican.aseprite` — open directly in the Aseprite GUI (`aseprite out/pelican.aseprite`) to scrub frames and inspect `bg`, `bike`, and `pelican` layers.
- `out/sheet.png` — `512x64` horizontal 8-frame sprite sheet.
- `out/pelican_1x.gif` — native `64x64` animated GIF.
- `out/latest_contact.png` (and `out/iter_<iter>_contact.png`) — `1024x512` `4x2` nearest-neighbor contact sheet with 1px dark grid dividers and frame indices `0..7` for multimodal inspection via `read_file`.
- `out/latest_pelican.gif` (and `out/iter_<iter>_pelican.gif`) — `384x384` `6x` nearest-neighbor upscaled animated GIF.

## Reset

```bash
cp seed.lua draw_pelican.lua
rm -rf out .rsi
```
