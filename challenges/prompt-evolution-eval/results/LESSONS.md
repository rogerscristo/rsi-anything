# LESSONS — prompt-evolution-eval

- Template: `general`
- Iterations: 10
- Best Score: 66.6700 (iter 10)
- Min Improvement Delta: 0.1
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 11.1100 | baseline | [H000] Naive last-number/first-sentence seed | - |
| 2 | KEEP | 22.2200 | +11.1100 | [H001] Math unit-rate, container product, and percent discount v1 | - |
| 3 | KEEP | 27.7800 | +5.5600 | [H002] Stateful multi-step arithmetic clause ledger with rates, pct, splits, and relative multipliers | - |
| 4 | OUTER_ESCALATE | 27.7800 | +0.0000 | [H003] Preserve conditional premises before final question clause and broaden math rate patterns | - |
| 5 | KEEP | 50.0000 | +22.2200 | [H004] Joint 2-hop bridge-entity passage pair scoring with basic span extraction | - |
| 6 | KEEP | 61.1100 | +11.1100 | [H005] Rich syntactic and typed answer span extraction for 2-hop QA plus refined prompt.md | - |
| 7 | KEEP | 66.6700 | +5.5600 | [H006] Blind-spot audit robustness: cross-sentence rates, safe containers, word-boundary bridges, case-sensitive typed NP | - |
| 8 | KEEP | 66.6700 | +0.0000 | [H007] Deep audit round 2 + pre-compiled regexes: fractions, mph/slash rates, single-clause splits, expanded QA frames | - |
| 9 | OUTER_ESCALATE | 61.1100 | -5.5600 | [H008] Geometry, round-trip, remainder, combined rates, simple 'is in Y' location, creative-work prefix strip, single-word passive names | - |
| 10 | KEEP | 66.6700 | +0.0000 | [H009] Ablation from H007: geometry, round-trip, remainder, creative-work prefix strip (dropped false combined-rate) | - |

## Kept Mutations

### Iter 1 (BASELINE, score 11.1100) — [H000] Naive last-number/first-sentence seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 11.1100 with all guardrails passing.

### Iter 2 (KEEP, score 22.2200) — [H001] Math unit-rate, container product, and percent discount v1
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 11.1100 to 22.2200 (delta +11.1100 >= min delta 0.1000).

### Iter 3 (KEEP, score 27.7800) — [H002] Stateful multi-step arithmetic clause ledger with rates, pct, splits, and relative multipliers
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 22.2200 to 27.7800 (delta +5.5600 >= min delta 0.1000).

### Iter 5 (KEEP, score 50.0000) — [H004] Joint 2-hop bridge-entity passage pair scoring with basic span extraction
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 27.7800 to 50.0000 (delta +22.2200 >= min delta 0.1000).

### Iter 6 (KEEP, score 61.1100) — [H005] Rich syntactic and typed answer span extraction for 2-hop QA plus refined prompt.md
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 50.0000 to 61.1100 (delta +11.1100 >= min delta 0.1000).

### Iter 7 (KEEP, score 66.6700) — [H006] Blind-spot audit robustness: cross-sentence rates, safe containers, word-boundary bridges, case-sensitive typed NP
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 61.1100 to 66.6700 (delta +5.5600 >= min delta 0.1000).

### Iter 8 (KEEP, score 66.6700) — [H007] Deep audit round 2 + pre-compiled regexes: fractions, mph/slash rates, single-clause splits, expanded QA frames
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "runtime_ms" (min): 21.7400 -> 16.8000 (delta -4.9400) with composite score 66.6700 (best 66.6700).

### Iter 10 (KEEP, score 66.6700) — [H009] Ablation from H007: geometry, round-trip, remainder, creative-work prefix strip (dropped false combined-rate)
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "runtime_ms" (min): 16.8000 -> 16.5400 (delta -0.2600) with composite score 66.6700 (best 66.6700).

## Reverted & Escalated Experiments

- **Iter 4 (OUTER_ESCALATE)** score 27.7800 [[H003] Preserve conditional premises before final question clause and broaden math rate patterns]: Composite score 27.7800 did not beat 27.8800; top bottleneck "val_exact_match" requires OUTER_LOOP_GENERATION.
- **Iter 9 (OUTER_ESCALATE)** score 61.1100 [[H008] Geometry, round-trip, remainder, combined rates, simple 'is in Y' location, creative-work prefix strip, single-word passive names]: Composite score 61.1100 did not beat 66.7700; top bottleneck "val_exact_match" requires OUTER_LOOP_GENERATION.

## Active Outer-Loop Patches

### val_exact_match (medium)
- Fault Units: workflow.mjs, prompt.md
- Diagnosis: Held-out val exact match=66.67% (train missed 0/12).
- Prescription: Inspect out/train_traces.json, then improve multi-step arithmetic decomposition and 2-hop bridge-entity extraction in workflow.mjs (and refine prompt.md for live LLM mode).
- Prompt Patch: Address val_exact_match: Held-out val exact match=66.67% (train missed 0/12).. Action: Inspect out/train_traces.json, then improve multi-step arithmetic decomposition and 2-hop bridge-entity extraction in workflow.mjs (and refine prompt.md for live LLM mode)..
