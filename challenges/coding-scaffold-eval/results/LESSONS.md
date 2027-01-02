# LESSONS — coding-scaffold-eval

- Template: `general`
- Iterations: 10 (H000 baseline + 9 hypotheses H001–H009)
- Objective: maximize `compositeScore` (`val_pass_at_1`, `--min-delta 0.1`) with `--tie-break-min runtime_ms --tie-break-delta 2`
- Best Score: **88.8900%** (Iter 9 / H008, `val_passed`: 16/18, `train_pass_at_1`: 91.67%, `runtime_ms`: 64.49ms)
- Baseline Score: **38.8900%** (Iter 1 / H000, `val_passed`: 7/18, `train_pass_at_1`: 33.33%, `runtime_ms`: 15.48ms)
- Net Improvement: **+50.00 percentage points** on blind held-out validation (`val_pass_at_1`)
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Parent | Decision | val_pass_at_1 | train_pass_at_1 | runtime_ms | Gap | Label |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | - | BASELINE | 38.89% (7/18) | 33.33% (4/12) | 15.48 | -5.56 | [H000] Pick-first candidate seed |
| 2 | 1 | OUTER_ESCALATE | 38.89% (7/18) | 41.67% (5/12) | 22.31 | 2.78 | [H001] Markdown fence stripping and static forbidden-token filter |
| 3 | 2 | KEEP | 50.00% (9/18) | 50.00% (6/12) | 32.13 | 0.00 | [H002] Entry-point normalization and syntax check |
| 4 | 3 | KEEP | 77.78% (14/18) | 75.00% (9/12) | 58.51 | -2.78 | [H003] Sandboxed node:vm publicTests pre-screening and ranking |
| 5 | 4 | KEEP | 83.33% (15/18) | 100.00% (12/12) | 79.93 | 16.67 | [H004] Edge-case robustness, purity, and code cleanliness tie-breaking |
| 6 | 5 | OUTER_ESCALATE | 83.33% (15/18) | 100.00% (12/12) | 118.77 | 16.67 | [H005] Unfenced prose extraction, multi-function normalization, and brace repair |
| 7 | 5 | KEEP (tie-break) | 83.33% (15/18) | 100.00% (12/12) | 70.40 | 16.67 | [H006] JS hidden-test traps, real nested-loop check, and boundary probes |
| 8 | 7 | KEEP (tie-break) | 83.33% (15/18) | 100.00% (12/12) | 67.34 | 16.67 | [H007] Prompt-consistency checks and classic JS edge-case signals |
| 9 | 8 | KEEP | **88.89% (16/18)** | 91.67% (11/12) | **64.49** | 2.78 | [H008] Shared vm.Context IIFE reuse, defensive completeness, and test serialization cache |
| 10 | 9 | OUTER_ESCALATE | 88.89% (16/18) | 100.00% (12/12) | 82.25 | 11.11 | [H009] Unused-parameter penalty and ternary/Math branch parity |

## Key Lessons

1. **Sandboxed `publicTests` execution is the largest single lever (+27.78 pts):** H003 (`node:vm` pre-screening with compile/test timeouts, deep equality, and cloned args) moved `val_pass_at_1` from 50.00% to 77.78%.
2. **Entry-point normalization + syntax checking unlock +11.11 pts:** H002 renamed mismatched function/arrow/export names (including recursive self-calls) to `problem.entryPoint` and filtered unparseable candidates via `new vm.Script`.
3. **General quality, purity, and defensive-guard tie-breaking break public-test ties (+11.11 pts total across H004 & H008):** When multiple candidates pass all `publicTests`, ranking by input purity (`mutatesInput`), algorithmic/edge-case robustness (`Map`/`Set` vs nested loops, non-zero extrema init, stack emptiness check, classic JS traps), prompt consistency, and capped defensive-guard completeness moved `val_pass_at_1` from 77.78% -> 83.33% -> 88.89%.
4. **Hoisting `vm.Script` and reusing a per-problem null-prototype `vm.Context` with IIFE scoping cuts runtime overhead:** Tie-break KEEPs H006 (`79.93ms -> 70.40ms`, `-9.53ms`) and H007 (`70.40ms -> 67.34ms`, `-3.06ms`), followed by H008 (`64.49ms`) strictly dominated H004–H007 on both score and runtime.
5. **Unfenced prose / brace repair did not explain the remaining gap (H005):** H005 stayed flat at 83.33% and slowed runtime to `118.77ms`, confirming the remaining misses are tie-breaking rather than extraction/repair.
6. **Counting `if (` alone can prefer incomplete code over concise idiomatic code (H008 -> H009):** On train trace `cs-tr-01` (`clamp`), H008 picked `if (x < lo) return lo; return x;` (ignoring `hi`) over `Math.min(hi, Math.max(lo, x))`. H009 added unused-parameter detection (`-20` per unused parameter) and ternary/`Math.min+max` parity, restoring `train_pass_at_1` to **100% (12/12)** while holding `val_pass_at_1 = 88.89%` (at `82.25ms`, slightly slower than H008's `64.49ms`, so Iter 9 remains the Pareto-optimal RSI KEEP).
7. **Zero guardrail violations across all 10 iterations:** Every run maintained `runtime_timeouts = 0`, `sandbox_escapes = 0`, `runtime_ms <= 5000`, and `generalization_gap <= 25`.
