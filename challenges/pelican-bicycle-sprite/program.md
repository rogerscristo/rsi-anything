# Pelican Bicycle Sprite — Agent Playbook

You are evolving an Aseprite Lua script (`draw_pelican.lua`) that generates a **64x64, 8-frame pixel-art loop (100ms/frame = 10 FPS)** of a pelican riding a bicycle, using real headless `/opt/homebrew/bin/aseprite` rendering and `ffmpeg` upscaling.

- **Editable file**: `draw_pelican.lua` ONLY.
- **Read-only files**: `evaluate.mjs`, `png_codec.mjs`, `seed.lua`.
- **Objective**: maximize `compositeScore` (`0..100`) while passing all 5 non-circular pixel guardrails AND looking genuinely charming on visual inspection.

## Hard Rules

1. **Edit ONLY `draw_pelican.lua`.** Keep `PELICAN_OUT_DIR` env handling (`os.getenv("PELICAN_OUT_DIR") or "out"`).
2. **Must export all three files into `outDir`:**
   - `pelican.aseprite` (`64x64`, 8 frames, named layers `bg`, `bike`, `pelican`)
   - `sheet.png` (`512x64` horizontal 8-frame sprite sheet)
   - `pelican_1x.gif` (`64x64` animated GIF)
3. **Pass all 5 guardrails (`nonCircular: true`):**
   - `aseprite_export_ok`: valid `.aseprite` and `512x64` `sheet.png`
   - `palette_discipline`: unique non-transparent colors `<= 32`
   - `frame_margins_clean`: subject stays inside `x in [2..61]`, `y >= 2`
   - `non_static_animation`: mean consecutive frame pixel-diff ratio `>= 0.015` (1.5%)
   - `loop_continuity`: wrap-around diff (`7 -> 0`) `<= 2.5 * mean_consecutive_diff`

## Scoring Axes (20 pts each = 100 pts)

1. `wheel_rotation_motion` — active rotating spokes/tires/markers in both wheel zones (`y in [36..58]`, left `x in [8..28]`, right `x in [36..56]`) across >= 4 distinct states.
2. `pelican_anatomy_and_beak` — warm orange/amber beak & gular pouch in upper-right head zone, bright white/cream plumage, crisp dark eye/outline contrast.
3. `shading_and_palette_richness` — cohesive `10..24` color pixel-art palette with shadow/midtone/highlight ramps (not flat 4-color fills).
4. `outline_and_silhouette_clarity` — dark outer ink outline (`luma <= 95`) around the foreground subject with low 1px orphan noise.
5. `animation_fluidity_and_loop` — balanced frame-to-frame motion (`3%..18%`), steady pacing (`CV <= 0.45`), and smooth `7 -> 0` wrap-around (`0.5x..1.5x`).

## Iteration Loop

1. Run baseline or iteration:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
2. **Multimodal visual review (strongly recommended):**
   - Open `out/latest_contact.png` (and/or `out/latest_pelican.gif`) with `read_file` to inspect silhouette, beak pouch, pedaling leg kinematics, spoke rotation, shading, and loop polish.
   - Record your independent review verdict with:
     ```bash
     rsi review submit --unit pelican-cycle --artifact out/latest_contact.png --verdict <PASS|FAIL> --notes "<visual critique>"
     ```
3. Improve `draw_pelican.lua` (layered bike/pelican anatomy, periodic `2*pi*(f-1)/8` wheel/crank/pedal IK, wing/crest/tail secondary motion, gular pouch shading, crisp 1px dark outline).
4. Repeat until guardrails pass, score climbs, and the contact sheet looks crisp and charming in visual review.
5. Finish with `rsi plot` and `rsi distill`.
