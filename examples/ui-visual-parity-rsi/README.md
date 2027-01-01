# Example: UI Visual Parity RSI (`saas-pricing-card`)

A zero-dependency, pure Node.js (`>= 20`) UI parity loop that renders **real standalone HTML/CSS pricing cards**, audits the generated files on disk using **W3C WCAG 2.1 contrast** and **horizontal box-model math**, and produces a side-by-side browser comparison (`out/compare.html`).

## Files

- `reference-card.css` — named design-token reference bar (`360px` viewport, `320px` max card width, `24px` padding, `12px` radius, `#0f172a` body, `#1d4ed8` CTA).
- `render_card.mjs` — renders standalone `out/iter_<N>_pricing-card.html` files and updates `out/compare.html` with 360px mobile viewport frames.
- `evaluate.mjs` — renders the candidate HTML, reads and parses both the HTML/CSS file and `reference-card.css` from disk, computes real WCAG 2.1 relative luminance contrast ratios, horizontal box width (`content-box` vs `border-box`), and `:focus-visible` + `aria-label` accessibility checks.
- `run-demo.sh` — end-to-end demo covering `DEF-001` lifecycle, baseline failure, guardrail `REVERT` veto, passing candidate promotion, independent blind A/B review (`generator != reviewer`), `distill`, and `doctor` (`ok: true, errors: 0, warnings: 0`).

## Run It

```bash
# Default interactive mode — writes inspectable HTML into ./demo-output/out/
bash run-demo.sh

# Clean temp/CI mode — leaves working tree untouched
RSI_DEMO_TEMP=1 bash run-demo.sh
# or: bash run-demo.sh --temp
```

## Observed Metrics (Real Parsed HTML/CSS)

| Iter | Hypothesis | Decision | Score | Box Width | Overflow (360px) | Body Contrast | CTA Contrast | Focus + ARIA |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | H000 (Baseline `content-box`) | `BASELINE` (not promoted) | `39.85` | `410px` | `50px` (FAIL) | `2.56:1` (FAIL) | `1.80:1` (FAIL) | `false` (FAIL) |
| 2 | H001 (Fixes width/body/a11y, `#93c5fd` CTA) | `REVERT` (veto) | `85.54` | `320px` | `0px` (PASS) | `17.85:1` (PASS) | `1.80:1` (FAIL) | `true` (PASS) |
| 3 | H002 (Full token parity + `#1d4ed8` CTA) | `BASELINE` (promoted) | `100.00` | `320px` | `0px` (PASS) | `17.85:1` (PASS) | `6.70:1` (PASS) | `true` (PASS) |

## Generated Artifacts

- `demo-output/out/compare.html` — side-by-side 360px mobile viewport comparison (Baseline vs Latest).
- `demo-output/out/iter_1_pricing-card.html` — overflowing, low-contrast baseline card.
- `demo-output/out/iter_2_pricing-card.html` — reverted candidate caught by `wcag_aa_cta_contrast`.
- `demo-output/out/iter_3_pricing-card.html` — final passing card.
- `demo-output/.rsi/LESSONS.md` — distilled lessons and review ledger.
