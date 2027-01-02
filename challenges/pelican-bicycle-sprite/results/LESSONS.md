# LESSONS — pelican-bicycle-sprite

- Template: `general`
- Iterations: 7
- Best Score: 100.0000 (iter 7)
- Min Improvement Delta: 0.5
- Active Reviews: 1 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 34.7500 | baseline | [H000] Blocky static 4-color seed | non_static_animation |
| 2 | BASELINE | 82.5400 | baseline | [H001] Teal vintage bike geometry with rotating spoked wheels and crankset | - |
| 3 | KEEP | 88.7900 | +6.2500 | [H002] Expressive pelican anatomy with gular beak pouch, gripping wing, and IK pedaling legs | - |
| 4 | KEEP | 99.9700 | +11.1800 | [H003] Crisp 1px dark indigo silhouette outline, 3-tone shading, and follow-through pouch jiggle | - |
| 5 | REVERT | 99.5300 | -0.4400 | [H004] Fluttering coral-red scarf, scrolling road dashes, speed lines, brass headlamp, softened leg IK | - |
| 6 | KEEP | 100.0000 | +0.0300 | [H005] Refine scarf trajectory, sleeker gular beak, smooth leg IK, grounded road ticks | - |
| 7 | KEEP | 100.0000 | +0.0000 | [H006] Tapered bird shins, windswept crest feathers, knuckle highlight, crisp 2x2 eye | - |

## Kept Mutations

### Iter 1 (BASELINE, score 34.7500) — [H000] Blocky static 4-color seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 34.7500 with failed guardrails (non_static_animation); not promoted to best_config.

### Iter 2 (BASELINE, score 82.5400) — [H001] Teal vintage bike geometry with rotating spoked wheels and crankset
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 82.5400 with all guardrails passing.

### Iter 3 (KEEP, score 88.7900) — [H002] Expressive pelican anatomy with gular beak pouch, gripping wing, and IK pedaling legs
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 82.5400 to 88.7900 (delta +6.2500 >= min delta 0.5000).

### Iter 4 (KEEP, score 99.9700) — [H003] Crisp 1px dark indigo silhouette outline, 3-tone shading, and follow-through pouch jiggle
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 88.7900 to 99.9700 (delta +11.1800 >= min delta 0.5000).

### Iter 6 (KEEP, score 100.0000) — [H005] Refine scarf trajectory, sleeker gular beak, smooth leg IK, grounded road ticks
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 99.9700 to 100.0000 (delta +0.0300 >= min delta 0.0100).

### Iter 7 (KEEP, score 100.0000) — [H006] Tapered bird shins, windswept crest feathers, knuckle highlight, crisp 2x2 eye
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 100.0000 to 100.0000 (delta +0.0000 >= min delta 0.0000).

## Reverted & Escalated Experiments

- **Iter 5 (REVERT)** score 99.5300 [[H004] Fluttering coral-red scarf, scrolling road dashes, speed lines, brass headlamp, softened leg IK]: Composite score 99.5300 below required 100.4700 (best 99.9700 + min delta 0.5000).

## Active Outer-Loop Patches

### outline_and_silhouette_clarity (medium)
- Fault Units: draw_pelican.lua:pelican, draw_pelican.lua:bike
- Diagnosis: Boundary dark-outline ratio=24.6% (upper=18.2%, lower=36.6%), mean orphans=0.00, mean components=1.00.
- Prescription: Wrap foreground silhouette in a deliberate dark ink outline (luma <= 85) and remove detached 1px orphan speckles.
- Prompt Patch: Address outline_and_silhouette_clarity: Boundary dark-outline ratio=24.6% (upper=18.2%, lower=36.6%), mean orphans=0.00, mean components=1.00.. Action: Wrap foreground silhouette in a deliberate dark ink outline (luma <= 85) and remove detached 1px orphan speckles..

### pelican_anatomy_and_beak (medium)
- Fault Units: draw_pelican.lua:pelican
- Diagnosis: Mean beak px=129.1, plumage px=227.1, upper dark contrast px=13.8.
- Prescription: Sculpt an unmistakable pelican silhouette: S-curved neck, rounded feathered body, wing feathers, bright golden-orange beak with rounded gular pouch, crisp dark eye and outline contrast.
- Prompt Patch: Address pelican_anatomy_and_beak: Mean beak px=129.1, plumage px=227.1, upper dark contrast px=13.8.. Action: Sculpt an unmistakable pelican silhouette: S-curved neck, rounded feathered body, wing feathers, bright golden-orange beak with rounded gular pouch, crisp dark eye and outline contrast..
