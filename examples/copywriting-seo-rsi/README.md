# Copywriting, SEO & Compliance Optimizer RSI

Pure Node.js (`>= 20`, zero external dependencies) example showing how `rsi-anything` audits and improves real Markdown store-listing copy for the fictional app **FocusPulse Timer** while enforcing character limits, readability, SEO anti-stuffing, and compliance claim guardrails.

## What's Inside

- `drafts/draft_v1_hype.md` — Initial draft violating store title (> 30 chars) and short description (> 80 chars) limits, containing banned unverified claims (`"#1 productivity app"`, `"100% free forever"`), and dense jargon (Flesch-Kincaid grade > 13).
- `drafts/draft_v1_stuffed.md` — Intermediate draft that fixes limits and claims but stuffs target keywords past `4.5%` density (vetoed by `no_keyword_stuffing`).
- `drafts/draft_v2_clean.md` — Winning draft fitting all store limits, Flesch-Kincaid grade `<= 8.5`, zero banned claims, natural SEO keyword coverage (`focus timer`, `pomodoro`, `offline`), transparent pricing, and a clear CTA.
- `evaluate.mjs` — Parses Markdown sections, computes exact character lengths, real Flesch-Kincaid Grade Level (sentence count, word count, syllable estimator), target keyword coverage and density, and banned claim hits. Writes `out/copy_audit.json` and enforces:
  - `store_char_limits_ok`: `titleChars <= 30 && shortDescChars <= 80`
  - `zero_banned_claims`: `bannedHits.length === 0`
  - `no_keyword_stuffing`: `keywordDensity <= 4.5%`
- `run-demo.sh` — Runs the full loop: defect capture -> guard compile -> `guard check` (FAIL on v1 hype, PASS on v2 clean) -> baseline -> vetoed `REVERT` (`draft_v1_stuffed.md`) -> winning `KEEP` (`draft_v2_clean.md`) -> defect verification -> `SUPERSEDED` + independent `PASS` review -> `distill` -> `doctor` (`ok: true, errors: 0, warnings: 0`).

## Run

```bash
# Default mode (writes artifacts to ./demo-output for inspection)
./run-demo.sh

# CI / clean temp mode (removes temp directory on exit)
RSI_DEMO_TEMP=1 ./run-demo.sh
# or:
./run-demo.sh --temp
```
