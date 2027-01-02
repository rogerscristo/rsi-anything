# Camel Bicycle Style-Transfer — Aseprite Pixel-Art RSI Benchmark

A real Aseprite-powered **animation style-transfer** benchmark (`64x64`, 8 frames, `100ms/frame` = 10 FPS). Starting from a crude 4-color blocky rectangle-camel on wireframe wheels (`seed.lua`), the RSI loop evolves `draw_camel.lua` to transfer the exact pixel-art craft of [`pelican-bicycle-sprite`](../pelican-bicycle-sprite/) — vintage teal cruiser bicycle, brass headlamp, 8-phase rotating spoked wheels, 1px deep-indigo outline, fluttering coral-red scarf, scrolling road shadow ticks, and 2-bone IK pedaling legs — onto an expressive **Camel Riding a Bicycle**.

## Requirements

- `/opt/homebrew/bin/aseprite`
- `/opt/homebrew/bin/ffmpeg`
- Node.js `>= 20` (zero npm dependencies; local `png_codec.mjs`)
- Python 3 with Pillow (for rendering the archived comparison reels)

## Files

- `draw_camel.lua` — **editable** Aseprite Lua generator (`bg`, `bike`, `camel` layers, 8 frames).
- `seed.lua` — read-only naive baseline copy for resetting (`cp seed.lua draw_camel.lua`).
- `evaluate.mjs` — read-only verifier outputting `EvaluationReportSchema`-valid JSON and writing inspection artifacts to `out/`.
- `png_codec.mjs` — pure-Node 8-bit RGB/RGBA PNG reader/writer.
- `program.md` — concise agent playbook covering the loop, scoring axes, and visual review workflow.

## Quick Start

```bash
cd challenges/camel-bicycle-style-transfer
node evaluate.mjs
node ../../dist/cli.js init --name camel-bicycle-style-transfer --eval "node evaluate.mjs" --min-delta 0.5 --tie-break-min runtime_ms --tie-break-delta 20
node ../../dist/cli.js run --baseline --exec "node evaluate.mjs" --label "[H000] Blocky static 4-color camel seed"
```

## Inspection Artifacts

After running `evaluate.mjs`:
- `out/camel.aseprite` — native layered Aseprite source (`bg`, `bike`, `camel`).
- `out/sheet.png` — `512x64` horizontal 8-frame sprite sheet.
- `out/camel_1x.gif` — native `64x64` animated GIF.
- `out/latest_contact.png` — `1024x512` `4x2` nearest-neighbor contact sheet on medium-slate checkerboard.
- `out/latest_camel.gif` — `384x384` `6x` nearest-neighbor upscaled animated GIF.

## Reset

```bash
cp seed.lua draw_camel.lua
rm -rf out .rsi
```
