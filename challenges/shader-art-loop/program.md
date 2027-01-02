# Shader Art Loop — Agent Playbook

You are evolving a zero-dependency procedural 3D/demo-scene shader (`shader.mjs`) that renders a **160x120, 16-frame seamless loop (16 FPS = 1.0s)**.

- **Editable file**: `shader.mjs` ONLY.
- **Read-only files**: `evaluate.mjs`, `png_codec.mjs`, `seed.mjs`.
- **Objective**: maximize `compositeScore` (`0..100`) while passing all 4 non-circular guardrails AND looking genuinely stunning on visual inspection.

## Shader Contract

```js
export function shadePixel(u, v, t) {
  // u, v in [0, 1] (screen coordinates; v=0 top, v=1 bottom)
  // t in [0, 1) (seamless loop phase)
  return [r, g, b]; // finite numbers in [0, 1]
}
```

Keep rendering fast and allocation-light (avoid creating temporary arrays/objects inside hot raymarch loops).

## Hard Guardrails (`nonCircular: true`)

1. `valid_rgb_bounds`: every pixel across all 16 frames returns finite `[r, g, b]` in `[0, 1]`.
2. `non_static_motion`: mean consecutive frame RGB MAE `>= 0.015`.
3. `seamless_loop_continuity`: wrap-around MAE (`frame 15 -> frame 0`) `<= 2.2 * mean_consecutive_mae`.
4. `runtime_under_5s`: rendering all 16 frames of `160x120` finishes in `<= 5000 ms`.

## Scoring Axes (20 pts each = 100 pts)

1. `dynamic_range_and_contrast` — full tonal range (deep shadows `p05 <= 0.14`, glowing highlights `p95 >= 0.82`, balanced spread).
2. `spatial_structure_and_detail` — Sobel edge density and multi-scale coarse-to-fine coherence (rewards silhouettes, horizons, reflections, rays; penalizes flat gradients and white noise).
3. `color_harmony_and_richness` — multi-hue palette with rich saturation and warm+cool contrast (e.g., amber/magenta against cyan/indigo).
4. `temporal_fluidity` — steady frame-to-frame motion (`MAE in [0.025..0.14]`), low variance across transitions, no global brightness flicker.
5. `loop_seamlessness` — wrap-around diff (`15 -> 0`) matches mean consecutive diff (`wrapRatio` near `1.0`).

## Creative Direction Ideas

Pick a strong demo-scene concept and commit to crisp composition, lighting, and atmosphere:

- **Synthwave retro sun**: striped glowing sunset disc sinking into a reflective neon ocean with scrolling wave crests, distant mountain ridge silhouettes, drifting stars, and perspective horizon glow.
- **Raymarched glowing ringed planet**: lit gas giant with banded atmosphere, tilted translucent rings casting/receiving shadows, starfield, subtle nebula, and an orbiting specular highlight.
- **Crystal torus / chrome knot**: SDF raymarched twisting torus knot with Fresnel rim lighting, iridescent palette shift, volumetric glow halo, and floating dust/grid floor.

## Iteration Loop

1. Run baseline or iteration:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
   (Or run `node evaluate.mjs` directly for quick checks.)
2. **Visually inspect `out/latest_contact.png` with `read_file`:**
   - Check silhouette clarity, horizon/depth composition, color balance, specular glow, anti-banding, motion pacing across frames `00..15`, and seamless `15 -> 00` continuity.
   - Optionally open `out/latest_shader.gif` or `out/latest_shader.mp4` to review real-time playback.
   - Record an independent visual review if using `rsi`:
     ```bash
     rsi review submit --unit shader-loop --artifact out/latest_contact.png --verdict <PASS|FAIL> --notes "<visual critique>"
     ```
3. Edit `shader.mjs` using exact periodic math (`2*pi*k*t` with integer `k`, tileable scrolling offsets) and tone mapping (`aces` or Reinhard) so highlights bloom cleanly while shadows stay rich.
4. Repeat until all guardrails pass, score climbs, and the `4x4` contact sheet looks cohesive and memorable.
5. Finish with `rsi plot` and `rsi distill`.
