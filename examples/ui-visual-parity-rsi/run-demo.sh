#!/usr/bin/env bash
set -euo pipefail

EXAMPLE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "$EXAMPLE_DIR/../.." && pwd)"

USE_TEMP=0
if [[ "${RSI_DEMO_TEMP:-0}" == "1" ]]; then
  USE_TEMP=1
fi
for arg in "$@"; do
  case "$arg" in
    --temp) USE_TEMP=1 ;;
    *) echo "Unknown option: $arg" >&2; exit 2 ;;
  esac
done

if [[ "$USE_TEMP" == "1" ]]; then
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rsi-demo-ui.XXXXXX")"
  trap 'rm -rf "$WORK_DIR"' EXIT
else
  WORK_DIR="$EXAMPLE_DIR/demo-output"
  rm -rf "$WORK_DIR"
  mkdir -p "$WORK_DIR"
fi

cp "$EXAMPLE_DIR/reference-card.css" "$WORK_DIR/"
cp "$EXAMPLE_DIR/render_card.mjs" "$WORK_DIR/"
cp "$EXAMPLE_DIR/evaluate.mjs" "$WORK_DIR/"

RSI_CMD=()
if [[ -n "${RSI_BIN:-}" ]]; then
  RSI_CMD=("$RSI_BIN")
elif [[ -f "$REPO_ROOT/dist/cli.js" ]]; then
  RSI_CMD=("node" "$REPO_ROOT/dist/cli.js")
elif command -v rsi >/dev/null 2>&1; then
  RSI_CMD=("rsi")
else
  RSI_CMD=("npx" "-y" "rsi-anything")
fi

echo "==> 1. Initialize UI visual parity RSI workspace"
"${RSI_CMD[@]}" init --dir "$WORK_DIR" --template ui --name "saas-pricing-card" --json

echo "==> 2. Capture defect for 410px box-model overflow, WCAG AA failure, and missing focus/ARIA"
"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Pricing card overflows 360px viewport, fails WCAG AA, and lacks focus ring" \
  --category accessibility_layout \
  --severity critical \
  --root-cause "content-box 380px + 28px padding + 2px border = 410px; pale colors; missing :focus-visible & aria-label" \
  --units "pricing-card" \
  --positive "fluid border-box capped at 320px;WCAG AA contrast >= 4.5:1;:focus-visible ring and aria-label" \
  --negative "no horizontal overflow;no low-contrast pastel CTA" \
  --require "WCAG AA,no horizontal overflow" \
  --forbid "fixed 380px width;light gray body text" \
  --triggers "pricing,card,mobile,css,ui" \
  --scopes "ui" \
  --gate "no_horizontal_overflow && wcag_aa_body_contrast && wcag_aa_cta_contrast && a11y_focus_and_aria" \
  --json

"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage swept \
  --units "pricing-card" \
  --note "Audited rendered card box-model, colors, and interactive states" --json
"${RSI_CMD[@]}" guard compile --dir "$WORK_DIR" --scope ui --json
"${RSI_CMD[@]}" guard check --dir "$WORK_DIR" --scope ui \
  --prompt "Build pricing card matching reference-card.css with WCAG AA contrast and no horizontal overflow at 360px." \
  --json
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage guarded \
  --note "Prompt guard compiled for responsive width, WCAG AA, and a11y" --json

echo "==> 3. Run baseline evaluation (renders real 410px failing out/iter_1_pricing-card.html)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H000 \
  --title "Initial uncalibrated content-box pricing card" \
  --baseline \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 4. Run H001 (expected REVERT: fixes width/body/a11y but breaks CTA contrast #93c5fd)"
