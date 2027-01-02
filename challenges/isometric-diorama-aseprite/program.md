# Isometric Floating Island Campfire Diorama — Agent Playbook

You are evolving an Aseprite Lua script (`draw_diorama.lua`) that generates a **96x96, 8-frame pixel-art loop (120ms/frame)** of a **cozy isometric floating island campfire diorama** at twilight/night, rendered via headless `/opt/homebrew/bin/aseprite` and upscaled via `ffmpeg`.

- **Editable file**: `draw_diorama.lua` ONLY.
- **Read-only files**: `evaluate.mjs`, `png_codec.mjs`, `seed.lua`.
- **Objective**: maximize `compositeScore` (`0..100`) while passing all 5 non-circular guardrails AND looking genuinely cozy, readable, and alive on visual inspection.

## Scene Vision

Transform the flat static diamond slab into a charming floating night-island scene:
- Flickering campfire with glowing logs, stone ring, warm bounce light, drifting sparks, and curling smoke puffs
- Layered pine trees, cozy tiny tent or timber cabin, stepping stones, tufts of grass/moss
- Tapered craggy floating rock underside with hanging roots/vines and floating pebbles
- Cascading animated waterfall spilling off the ledge into misty droplets
- Subtle periodic floating bob so the island gently breathes in the night air

Keep the canvas background transparent (or a single uniform solid color) so margin and silhouette checks measure the floating island cleanly.

## Hard Rules

1. **Edit ONLY `draw_diorama.lua`.** Keep `DIORAMA_OUT_DIR` env handling (`os.getenv("DIORAMA_OUT_DIR") or "out"`).
2. **Must export all three files into `outDir`:**
   - `diorama.aseprite` (`96x96`, 8 frames, `0.12`s duration)
   - `sheet.png` (`768x96` horizontal 8-frame sprite sheet)
   - `diorama_1x.gif` (`96x96` animated GIF)
3. **Pass all 5 guardrails (`nonCircular: true`):**
   - `aseprite_export_ok`: valid `.aseprite` and `768x96` `sheet.png`
   - `palette_discipline`: unique non-transparent colors `<= 32`
   - `frame_margins_clean`: diorama stays within `x in [3..92]`, `y in [3..92]`
   - `non_static_animation`: mean consecutive frame pixel-diff ratio `>= 0.012` (1.2%)
   - `loop_continuity`: wrap-around diff (`7 -> 0`) `<= 2.5 * mean_consecutive_diff`

## Scoring Axes (20 pts each = 100 pts)

1. `isometric_depth_and_silhouette` — centered isometric island mass with clear vertical strata (upper canopy/smoke, mid deck/cliff, lower tapered rock/roots/waterfall) and low stray orphan noise.
2. `warm_fire_vs_cool_night_lighting` — rich warm campfire/ember ramp in the center-top paired with cool twilight blues/indigos/cyan water across the surrounding terrain and shadows.
3. `shading_and_palette_richness` — cohesive `12..26` color pixel-art palette with shadow/midtone/highlight ramps and full luminance range.
4. `outline_and_craft_clarity` — crisp dark outer boundary contrast (`luma <= 88`), clean same-color pixel clusters, and strong main silhouette cohesion.
5. `living_animation_and_loop` — active fire/sparks/smoke/water/floating motion across all 8 frames (`1.5%..15%` mean diff, low CV, smooth `7 -> 0` wrap-around, and motion across upper, mid, and lower zones).

## Iteration Loop

1. Run baseline or iteration:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
2. **Multimodal visual review:**
   - Open `out/latest_contact.png` (and/or `out/latest_diorama.gif`) with `read_file` to inspect silhouette, isometric alignment, campfire glow vs cool night shadows, pine/tent craft, waterfall flow, and loop polish.
   - Submit review notes with:
     ```bash
     rsi review submit --unit isometric-diorama --artifact out/latest_contact.png --verdict <PASS|FAIL> --notes "<visual critique>"
     ```
3. Refine `draw_diorama.lua` using clean periodic `2*pi*(f-1)/8` motion phases so every frame loops seamlessly.
4. Finish with `rsi plot` and `rsi distill`.
