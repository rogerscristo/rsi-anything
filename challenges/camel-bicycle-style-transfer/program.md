# Camel Riding a Bicycle — Style-Transfer RSI Agent Playbook

You are evolving an Aseprite Lua script (`draw_camel.lua`) that generates a **64x64, 8-frame pixel-art loop (100ms/frame = 10 FPS)** of a **Camel Riding a Bicycle**, transferring the exact visual style, palette discipline, 1px deep-indigo outline craft, vintage teal cruiser bicycle, brass headlamp, fluttering coral-red scarf, 8-phase rotating spoked wheels, and 2-bone IK pedaling cycle from `challenges/pelican-bicycle-sprite/`.

- **Editable file**: `draw_camel.lua` ONLY.
- **Read-only files**: `evaluate.mjs`, `png_codec.mjs`, `seed.lua`.
- **Reference style (read-only)**: `../pelican-bicycle-sprite/results/discovered_draw_pelican.lua`.
- **Objective**: maximize `compositeScore` (`0..100`) while passing all 5 non-circular guardrails AND visually matching the Pelican as a sister sprite from the same game.

## Hard Rules

1. **Edit ONLY `draw_camel.lua`.** Keep `CAMEL_OUT_DIR` env handling (`os.getenv("CAMEL_OUT_DIR") or "out"`).
2. **Must export all three files into `outDir`:**
   - `camel.aseprite` (`64x64`, 8 frames, named layers `bg`, `bike`, `camel`)
   - `sheet.png` (`512x64` horizontal 8-frame sprite sheet)
   - `camel_1x.gif` (`64x64` animated GIF)
3. **Pass all 5 guardrails (`nonCircular: true`):**
   - `aseprite_export_ok`: valid `.aseprite` and `512x64` `sheet.png`
   - `palette_discipline`: unique non-transparent colors `<= 32`
   - `frame_margins_clean`: subject stays inside `x in [2..61]`, `y >= 2`
   - `non_static_animation`: mean consecutive frame pixel-diff ratio `>= 0.015` (1.5%)
   - `loop_continuity`: wrap-around diff (`7 -> 0`) `<= 2.5 * mean_consecutive_diff`

## Scoring Axes (20 pts each = 100 pts)

1. `wheel_rotation_motion` — active rotating spokes, tires, and amber/teal valve markers in both lower wheel zones (`y in [36..58]`).
2. `camel_anatomy_and_style_match` — warm sandy-tan/ochre/sienna 3-tone camel coat + curved hump/neck/head silhouette, matching 3-tone vintage teal bicycle, and crisp deep-indigo outline contrast.
3. `shading_and_palette_richness` — sweet-spot `12..24` color pixel-art palette with shadow/midtone/highlight ramps.
4. `outline_and_silhouette_clarity` — crisp dark outer ink outline (`luma <= 95`) around upper/lower silhouette with zero 1px orphan noise.
5. `animation_fluidity_and_loop` — smooth 8-frame motion (`3%..18%` diff), steady pacing (`CV <= 0.45`), and smooth `7 -> 0` loop wrap (`0.5x..1.5x`).

## Iteration Loop

1. Run baseline or iteration:
   ```bash
   node ../../dist/cli.js run --exec "node evaluate.mjs" --label "<hypothesis>"
   ```
2. Visually inspect `out/latest_contact.png` with `read_file` after every meaningful edit.
3. Log and advance visual defects with `defect add` / `defect advance`.
4. Submit independent visual review with `review submit --generator aseprite-style-transfer --reviewer visual-qa-critic`.
5. Finish with `plot` and `distill`, then render both reels (`progression_comparison.gif/.mp4` and `style_transfer_pair.gif/.mp4`).