H001_STATUS=0
H001_OUT="$("${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H001 \
  --title "Fix width & body color but leave pastel CTA #93c5fd" \
  --rationale "Demonstrate non-circular WCAG AA CTA guardrail veto" \
  --patch '{"box_sizing": "border-box", "max_width_px": 320, "padding_px": 24, "border_radius_px": 12, "fg_hex": "#0f172a", "cta_bg_hex": "#93c5fd", "include_focus_ring": true, "include_aria_label": true}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json)" || H001_STATUS=$?
echo "$H001_OUT"
if [[ "$H001_STATUS" -ne 1 ]]; then
  echo "Expected H001 to be vetoed (exit 1 / REVERT), got exit $H001_STATUS" >&2
  exit 1
fi
echo "$H001_OUT" | node -e 'const r = JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (!["REVERT", "REPAIR_KEEP"].includes(r.outcome.decision) || r.bestConfig) { console.error("Expected REVERT/REPAIR_KEEP with no promoted bestConfig, got " + r.outcome.decision); process.exit(1); }'

echo "==> 5. Run H002 (KEEP: 320px border-box, #0f172a body, #1d4ed8 CTA, focus ring + aria-label)"
H002_OUT="$("${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H002 \
  --title "Full WCAG AA + reference-card.css token parity + a11y" \
  --rationale "Zero overflow, strong contrast on body and CTA, accessible focus & aria-label" \
  --target-metric contrast_clarity \
  --patch '{"box_sizing": "border-box", "max_width_px": 320, "padding_px": 24, "border_radius_px": 12, "fg_hex": "#0f172a", "cta_bg_hex": "#1d4ed8", "include_focus_ring": true, "include_aria_label": true}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json)"
echo "$H002_OUT"
echo "$H002_OUT" | node -e 'const r = JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (!["BASELINE", "KEEP"].includes(r.outcome.decision) || !r.bestConfig) { console.error("Expected promoted BASELINE/KEEP, got " + r.outcome.decision); process.exit(1); }'

echo "==> 6. Gate & verify DEF-001, then submit blind A/B independent review (generator != reviewer)"
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage gated \
  --gate "no_horizontal_overflow && wcag_aa_body_contrast && wcag_aa_cta_contrast && a11y_focus_and_aria" \
  --non-circular true \
  --note "W3C WCAG 2.1 contrast and box-model checks parsed directly from rendered HTML" --json
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage verified \
  --evidence "out/iter_3_pricing-card.html,out/compare.html" \
  --reviewer "design-qa-b" \
  --note "Verified 320px rendered width, 17.85:1 body, 6.70:1 CTA, focus ring & aria-label" --json

"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "pricing-card" \
  --artifact "out/iter_1_pricing-card.html" \
  --generator "ui-builder-a" \
  --reviewer "design-qa-b" \
  --verdict SUPERSEDED \
  --gap "410px overflow, low contrast, missing focus ring" \
  --json

"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "pricing-card" \
  --artifact "out/iter_3_pricing-card.html" \
  --generator "ui-builder-a" \
  --reviewer "design-qa-b" \
  --verdict PASS \
  --blind-winner B \
  --evidence "out/iter_3_pricing-card.html,out/compare.html" \
  --json

echo "==> 7. Distill lessons & run doctor"
"${RSI_CMD[@]}" distill --dir "$WORK_DIR" --json
DOCTOR_OUT="$("${RSI_CMD[@]}" doctor --dir "$WORK_DIR" --json)"
echo "$DOCTOR_OUT"
echo "$DOCTOR_OUT" | node -e 'const d = JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (!d.ok || d.errors !== 0 || d.warnings !== 0) { console.error("Doctor check not spotless:", d); process.exit(1); }'

if [[ "$USE_TEMP" == "0" ]]; then
  echo ""
  echo "Generated real HTML artifacts to open in any browser:"
  echo "  Side-by-side compare:  $WORK_DIR/out/compare.html"
  echo "  Baseline (410px fail): $WORK_DIR/out/iter_1_pricing-card.html"
  echo "  REVERT (H001 CTA):     $WORK_DIR/out/iter_2_pricing-card.html"
  echo "  Final passing card:    $WORK_DIR/out/iter_3_pricing-card.html"
  echo "  Distilled lessons:     $WORK_DIR/.rsi/LESSONS.md"
fi
