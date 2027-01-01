---
name: rsi-anything
description: Run dual-loop Recursive Self-Improvement (RSI) on any artifact, prompt, pipeline, sprite sheet, media storyboard, agent eval, or UI using the rsi-anything CLI or MCP server. Use when iterating toward measurable quality bars, capturing recurring defects into permanent negation-aware prompt guards, hill-climbing numeric parameters with keep/revert ledgers, executing surgical outer-loop unit repairs, or enforcing independent generator != reviewer sign-off.
license: MIT
compatibility: Requires Node.js >= 20 and rsi-anything CLI (npx -y rsi-anything) or MCP server (rsi mcp). State is stored locally in .rsi/.
metadata:
  version: "0.1.0"
  spec: agentskills-v1
---

# `rsi-anything` — Dual-Loop Recursive Self-Improvement

Prompting alone repeats the same mistakes. Use this skill to drive measurable,
non-circular improvement across any domain by pairing an **inner parameter
hill-climber** with an **outer defect-memory ratchet**, hard guardrails,
surgical unit repair, and independent adversarial review.

## Scope Gate (Check First)

Activate this workflow when the task involves:
- Iteratively improving an artifact, pipeline, prompt policy, asset pack, or UI against a measurable rubric.
- Preventing a recurring defect from ever re-entering future generations.
- Running controlled hypothesis -> measure -> keep/revert experiments.
- Reviewing or approving regenerated/patched artifacts independently before shipping.

**Do NOT use this skill** for one-shot factual questions, trivial typo fixes, or
single-pass edits with no recurring quality bar or defect history.

## Route-First Dispatch Table

Check `.rsi/` state first (`rsi status --json` or `rsi_status`), then route to
the single matching workflow:

| Situation | Action | Command / MCP Tool | Reference |
| --- | --- | --- | --- |
| No `.rsi/` directory yet | Initialize workspace state | `rsi init --template <t> --name <n>` / `rsi_init` | `references/dual-loop-protocol.md` |
| Starting a run or resuming work | Inspect ledger, defects, guards, reviews | `rsi status --json` / `rsi_status` | `references/dual-loop-protocol.md` |
| Tuning numeric/config params (`INNER_LOOP_TUNABLE`) | One-hypothesis keep/revert iteration | `rsi run --hypothesis <id> ...` / `rsi_run_iteration` | `references/dual-loop-protocol.md` |
| New failure or regression found | Record root cause + guard clauses | `rsi defect add ...` / `rsi_defect_capture` | `references/defect-ratchet-and-guards.md` |
| Advancing a defect through closure | Move `swept -> guarded -> gated -> verified` | `rsi defect advance <DEF-ID> --stage <s>` / `rsi_defect_advance` | `references/defect-ratchet-and-guards.md` |
| Before any generation / prompt dispatch | Compile & lint prompt against guards | `rsi guard compile` + `rsi guard check` / `rsi_guard_compile`, `rsi_guard_check` | `references/defect-ratchet-and-guards.md` |
| Artifact ready for sign-off | Independent review (`generator != reviewer`) | `rsi review submit ...` / `rsi_review_submit` | `references/blind-bar-and-independent-review.md` |
| Periodically / end of cycle | Distill verified history into `LESSONS.md` | `rsi distill` / `rsi_distill` | `references/dual-loop-protocol.md` |
| Environment or state sanity check | Validate `.rsi/` integrity & config | `rsi doctor --json` (CLI) | `references/dual-loop-protocol.md` |

## The Dual Loop & Inner-vs-Outer Triage

Every evaluator returns an `EvaluationReport`:
- `compositeScore`: weighted scalar used to accept or reject inner-loop patches.
- `axes`: per-dimension measurements.
- `guardrails`: binary hard gates (`passed: true/false`). **Any failed guardrail blocks promotion**, even if `compositeScore` rises.
- `bottlenecks`: ranked gaps labeled either:
  - **`INNER_LOOP_TUNABLE`** -> numeric parameters, post-processing thresholds, filter weights, or policy knobs. Tune via `rsi run --patch` one hypothesis at a time.
  - **`OUTER_LOOP_GENERATION`** -> structural flaws (wrong anatomy, broken layout, missing tool call, bad framing). Do **not** hide behind inner-loop knob tweaks. Patch the generator/prompt, capture a defect if recurring, and repair **only the failing `faultUnits`**.

