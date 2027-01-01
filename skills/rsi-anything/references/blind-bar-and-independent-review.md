# Blind Bar & Independent Review Protocol

Load this reference before approving any artifact, recording a review verdict,
or escalating a failing unit for surgical regeneration.

## 1. The `generator != reviewer` Rule

Self-review is rubber-stamping. Every approving `PASS` review recorded in
`.rsi/reviews.json` **must** carry distinct identities:

- `--generator`: the agent, model, or pipeline that created or patched the artifact (e.g., `builder-agent-a` or `image-gen-v2`).
- `--reviewer`: an independent agent, model, evaluator, or human who did **not** generate the artifact (e.g., `reviewer-agent-b` or `qa-engineer`).

If `generator === reviewer`, reject the sign-off and route the artifact to an
independent reviewer.

## 2. Named Reference Bar

Never review against vague words like "looks clean", "feels modern", or
"higher quality". Anchor every review to a **named reference bar** with
measurable attributes:

- **Sprites:** locked reference frame (`sheet_01:TL`) — silhouette head X center, halo pixel ratio, ink contour width, detached islands = 0.
- **Media:** approved storyboard anchor (`clip_01_approved`) — character limb count, prop-to-character scale ratio, speech-only audio floor.
- **Agent Evals:** golden trace set (`support_routing_v1`) — executed tool call match, parameter fidelity, no hallucinated refunds.
- **UI:** locked component bar (`reference-card-v1`) — zero horizontal overflow at target viewports, WCAG AA contrast ratio, token-consistent spacing.

## 3. Blind A/B Pairwise Comparison

When evaluating a regenerated or patched candidate against the current best (or
reference bar), remove source labels so the reviewer cannot favor the "newer"
or "own" output:

1. Present the baseline/reference and candidate as **A** and **B** (randomized order; keep mapping hidden until after judgment).
2. Ask the reviewer to judge strictly on the named rubric axes and hard guardrails.
3. Record the result with `--blind-winner <A|B|TIE>` and concrete `--evidence <p1,p2>` paths.

```bash
rsi review submit \
  --unit "pricing-card" \
  --artifact "artifacts/pricing-card-v2.html" \
  --generator "ui-builder-a" \
  --reviewer "design-reviewer-b" \
  --verdict PASS \
  --blind-winner B \
  --evidence "reports/overflow-check.json,reports/contrast-audit.json" \
  --json
```

## 4. Verdicts & Surgical Retake Versioning

| Verdict | When to Use | Follow-Up |
| --- | --- | --- |
| `PASS` | All hard guardrails pass AND artifact meets or beats the named reference bar with independent sign-off. | Lock unit; advance linked defect to `verified` once gate passes. |
| `FAIL` | Guardrail fails or named-bar gap remains. Always include `--gap "<specific observable mismatch>"`. | Keep passing siblings untouched; patch **only** this unit. |
| `SUPERSEDED` | An older draft/take replaced by a newer surgical retake (`_v2`, `_v3`). | Keep history immutable for auditability; never overwrite prior verdicts. |

### Naming Surgical Retakes
Never delete or overwrite a failed attempt silently:
- Media clips: `clip_03.mp4` (`SUPERSEDED`) -> `clip_03_v2.mp4` (`PASS`)
- Sprite quadrants: `sheet_02:TR` patched in place via splice mask while `TL`, `BL`, `BR` remain byte-locked.
- UI components: `pricing-card-v1` (`FAIL` / `SUPERSEDED`) -> `pricing-card-v2` (`PASS`)

## 5. Inspecting Review History

```bash
rsi review list --json
rsi doctor --json
```

`review list` and `doctor` are CLI commands alongside the 9 MCP tools. Use review
history to verify that every unit shipped in a batch has an active independent
`PASS` and zero unaddressed `FAIL` gaps.
