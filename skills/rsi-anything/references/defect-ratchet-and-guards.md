# Defect Ratchet & Negation-Aware Guards

Load this reference when capturing recurring failures, sweeping existing units,
compiling prompt guards, or checking prompts before generation.

## 1. The 5-Step Closed-Loop Ratchet

Every recurring defect progresses through a strict one-way ratchet inside
`.rsi/defects.json`:

```text
open (Capture) -> swept (Retroactive Sweep) -> guarded (Seal Guardrail) -> gated (Upgrade Gate) -> verified (Targeted Fix & Independent Review)
```

| Stage | Exit Requirement | Command |
| --- | --- | --- |
| `open` (Capture) | Root cause, severity (`critical\|high\|medium\|low`), category, and affected `units` recorded—never just "looks bad". | `rsi defect add --title ... --category ... --severity ... --root-cause ...` |
| `swept` | All **existing** sibling units/clips/traces/components inspected for the same root cause (not just the unit where it was first spotted). | `rsi defect advance DEF-001 --stage swept --units "u1,u2" --note "..."` |
| `guarded` | Defect compiled into `.rsi/next_gen_patches.json` and tested via `rsi guard check` so violating prompts are blocked before spending generation budget. | `rsi guard compile` then `rsi defect advance DEF-001 --stage guarded --note "..."` |
| `gated` | A deterministic check or evaluator assertion fails automatically if this defect returns. | `rsi defect advance DEF-001 --stage gated --gate "..." --note "..."` |
| `verified` | Only failing units repaired; upgraded gate passes; independent reviewer (`generator != reviewer`) records `PASS`. | `rsi defect advance DEF-001 --stage verified --reviewer "..." --note "..."` |

**Never skip directly to patching the single reported unit.** Patching without
sweeping, guarding, and gating guarantees the same bug reappears in the next
generation or sibling batch.

## 2. Capturing Actionable Guard Rules

When calling `rsi defect add`, include machine-checkable clauses:

```bash
rsi defect add \
  --title "Background music bleeds into narration track" \
  --category audio \
  --severity high \
  --root-cause "Generator defaults to ambient bed unless explicitly banned" \
  --units "clip_03" \
  --positive "dry studio voiceover only;silence between spoken lines" \
  --negative "no background music;no ambient soundtrack;no drum bed" \
  --require "voiceover,no background music" \
  --forbid "upbeat synth;cinematic score;lo-fi beat" \
  --triggers "video,narration,voiceover,audio" \
  --scopes "media,storyboard" \
  --gate "Automated speech-band SNR check flags non-speech bed > -38 dBFS"
```

### Flag Reference

| Flag | Delimiter | Meaning |
| --- | --- | --- |
| `--units` | `,` | Affected unit IDs (`clip_03`, `sheet_02:TR`, `pricing-card`). |
| `--positive` | `;` | Concrete affirmative instructions to inject into compiled prompts. |
| `--negative` | `;` | Explicit exclusions/bans to inject into compiled prompts. |
| `--require` | `,` | Required lock tokens/phrases that must be present in guarded prompts. |
| `--forbid` | `;` | Forbidden phrases/patterns that trigger a hard guard failure. |
| `--triggers` | `,` | Context keywords that activate this defect's rule. |
| `--scopes` | `,` | Scopes (`media`, `sprites`, `evals`, `ui`, etc.) matched by `--scope`. |
| `--gate` | text | Description of the deterministic verification gate. |

## 3. Compiling & Checking Guards

1. **Compile active defect guards** into `.rsi/next_gen_patches.json`:
   ```bash
   rsi guard compile --scope media --json
   ```
2. **Check a candidate prompt before calling a generator:**
   ```bash
   rsi guard check --prompt "Astro Bot explains gravity, dry studio voiceover, no background music." --scope media --json
   ```
   Or check from a file:
   ```bash
   rsi guard check --file storyboard_clip_03_v2.prompt.txt --scope media --json
   ```

## 4. How Negation-Aware Checking Works (and Why It Matters)

Naive regex linters break on negative constraints: if you forbid `"background music"`,
a naive substring check rejects the *correct* prompt `"no background music"`.

`rsi-anything` treats guard checks as negation-aware:
- **Good prompt:** `"no background music, dry narration only"` -> negation context protects the banned term -> **PASS** (provided required locks are present).
- **Bad prompt:** `"warm upbeat synth background music under voiceover"` -> affirmative presence of forbidden/unnegated term -> **FAIL**.
- **Incomplete prompt:** `"Astro Bot explains gravity"` -> missing `--require` lock clauses -> **FAIL**.

### Writing Reliable Rules
- Put the **short canonical concept** in `--forbid` (avoid chaining long sentences).
- Pair every negative ban with a concrete affirmative lock in `--positive` and `--require` (models comply far better with `"dry studio voiceover only"` than with a bare negative).
- Scope every rule tightly (`--scopes`) so unrelated domains do not accumulate irrelevant prompt tax.
