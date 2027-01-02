---
name: rsi-anything
description: Run dual-loop Recursive Self-Improvement (RSI) on any artifact, prompt, pipeline, sprite sheet, media storyboard, agent eval, or UI using the rsi-anything CLI or MCP server. Use when iterating toward measurable quality bars, capturing recurring defects into permanent negation-aware prompt guards, hill-climbing numeric parameters with keep/revert ledgers, executing surgical outer-loop unit repairs, or enforcing independent generator != reviewer sign-off.
license: MIT
compatibility: Requires Node.js >= 20 and rsi-anything CLI (npx -y rsi-anything) or MCP server (rsi mcp). State is stored locally in .rsi/.
metadata:
  version: "3.0.0"
  spec: agentskills-v1
---

# `rsi-anything` — Dual-Loop Recursive Self-Improvement

Pair an **inner parameter hill-climber** with an **outer defect-memory ratchet**,
hard guardrails, surgical unit repair, and independent adversarial review.

## Fast Path (v3.0)

```bash
rsi init --template <t> --track policy.mjs --auto-defect
rsi run --baseline --exec "node eval.mjs"
rsi run --exec "node eval.mjs" --label "H001"
rsi defect verify DEF-001 --gate <g> --evidence "green"
rsi guard check --file prompt.txt --advisory   # pass | needs_semantic_review | block
rsi guard check --file prompt.txt --critic-url http://127.0.0.1:11434/api/chat --critic-model qwen2.5:3b
rsi frontier --select-diverse                  # list Pareto elites to branch from
rsi run --from-iter <N> --exec "node eval.mjs" # restore snapshot & branch
rsi evolve init --islands 3 --strategies "algo;speed;simplify"
rsi run --island island-1 --exec "node eval.mjs"
rsi evolve select --json                       # pick diverse elites + synthesis brief
rsi evolve checkout island-2                   # restore island-2 best snapshot
```

Use `--track` for auto-snapshot/revert + Phase-I `REPAIR_KEEP` margin progress,
`--auto-defect` to capture guardrail vetoes (reopened on regression),
`--critic-url` / `--critic-cmd` for Stage-2 semantic cascade verification
(modes: `triggered`, `ambiguous`, `always`), `rsi evolve` for AlphaEvolve-style
multi-island quality-diversity evolution, and `stagnation=<N>` hints to escape
local basins.

## Scope Gate (Check First)

Use this workflow when iteratively improving an artifact, pipeline, prompt, or
UI against a measurable rubric, preventing recurring defects, running
hypothesis -> measure -> keep/revert experiments, or independently signing off
artifacts. **Skip it** for one-shot factual questions or trivial typo fixes.

## Route-First Dispatch Table

Check `.rsi/` state first (`rsi status --json` or `rsi_status`), then route:

| Situation | Action | Command / MCP Tool | Reference |
| --- | --- | --- | --- |
| No `.rsi/` directory yet | Initialize workspace | `rsi init --template <t> --name <n>` / `rsi_init` | `references/dual-loop-protocol.md` |
| Starting or resuming | Inspect ledger, stagnation, reviews | `rsi status --json` / `rsi_status` | `references/dual-loop-protocol.md` |
| Tuning (`INNER_LOOP_TUNABLE`) | One-hypothesis keep/revert | `rsi run --hypothesis <id> ...` / `rsi_run_iteration` | `references/dual-loop-protocol.md` |
| New failure or regression | Capture root cause + guards | `rsi defect add ...` / `rsi_defect_capture` | `references/defect-ratchet-and-guards.md` |
| Closing a defect | Advance or atomic verify | `rsi defect verify <ID>` / `rsi_defect_advance` | `references/defect-ratchet-and-guards.md` |
| Before generation dispatch | Compile & lint prompt | `rsi guard compile` + `rsi guard check [--advisory]` | `references/defect-ratchet-and-guards.md` |
| Ready for sign-off | Independent review (`gen != rev`) | `rsi review submit ...` / `rsi_review_submit` | `references/blind-bar-and-independent-review.md` |
| Escaping local basin | Branch from Pareto elite | `rsi frontier --select-diverse` + `rsi run --from-iter <N>` | `references/dual-loop-protocol.md` |
| End of cycle | Distill `LESSONS.md` | `rsi distill` / `rsi_distill` | `references/dual-loop-protocol.md` |
| Sanity check | Validate `.rsi/` state | `rsi doctor --json` (CLI) | `references/dual-loop-protocol.md` |

