# LESSONS — camel-bicycle-style-transfer

- Template: `general`
- Iterations: 6
- Best Score: 100.0000 (iter 6)
- Min Improvement Delta: 0.5
- Active Reviews: 1 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 34.0800 | baseline | [H000] Blocky static 4-color camel seed | non_static_animation |
| 2 | BASELINE | 89.6200 | baseline | [H001] Transferred vintage teal cruiser bike, brass headlamp, 8-phase rotating wheels, road shadow | - |
| 3 | KEEP | 90.8600 | +1.2400 | [H002] Expressive 3-tone dromedary camel anatomy, curved hump, arched neck, muzzle, tufted tail, 2-bone IK legs | - |
| 4 | KEEP | 100.0000 | +9.1400 | [H003] Deep-indigo 1px silhouette outline, fluttering coral-red scarf above hump, sleeker IK legs, curved tufted tail | - |
| 5 | KEEP | 100.0000 | +0.0000 | [H004] Artist polish: sleeker 14px scarf, smooth sunlit hump/head dome, clearer floppy ear, warm gripping hoof | - |
| 6 | KEEP | 100.0000 | +0.0000 | [H005] Final polish: eye framed inside brow ridge, rearward floppy ear, fuller silky scarf ribbon | - |

## Kept Mutations

### Iter 1 (BASELINE, score 34.0800) — [H000] Blocky static 4-color camel seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 34.0800 with failed guardrails (non_static_animation); not promoted to best_config.

### Iter 2 (BASELINE, score 89.6200) — [H001] Transferred vintage teal cruiser bike, brass headlamp, 8-phase rotating wheels, road shadow
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 89.6200 with all guardrails passing.

### Iter 3 (KEEP, score 90.8600) — [H002] Expressive 3-tone dromedary camel anatomy, curved hump, arched neck, muzzle, tufted tail, 2-bone IK legs
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 89.6200 to 90.8600 (delta +1.2400 >= min delta 0.5000).

### Iter 4 (KEEP, score 100.0000) — [H003] Deep-indigo 1px silhouette outline, fluttering coral-red scarf above hump, sleeker IK legs, curved tufted tail
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 90.8600 to 100.0000 (delta +9.1400 >= min delta 0.5000).

### Iter 5 (KEEP, score 100.0000) — [H004] Artist polish: sleeker 14px scarf, smooth sunlit hump/head dome, clearer floppy ear, warm gripping hoof
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 100.0000 to 100.0000 (delta +0.0000 >= min delta 0.0000).

### Iter 6 (KEEP, score 100.0000) — [H005] Final polish: eye framed inside brow ridge, rearward floppy ear, fuller silky scarf ribbon
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 100.0000 to 100.0000 (delta +0.0000 >= min delta 0.0000).

## Reverted & Escalated Experiments

None.

## Active Outer-Loop Patches

### outline_and_silhouette_clarity (medium)
- Fault Units: draw_camel.lua:camel, draw_camel.lua:bike
- Diagnosis: Boundary dark-outline ratio=41.2% (upper=31.2%, lower=59.8%), mean orphans=0.00, mean components=1.00.
- Prescription: Wrap the camel silhouette in a 1px deep-indigo outline (#181A2C) and eliminate detached 1px orphan noise.
- Prompt Patch: Address outline_and_silhouette_clarity: Boundary dark-outline ratio=41.2% (upper=31.2%, lower=59.8%), mean orphans=0.00, mean components=1.00.. Action: Wrap the camel silhouette in a 1px deep-indigo outline (#181A2C) and eliminate detached 1px orphan noise..

### camel_anatomy_and_style_match (medium)
- Fault Units: draw_camel.lua:camel, draw_camel.lua:bike
- Diagnosis: Mean camel coat px=324.4 (5.3 tones), teal bike px=101.8, upper deep-indigo contrast px=9.9.
- Prescription: Sculpt a 3-tone sandy-tan/ochre/sienna dromedary camel with arched neck, shaded hump, expressive head/ear/muzzle, matching 3-tone vintage teal bike, and crisp deep-indigo outline.
- Prompt Patch: Address camel_anatomy_and_style_match: Mean camel coat px=324.4 (5.3 tones), teal bike px=101.8, upper deep-indigo contrast px=9.9.. Action: Sculpt a 3-tone sandy-tan/ochre/sienna dromedary camel with arched neck, shaded hump, expressive head/ear/muzzle, matching 3-tone vintage teal bike, and crisp deep-indigo outline..
