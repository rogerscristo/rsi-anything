# LESSONS — shader-art-loop

- Template: `general`
- Iterations: 8
- Best Score: 100.0000 (iter 6)
- Min Improvement Delta: 0.5
- Active Reviews: 1 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 30.4100 | baseline | baseline flat blue gradient | non_static_motion |
| 2 | OUTER_ESCALATE | 67.7500 | baseline | synthwave sky and sliced scrolling sun | non_static_motion |
| 3 | BASELINE | 99.1900 | baseline | 3D perspective neon scrolling grid floor | - |
| 4 | REVERT | 98.4600 | -0.7300 | parallax mountains stars aurora and AA grid | - |
| 5 | OUTER_ESCALATE | 95.3900 | -3.8000 | cinematic synthwave canyon AA grid and ripples | - |
| 6 | KEEP | 100.0000 | +0.8100 | volumetric sun rays clean AA horizon and 2-cycle grid | - |
| 7 | REVERT | 100.0000 | +0.0000 | silky mist horizon vignette and crisp sun polish | - |
| 8 | REVERT | 100.0000 | +0.0000 | analytical box-filter AA grid eliminates horizon stipple | - |

## Kept Mutations

### Iter 1 (BASELINE, score 30.4100) — baseline flat blue gradient
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 30.4100 with failed guardrails (non_static_motion); not promoted to best_config.

### Iter 3 (BASELINE, score 99.1900) — 3D perspective neon scrolling grid floor
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 99.1900 with all guardrails passing.

### Iter 6 (KEEP, score 100.0000) — volumetric sun rays clean AA horizon and 2-cycle grid
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 99.1900 to 100.0000 (delta +0.8100 >= min delta 0.5000).

## Reverted & Escalated Experiments

- **Iter 2 (OUTER_ESCALATE)** score 67.7500 [synthwave sky and sliced scrolling sun]: Guardrail veto (non_static_motion); top bottleneck "non_static_motion" requires OUTER_LOOP_GENERATION.
- **Iter 4 (REVERT)** score 98.4600 [parallax mountains stars aurora and AA grid]: Composite score 98.4600 below required 99.6900 (best 99.1900 + min delta 0.5000).
- **Iter 5 (OUTER_ESCALATE)** score 95.3900 [cinematic synthwave canyon AA grid and ripples]: Composite score 95.3900 did not beat 99.6900; top bottleneck "loop_seamlessness" requires OUTER_LOOP_GENERATION.
- **Iter 7 (REVERT)** score 100.0000 [silky mist horizon vignette and crisp sun polish]: Composite score 100.0000 below required 100.5000 (best 100.0000 + min delta 0.5000).
- **Iter 8 (REVERT)** score 100.0000 [analytical box-filter AA grid eliminates horizon stipple]: Composite score 100.0000 below required 100.5000 (best 100.0000 + min delta 0.5000).

## Active Outer-Loop Patches

### loop_seamlessness (medium)
- Fault Units: shader.mjs
- Diagnosis: wrapRatio=1.45 (ideal ~1.0, wrapMae=0.0586).
- Prescription: Ensure all animation frequencies are integer multiples of 2*pi*t and use constant-speed cyclic travel so frame 15 flows seamlessly into frame 0.
- Prompt Patch: Address loop_seamlessness: wrapRatio=1.45 (ideal ~1.0, wrapMae=0.0586).. Action: Ensure all animation frequencies are integer multiples of 2*pi*t and use constant-speed cyclic travel so frame 15 flows seamlessly into frame 0..
