# Isometric Floating Island Campfire Diorama — RSI Run Summary

## Outcome
- **Baseline (`H000`, iter 1):** `32.31 / 100` (failed `non_static_animation` guardrail; flat 4-color static diamond slab)
- **Final (`H006`, iter 8):** **`99.86 / 100`** (`+67.55` pts, all **5/5 guardrails PASS**, independent visual review `REV-001: PASS`)

## Final Axis Breakdown (`H006`)
| Axis | Score | Notes |
| --- | ---: | --- |
| `isometric_depth_and_silhouette` | **20.00 / 20** | Tapered craggy floating cone, `spanY=73px`, `fgPx=2648.5`, `orphans=0` |
| `warm_fire_vs_cool_night_lighting` | **20.00 / 20** | Warm firelight (`127.5` px) vs cool twilight indigo/teal/cyan (`2163.3` px) |
| `shading_and_palette_richness` | **20.00 / 20** | Curated 26-color opaque palette across shadow/mid/highlight ramps |
| `outline_and_craft_clarity` | **19.89 / 20** | Dark twilight ink outline (`98.42%`), `clusterRatio=91.1%`, `cohesion=97.8%` |
| `living_animation_and_loop` | **19.97 / 20** | `meanDiff=15.11%`, `wrap=0.99x`, `CV=0.03`, `3/3` active motion zones |

## Guardrails (`H006`)
- `aseprite_export_ok`: **PASS** (`diorama.aseprite` 14,409 bytes, `768x96` `sheet.png`, upscaled GIF)
- `palette_discipline`: **PASS** (`26 <= 32` unique non-transparent colors)
- `frame_margins_clean`: **PASS** (`x=[18..78], y=[12..88]` inside `[3..92]`)
- `non_static_animation`: **PASS** (`15.11% >= 1.2%`)
- `loop_continuity`: **PASS** (`wrap 7->0 = 14.94%`, `0.99x <= 2.5x`)

## Iteration Progression
| Iter | Hyp | Decision | Score | Summary |
| ---: | --- | --- | ---: | --- |
| 1 | `H000` | `BASELINE` | `32.31` | Flat 4-color static diamond slab (fails `non_static_animation`) |
| 2 | `H001` | `OUTER_ESCALATE` | `0.00` | Lua 5.4 syntax error (`math.pow` removed; replaced with `^`) |
| 3 | `H001` | `BASELINE` | `83.99` | Sculpted floating island, twilight rock strata, hanging roots, ink outline |
| 4 | `H002` | `KEEP` | `90.73` | Tapered rock cone, 3 pine trees, A-frame tent, stone-ring campfire & log bench |
| 5 | `H003` | `KEEP` | `93.99` | Spring pond, cascading cyan waterfall, crisp 2:1 isometric tent, separated logs |
| 6 | `H004` | `KEEP` | `99.63` | Smooth continuous 8-frame bob, flickering fire, smoke, embers, swaying pines |
| 7 | `H005` | `REVERT` | `99.76` | Wispy borderless smoke, flush stream notch, mushrooms (below `+0.5` min_delta) |
| 8 | `H006` | `KEEP` | **`99.86`** | Billowing smoke curls, gentle glow pulse, warm firewood accents (`--min-delta 0.2`) |

## Archived Artifacts
- `discovered_draw_diorama.lua` — final winning Aseprite Lua script
- `diorama.aseprite` / `before_diorama.aseprite`
- `after_diorama.gif` / `before_diorama.gif`
- `after_contact.png` / `before_contact.png`
- `progression_comparison.gif` (`768x384` side-by-side Before -> After)
- `progression_comparison.mp4` (`768x384`, H.264 `yuv420p`, 4 loops = 3.84s)
- `staircase.svg`, `frontier.json`, `ledger.jsonl`, `LESSONS.md`, `RUN_SUMMARY.md`