## The 5-Step Closed-Loop Defect Ratchet

Whenever a defect is discovered (by a human, evaluator, or reviewer), never fix
only the visible symptom. Advance it through all 5 stages:

1. **Capture** (`open`): Log exact root cause, affected `units`, severity, and concrete positive/negative guard rules via `rsi defect add`.
2. **Retroactive Sweep** (`swept`): Scan every existing unit/asset/trace in the workspace for the same root-cause pattern—not just the unit where it was first spotted.
3. **Seal Guardrail** (`guarded`): Compile the defect into the active prompt guard (`rsi guard compile`) and block future dispatches with `rsi guard check` (negation-aware: bans like `"no background music"` pass only when properly negated, while missing required locks or forbidden phrases fail).
4. **Upgrade Gate** (`gated`): Add a deterministic check or evaluator assertion so the failure fails automatically if it ever recurs.
5. **Targeted Fix & Independent Review** (`verified`): Repair **only the failing units** (never regenerate passing siblings), verify the upgraded gate passes, and record an independent `PASS` review (`generator != reviewer`).

## Non-Negotiable Rules

1. **`generator != reviewer`:** The agent or model identity that produced an artifact **cannot** submit the approving `PASS` review for that same unit.
2. **Anti-Reward-Hacking (Non-Circular Grading):** Never grade a prompt or output by checking whether it contains the magic wording you just edited into it. Grade observable downstream effects: pixel geometry/alpha, rendered layout/contrast, executed tool side-effects, or independent blind A/B preference.
3. **One Hypothesis Per Run:** Change one logical knob or policy rule per `rsi run` call so the `ledger.jsonl` attributes every delta accurately. Always establish a `--baseline` first.
4. **Never Hide Regression Behind Weighted Averages:** Hard guardrails veto composite score gains. Revert immediately when a guardrail fails.
5. **Surgical Unit Repair:** When `sheet_02:TR` or `clip_04` fails, patch `sheet_02:TR` or `clip_04_v2`—preserve already-passing units intact.
6. **File-Backed Memory:** Keep all state inside `.rsi/` (`config.json`, `best_config.json`, `defects.json`, `ledger.jsonl`, `reviews.json`, `next_gen_patches.json`, `RSI_LOG.md`, `LESSONS.md`) so fresh context windows can resume cleanly with zero hallucinated history.

## CLI Fallback Rule

If MCP tools (`rsi_init`, `rsi_status`, `rsi_guard_compile`, `rsi_guard_check`,
`rsi_defect_capture`, `rsi_defect_advance`, `rsi_run_iteration`,
`rsi_review_submit`, `rsi_distill`) are unavailable in your harness, invoke the
identical CLI commands with `--json` via `npx -y rsi-anything <command> --json`.

## Progressive-Disclosure References

Load only the reference file needed for the current step:
- [`references/dual-loop-protocol.md`](references/dual-loop-protocol.md) — Workspace initialization, `EvaluationReport` JSON contract, `RSI_CANDIDATE_CONFIG` & `RSI_WORKSPACE` env vars, keep/revert discipline, and distillation.
- [`references/defect-ratchet-and-guards.md`](references/defect-ratchet-and-guards.md) — Full 5-stage defect lifecycle, negation-aware guard compilation/checking, `--require`/`--forbid`/`--triggers`/`--scopes`, and common pitfalls.
- [`references/blind-bar-and-independent-review.md`](references/blind-bar-and-independent-review.md) — Named reference bars, blind A/B protocol, `generator != reviewer` enforcement, `PASS`/`FAIL`/`SUPERSEDED` verdicts, and surgical retake versioning.
