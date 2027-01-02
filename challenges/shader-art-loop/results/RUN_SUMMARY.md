# Shader Art Loop — Run Summary

Autonomous 8-run (`H000`–`H007`) visually-verified RSI loop evolving [shader.mjs](../shader.mjs) from a near-static vertical blue gradient into a seamless 16-frame (`160x120`, 16 FPS) retro-synthwave sunset animation with analytical box-filter anti-aliasing.

## Headline Result

- **Baseline (`H000`, iter 1)**: `30.41 / 100` (failed `non_static_motion`, MAE `0.0007`)
- **Final (`H007`, iter 8)**: **`100.00 / 100`** (`+69.59` pts; all 5 scoring axes **`20.00 / 20`**, all 4 guardrails **PASS**)
- **First 100.00 KEEP (`H005`, iter 6)**: `100.00 / 100` (`render_ms=71.43 ms`, `wrap_ratio=0.97`, `diff_cv=0.15`)
- **Selected visual winner (`H007`, iter 8)**: `100.00 / 100` — reverted by CLI only because `100.00 < 100.00 + min_delta(0.50)`, visually superior to `H005` because analytical box-filter coverage attenuation eliminates far-horizon stipple dots and lowers `diff_cv` (`0.15 -> 0.12`) and `max_luma_jump` (`0.0111 -> 0.0100`).
- **Independent visual review (`REV-001`)**: `PASS` (`shader-author` vs `visual-qa-critic`)

## Iteration Trajectory

| Hyp | Iter | Decision | Score | Render ms | MAE | Wrap | CV | Key Change & Visual Findings |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| `H000` | 1 | `BASELINE` | `30.41` | `16.97` | `0.0007` | `1.59x` | `0.48` | Flat blue vertical gradient with 1% pulse; fails `non_static_motion`. |
| `H001` | 2 | `OUTER_ESCALATE` | `67.75` | `25.47` | `0.0036` | `0.87x` | `0.12` | Twilight sky + sliced scrolling sunset sun; empty lower plane, still fails `non_static_motion`. |
| `H002` | 3 | `BASELINE` | `99.19` | `32.15` | `0.0371` | `0.94x` | `0.25` | Added 3D perspective neon cyan/magenta grid; all 4 guardrails pass, slight horizon moire dots. |
| `H003` | 4 | `REVERT` | `98.46` | `55.66` | `0.0336` | `1.25x` | `0.25` | Parallax mountains, stars, aurora; sinusoidal shift raised `wrap_ratio` and ACES washed sky. |
| `H004` | 5 | `OUTER_ESCALATE` | `95.39` | `65.68` | `0.0403` | `1.45x` | `0.21` | Heroic faceted cyan/magenta rim-lit valley, cross-glint stars, ocean ripples; single-cycle grid bottom bar peaked MAE at frames `14->15->0->1`. |
| `H005` | 6 | `KEEP` | `100.00` | `71.43` | `0.0624` | `0.97x` | `0.15` | Volumetric radial sun rays, 2-cycle finer grid, brighter filmic shoulder (`p95=0.884`). First 100/100 score. |
| `H006` | 7 | `REVERT` | `100.00` | `73.80` | `0.0571` | `0.94x` | `0.14` | Horizon mist clamp, corner vignette, sharper sun slices (`spatial_coherence` `1.34 -> 1.41`). |
| `H007` | 8 | `REVERT` | `100.00` | `75.21` | `0.0657` | `0.94x` | `0.12` | Analytical box-filter anti-aliasing on receding perspective lines — zero horizon stipple, silkiest motion (`diff_cv=0.12`, `max_luma_jump=0.01`). |

## Final Metrics (`H007`, `discovered_shader.mjs`)

- **Guardrails (all 4 PASS)**:
  - `valid_rgb_bounds`: `PASS` (`0` invalid pixels across 307,200 samples; range `[0.0071, 1]`)
  - `non_static_motion`: `PASS` (`0.0657 >= 0.015`)
  - `seamless_loop_continuity`: `PASS` (`wrap_mae=0.0620 <= 0.1445`, `wrap_ratio=0.94x`)
  - `runtime_under_5s`: `PASS` (`75.21 ms <= 5000 ms`, ~66× headroom)
- **Scoring Axes**:
  - `dynamic_range_and_contrast`: `20.00 / 20` (`p05=0.0287`, `p95=0.8855`, `range=0.8569`, `std=0.2844`)
  - `spatial_structure_and_detail`: `20.00 / 20` (`edge_density=0.3945`, `edge_mag=0.1479`, `coherence=1.3636`)
  - `color_harmony_and_richness`: `20.00 / 20` (`active_hue_bins=8`, `warm=0.4435`, `cool=0.2856`, `mean_sat=0.6279`)
  - `temporal_fluidity`: `20.00 / 20` (`mae=0.0657`, `diff_cv=0.12`, `max_luma_jump=0.0100`)
  - `loop_seamlessness`: `20.00 / 20` (`wrap_ratio=0.94x`)

## Archived Artifacts

- `discovered_shader.mjs` — final verified `H007` shader
- `before_contact.png` / `after_contact.png` — 4×4 frame contact sheets (`00..15`)
- `before_shader.gif` / `after_shader.gif` — 320×240 looping animations
- `progression_comparison.gif` — 640×240 side-by-side Before → After GIF
- `progression_comparison.mp4` — 640×240 H.264 `yuv420p` video (4 loops, 64 frames, 4.0s)
- `staircase.svg` — RSI score progression chart
- `frontier.json` — Pareto frontier export (`compositeScore` vs `render_ms`)
- `ledger.jsonl` — complete 8-run evaluation ledger
- `LESSONS.md` — distilled RSI lessons
- `RUN_SUMMARY.md` — this report