## The Dual Loop & Inner-vs-Outer Triage

Every evaluator returns an `EvaluationReport`:
- `compositeScore`: weighted scalar for inner-loop accept/reject.
- `axes`: per-dimension measurements.
- `guardrails`: hard gates (`passed: true/false`, optional `violationMagnitude`). **Any failed guardrail blocks promotion**, even if `compositeScore` rises. In Phase-I repair, `REPAIR_KEEP` advances on fewer failed guardrails, then smaller `violationMagnitude`, then higher score.
- `bottlenecks`: ranked gaps labeled either:
  - **`INNER_LOOP_TUNABLE`** -> numeric knobs/thresholds. Tune via `rsi run --patch` one hypothesis at a time.
  - **`OUTER_LOOP_GENERATION`** -> structural flaws. Patch the generator/prompt, capture a defect, and repair **only failing `faultUnits`**.

## The 5-Step Closed-Loop Defect Ratchet

1. **Capture** (`open`): Log root cause, `units`, severity, and guards via `rsi defect add`.
2. **Retroactive Sweep** (`swept`): Scan every existing unit for the same pattern.
3. **Seal Guardrail** (`guarded`): Compile (`rsi guard compile`) and lint (`rsi guard check`). Tri-state verdict: `pass` | `needs_semantic_review` (escalate ambiguous contrast/quoting to semantic critic) | `block`.
4. **Upgrade Gate** (`gated`): Add a deterministic, non-circular evaluator check.
5. **Targeted Fix & Review** (`verified`): Repair failing units only, verify the gate, and record an independent `PASS` review (`generator != reviewer`).

## Non-Negotiable Rules

1. **`generator != reviewer`:** The producer cannot submit the approving `PASS` review for that unit.
2. **Anti-Reward-Hacking:** Grade observable downstream effects, never magic wording you just edited in.
3. **One Hypothesis Per Run:** Change one knob per `rsi run` call; always establish a `--baseline` first.
4. **Hard Guardrail Veto:** Never hide regression behind weighted averages. Revert immediately on veto.
5. **Surgical Unit Repair:** Patch only failing units; preserve already-passing siblings intact.
6. **File-Backed Memory:** Keep all state inside `.rsi/` (`config.json`, `best_config.json`, `best_repair.json`, `defects.json`, `ledger.jsonl`, `reviews.json`, `next_gen_patches.json`, `RSI_LOG.md`, `LESSONS.md`).

## CLI Fallback Rule

If MCP tools (`rsi_init`, `rsi_status`, `rsi_guard_compile`, `rsi_guard_check`,
`rsi_defect_capture`, `rsi_defect_advance`, `rsi_run_iteration`,
`rsi_review_submit`, `rsi_distill`) are unavailable, invoke the CLI with
`--json` via `npx -y rsi-anything <command> --json`.

## Progressive-Disclosure References

- [`references/dual-loop-protocol.md`](references/dual-loop-protocol.md) — Init, `EvaluationReport` contract, env vars, keep/revert, distillation.
- [`references/defect-ratchet-and-guards.md`](references/defect-ratchet-and-guards.md) — 5-stage defect lifecycle, tri-state negation-aware guardrails, flags.
- [`references/blind-bar-and-independent-review.md`](references/blind-bar-and-independent-review.md) — Reference bars, blind A/B, `generator != reviewer`, retakes.
