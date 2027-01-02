# Pelican Bicycle Sprite — Autonomous RSI Run Summary

- **Challenge:** `pelican-bicycle-sprite` (`64x64`, 8-frame loop, 100 ms/frame = 10 FPS)
- **Engine:** Headless `/opt/homebrew/bin/aseprite` + `/opt/homebrew/bin/ffmpeg` + `evaluate.mjs`
- **Editable target:** `draw_pelican.lua` only (`evaluate.mjs`, `seed.lua`, `png_codec.mjs` untouched)
- **Score trajectory:** **`34.75` → `100.00` (+65.25 pts)**
- **Iterations:** 7 total (`H000` baseline failed guardrails, `H001` promoted baseline, `H002`–`H003` KEEP, `H004` REVERT, `H005`–`H006` KEEP)
- **Independent visual review:** `REV-001` (`PASS`, `aseprite-lua-artist` → `visual-qa-critic`)

## Iteration Table

| Iter | Hypothesis | Parent | Decision | Score | Colors | Mean Diff | Wrap Ratio | Key Change & Visual Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `H000` | — | BASELINE (unpromoted) | `34.75` | 4 | 0.33% | 0.00x | Crude blocky 4-color seed; static circles, flat rectangle beak, single stick leg. Failed `non_static_animation`. |
| 2 | `H001` | 1 | BASELINE (promoted) | `82.54` | 13 | 5.47% | 0.91x | Vintage teal diamond frame, fender, cruiser bars, leather saddle, chainring/cranks/pedals, 8-phase rotating spoked wheels with tread highlights & valve markers. All 5 guardrails PASS. |
| 3 | `H002` | 2 | KEEP (`+6.25`) | `88.79` | 18 | 13.39% | 1.01x | Expressive pelican anatomy: S-curved neck, plump body, tail tuft, crest feathers, dark eye + sparkle, oversized golden-orange curved beak & gular pouch, wing gripping handlebar, 2-bone IK pedaling legs & webbed feet. |
| 4 | `H003` | 3 | KEEP (`+11.18`) | `99.97` | 18 | 15.41% | 0.81x | Crisp 1px deep-indigo silhouette outline (`applyOutline`), 3-tone plumage/beak/teal ramps, trimmed beak tip, follow-through head/pouch bounce synced to pedal stroke. |
| 5 | `H004` | 4 | REVERT (`-0.44`) | `99.53` | 21 | 16.57% | 0.81x | Added fluttering coral-red scarf, brass headlamp, scrolling road dashes, floating speed lines. Visually charming, but floating lines lowered outline cohesion and scarf collar pushed warm beak-zone pixels to `117.0` (`> 115`). |
| 6 | `H005` | 4 | KEEP (`+0.03`*) | `100.00` | 21 | 16.00% | 0.83x | Branched from `H003`: kept coral-red scarf lifted cleanly above tail/fender, trimmed gular beak (`101.5 px`), removed detached floating speed lines, grounded scrolling road ticks on shadow, sleek brass headlamp, softened IK. |
| 7 | `H006` | 6 | KEEP (`0.00`*) | `100.00` | 21 | 15.81% | 0.81x | Final artist polish: tapered bird shins (eliminated heavy vertical shin thickness on frames 3/7), always-windswept crest feathers, wing-hand knuckle highlight, crisp 2x2 eye with shadow catchlight. |

*\*Note: `H005` used `--min-delta 0.01` and `H006` used `--min-delta 0` with `--tie-break-min runtime_ms --tie-break-delta 20` because `H003` (`99.97`) left `< 0.5` headroom below the `100.00` ceiling.*

## Final Axis Breakdown (`H006`)

- `wheel_rotation_motion`: **`20.00 / 20`** (`L=18.14%, 8/8 unique`, `R=17.49%, 8/8 unique`)
- `pelican_anatomy_and_beak`: **`20.00 / 20`** (`mean_beak_px=100.5`, `mean_plumage_px=214.0`)
- `shading_and_palette_richness`: **`20.00 / 20`** (`21` unique colors across cohesive coastal ramps)
- `outline_and_silhouette_clarity`: **`20.00 / 20`** (`80.85%` boundary dark outline, `89.49%` upper, `0.00` orphans)
- `animation_fluidity_and_loop`: **`20.00 / 20`** (`mean_diff=15.81%`, `CV=0.18`, `wrap_ratio=0.81x`)

## Guardrails (Final `H006`)

| Guardrail | Status | Value | Threshold |
| --- | --- | --- | --- |
| `aseprite_export_ok` | PASS | `pelican.aseprite` (12,177 bytes), `512x64` `sheet.png` | `true` |
| `palette_discipline` | PASS | `21` colors | `<= 32` |
| `frame_margins_clean` | PASS | `x=[7..56], y_min=6` | `x in [2..61], y >= 2` |
| `non_static_animation` | PASS | `0.1581` (15.81%) | `>= 0.015` |
| `loop_continuity` | PASS | `0.1279` (0.81x mean diff) | `<= 0.3952` (2.5x) |

## Verified Defects

- `DEF-001` (`critical` → `verified`): Static wheels with no spokes or rotation.
- `DEF-002` (`high` → `verified`): Flat unshaded 4-color blocky pelican without beak pouch.
- `DEF-003` (`critical` → `verified`): Static stick leg with no crank, pedals, or pedaling cycle.
- `DEF-004` (`high` → `verified`): Missing crisp dark silhouette outline and motion polish.

## Archived Artifacts

- `discovered_draw_pelican.lua` — final Aseprite Lua generator (`H006`)
- `pelican.aseprite` / `before_pelican.aseprite` — native layered Aseprite source files (`bg`, `bike`, `pelican`)
- `before_pelican.gif` / `after_pelican.gif` — 6x upscaled nearest-neighbor animated GIFs (`384x384`)
- `before_contact.png` / `after_contact.png` — 4x2 contact sheets (`1024x512`)
- `progression_comparison.gif` — side-by-side Before → After animated GIF (`768x384`, 8 frames)
- `progression_comparison.mp4` — side-by-side Before → After H.264 `yuv420p` video (`768x384`, 4 loop cycles = 3.2s)
- `staircase.svg`, `frontier.json`, `ledger.jsonl`, `LESSONS.md`, `RUN_SUMMARY.md`
