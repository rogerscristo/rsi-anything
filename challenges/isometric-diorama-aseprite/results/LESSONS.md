# LESSONS — isometric-diorama-aseprite

- Template: `general`
- Iterations: 8
- Best Score: 99.8600 (iter 8)
- Min Improvement Delta: 0.5
- Active Reviews: 1 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 32.3100 | baseline | H000 baseline flat 4-color isometric slab | non_static_animation |
| 2 | OUTER_ESCALATE | 0.0000 | baseline | H001 sculpted floating island, twilight rock strata, hanging roots & ink outline | aseprite_export_ok, palette_discipline, frame_margins_clean, non_static_animation, loop_continuity |
| 3 | BASELINE | 83.9900 | baseline | H001 sculpted floating island, twilight rock strata, hanging roots & ink outline | - |
| 4 | KEEP | 90.7300 | +6.7400 | H002 tapered cone island, 3 pine trees, A-frame tent, stone-ring campfire & log bench | - |
| 5 | KEEP | 93.9900 | +3.2600 | H003 spring pond, cascading cyan waterfall, crisp isometric A-frame tent & separated logs | - |
| 6 | KEEP | 99.6300 | +5.6400 | H004 continuous 8-frame loop: bob, flickering fire, smoke, embers, swaying pines & silky waterfall | - |
| 7 | REVERT | 99.7600 | +0.1300 | H005 wispy borderless smoke, flat recessed spring stream, cliff notch, mushrooms & tighter silhouette | - |
| 8 | KEEP | 99.8600 | +0.2300 | H006 billowing translucent smoke curls, clean clusters, gentle glow breathing & warm firewood highlights | - |

## Kept Mutations

### Iter 1 (BASELINE, score 32.3100) — H000 baseline flat 4-color isometric slab
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 32.3100 with failed guardrails (non_static_animation); not promoted to best_config.

### Iter 3 (BASELINE, score 83.9900) — H001 sculpted floating island, twilight rock strata, hanging roots & ink outline
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 83.9900 with all guardrails passing.

### Iter 4 (KEEP, score 90.7300) — H002 tapered cone island, 3 pine trees, A-frame tent, stone-ring campfire & log bench
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 83.9900 to 90.7300 (delta +6.7400 >= min delta 0.5000).

### Iter 5 (KEEP, score 93.9900) — H003 spring pond, cascading cyan waterfall, crisp isometric A-frame tent & separated logs
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 90.7300 to 93.9900 (delta +3.2600 >= min delta 0.5000).

### Iter 6 (KEEP, score 99.6300) — H004 continuous 8-frame loop: bob, flickering fire, smoke, embers, swaying pines & silky waterfall
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 93.9900 to 99.6300 (delta +5.6400 >= min delta 0.5000).

### Iter 8 (KEEP, score 99.8600) — H006 billowing translucent smoke curls, clean clusters, gentle glow breathing & warm firewood highlights
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 99.6300 to 99.8600 (delta +0.2300 >= min delta 0.2000).

## Reverted & Escalated Experiments

- **Iter 2 (OUTER_ESCALATE)** score 0.0000 [H001 sculpted floating island, twilight rock strata, hanging roots & ink outline]: Guardrail veto (aseprite_export_ok, palette_discipline, frame_margins_clean, non_static_animation, loop_continuity); top bottleneck "aseprite_export_ok" requires OUTER_LOOP_GENERATION.
- **Iter 7 (REVERT)** score 99.7600 [H005 wispy borderless smoke, flat recessed spring stream, cliff notch, mushrooms & tighter silhouette]: Composite score 99.7600 below required 100.1300 (best 99.6300 + min delta 0.5000).

## Active Outer-Loop Patches

### living_animation_and_loop (medium)
- Fault Units: draw_diorama.lua:animation
- Diagnosis: meanDiff=8.72%, pacingCV=0.79, wrapRatio=0.09, activeZones=2/3.
- Prescription: Target 1.5%–15% pixel change per transition with steady pacing (CV <= 0.45), smooth wrap-around (0.5x–1.5x), and living motion in fire/smoke, island/foliage, and waterfall/underside zones.
- Prompt Patch: Address living_animation_and_loop: meanDiff=8.72%, pacingCV=0.79, wrapRatio=0.09, activeZones=2/3.. Action: Target 1.5%–15% pixel change per transition with steady pacing (CV <= 0.45), smooth wrap-around (0.5x–1.5x), and living motion in fire/smoke, island/foliage, and waterfall/underside zones..
