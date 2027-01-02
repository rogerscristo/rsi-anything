# Camel Bicycle Style-Transfer — Autonomous RSI Run Summary

- **Challenge:** `camel-bicycle-style-transfer` (`64x64`, 8-frame loop, 100 ms/frame = 10 FPS)
- **Source style reference:** [`challenges/pelican-bicycle-sprite/`](../../pelican-bicycle-sprite/) (read-only)
- **Engine:** Headless `/opt/homebrew/bin/aseprite` + `/opt/homebrew/bin/ffmpeg` + `evaluate.mjs`
- **Editable target:** `draw_camel.lua` only (`evaluate.mjs`, `seed.lua`, `png_codec.mjs` untouched)
- **Score trajectory:** **`34.08` → `100.00` (+65.92 pts)**
- **Iterations:** 6 total (`H000` baseline failed `non_static_animation`, `H001` promoted baseline, `H002`–`H005` KEEP)
- **Independent visual review:** `REV-001` (`PASS`, `aseprite-style-transfer` → `visual-qa-critic`, artifact `out/latest_contact.png`)

## Iteration Table

| Iter | Hypothesis | Parent | Decision | Score | Colors | Mean Diff | Wrap Ratio | Key Change & Visual Notes |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | `H000` | — | BASELINE (unpromoted) | `34.08` | 4 | 0.49% | 0.00x | Crude blocky 4-color rectangle-camel with square hump on static wireframe wheels. Failed `non_static_animation`. |
| 2 | `H001` | 1 | BASELINE (promoted) | `89.62` | 17 | 4.69% | 0.82x | Transferred exact Pelican vintage teal cruiser frame, brass headlamp, rear fender, leather saddle, crankset/pedals, 8-phase rotating spoked wheels, and grounded scrolling road shadow ticks onto the blocky camel. All 5 guardrails PASS. |
| 3 | `H002` | 2 | KEEP (`+1.24`) | `90.86` | 19 | 10.35% | 0.82x | Expressive 3-tone dromedary camel anatomy: teardrop hump, U-arched neck, floppy ear, sloped cream muzzle with nostril & smile, tufted tail, front legs gripping bars, and 2-bone IK pedaling hind legs with hooves. |
| 4 | `H003` | 3 | KEEP (`+9.14`) | `100.00` | 22 | 14.30% | 0.84x | Transferred 1px deep-indigo (`#181A2C`) silhouette outline, fluttering coral-red scarf above the hump, sleeker tapered 2-bone IK hind legs, curved tufted tail above rear fender. |
| 5 | `H004` | 4 | KEEP (`0.00`*) | `100.00` | 22 | 13.94% | 0.83x | Visual QA polish: sleeker 14px scarf wind curve matching Pelican, smooth sunlit hump/head dome, clearer floppy ear with cream inner highlight, warm gripping hoof, cleaned stray code reference. |
| 6 | `H005` | 5 | KEEP (`0.00`*) | `100.00` | 22 | 13.96% | 0.82x | Final micro-polish: lowered gleaming 2x2 eye 1px inside sandy-tan brow ridge, tilted floppy ear rearward, slightly fuller silky coral-red scarf ribbon clearing hump dome cleanly. |

*\*Note: `H004` and `H005` ran with `--min-delta 0 --tie-break-min runtime_ms --tie-break-delta 20` because `H003` had already reached the `100.00` ceiling.*

## Final Axis Breakdown (`H005`)

- `wheel_rotation_motion`: **`20.00 / 20`** (`L=17.65%, 8/8 unique`, `R=16.82%, 8/8 unique`)
- `camel_anatomy_and_style_match`: **`20.00 / 20`** (`mean_camel_coat_px=288.25`, `mean_teal_bike_px=91.25`, `mean_indigo_contrast_px=129.88`)
- `shading_and_palette_richness`: **`20.00 / 20`** (`22` unique colors, sharing 17 exact RGB values with Pelican reference)
- `outline_and_silhouette_clarity`: **`20.00 / 20`** (`80.86%` boundary dark outline, `89.70%` upper, `0.00` orphans)
- `animation_fluidity_and_loop`: **`20.00 / 20`** (`mean_diff=13.96%`, `CV=0.16`, `wrap_ratio=0.82x`)

## Guardrails (Final `H005`)

| Guardrail | Status | Value | Threshold |
| --- | --- | --- | --- |
| `aseprite_export_ok` | PASS | `camel.aseprite` (11,736 bytes), `512x64` `sheet.png` | `true` |
| `palette_discipline` | PASS | `22` colors | `<= 32` |
| `frame_margins_clean` | PASS | `x=[7..56], y_min=6` | `x in [2..61], y >= 2` |
| `non_static_animation` | PASS | `0.1396` (13.96%) | `>= 0.015` |
| `loop_continuity` | PASS | `0.1140` (0.82x mean diff) | `<= 0.3491` (2.5x) |

## Verified Defects

- `DEF-001` (`critical` → `verified`): Static wireframe wheels with no spokes or rotation.
- `DEF-002` (`high` → `verified`): Missing vintage teal cruiser frame, headlamp, and road shadow.
- `DEF-003` (`critical` → `verified`): Blocky flat rectangle-camel with square hump and static stick legs.
- `DEF-004` (`high` → `verified`): Missing deep-indigo 1px silhouette outline and fluttering coral-red scarf.

## Archived Artifacts

- `discovered_draw_camel.lua` — final Aseprite Lua generator (`H005`)
- `camel.aseprite` / `before_camel.aseprite` — native layered Aseprite source files (`bg`, `bike`, `camel`)
- `before_camel.gif` / `after_camel.gif` — 6x upscaled nearest-neighbor animated GIFs (`384x384`)
- `before_contact.png` / `after_contact.png` — 4x2 contact sheets (`1024x512`)
- `progression_comparison.gif` & `progression_comparison.mp4` — 4-stage animated progression strip (`1024x296`: `34.1` → `89.6` → `90.9` → `100.0`)
- `style_transfer_pair.gif` & `style_transfer_pair.mp4` — side-by-side style-transfer pair (`768x424`: `PELICAN (100.0)` | `CAMEL (100.0)`)
- `staircase.svg`, `frontier.json`, `ledger.jsonl`, `LESSONS.md`, `RUN_SUMMARY.md`
