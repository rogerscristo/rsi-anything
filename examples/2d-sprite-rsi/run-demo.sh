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
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rsi-demo-sprites.XXXXXX")"
  trap 'rm -rf "$WORK_DIR"' EXIT
else
  WORK_DIR="$EXAMPLE_DIR/demo-output"
  rm -rf "$WORK_DIR"
  mkdir -p "$WORK_DIR"
fi

mkdir -p "$WORK_DIR/assets"
cp "$EXAMPLE_DIR/assets/ranger_hd_clean_512.png" "$WORK_DIR/assets/"
cp "$EXAMPLE_DIR/png_codec.mjs" "$WORK_DIR/"
cp "$EXAMPLE_DIR/prepare_raw_sheet.mjs" "$WORK_DIR/"
cp "$EXAMPLE_DIR/splice_quadrant.mjs" "$WORK_DIR/"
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

echo "==> 1. Prepare 512x512 HD-2D Forest Ranger test sheets with injected artifacts"
node "$WORK_DIR/prepare_raw_sheet.mjs" --out-dir "$WORK_DIR"

echo "==> 2. Initialize sprites RSI workspace"
"${RSI_CMD[@]}" init --dir "$WORK_DIR" --template sprites --name "forest-ranger-hd2d" --json

echo "==> 3. Run baseline evaluation (H000: failing halo, dust, trapped bow cavities, drift, flipped TR)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H000 \
  --title "Baseline uncalibrated matting" \
  --baseline \
  --patch '{"sheet_file": "raw_sheet_02.png", "bg_dist_thresh": 8, "bg_sat_thresh": 14, "halo_defringe_passes": 0, "dust_max_area": 0, "clear_trapped_pockets": false, "ground_align": false, "ink_reinforce": 0.0}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 4. Run H001 (expected REVERT: aggressive bg_dist_thresh=95 eats foreground silhouette)"
H001_STATUS=0
H001_OUT="$("${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H001 \
  --title "Over-aggressive background removal" \
  --rationale "Stress-test non-circular silhouette_mass_preserved guardrail" \
  --patch '{"bg_dist_thresh": 95, "bg_sat_thresh": 120, "halo_defringe_passes": 2, "dust_max_area": 25, "clear_trapped_pockets": true, "ground_align": true, "ink_reinforce": 0.35}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json)" || H001_STATUS=$?
echo "$H001_OUT"
if [[ "$H001_STATUS" -ne 1 ]]; then
  echo "Expected H001 to be vetoed (exit 1 / REVERT), got exit $H001_STATUS" >&2
  exit 1
fi
echo "$H001_OUT" | node -e 'const r = JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (!["REVERT", "REPAIR_KEEP"].includes(r.outcome.decision) || r.bestConfig) { console.error("Expected REVERT/REPAIR_KEEP with no promoted bestConfig, got " + r.outcome.decision); process.exit(1); }'

echo "==> 5. Run H002 (KEEP/promote inner config: clean matte, defringe, dust strip, bow pockets, ground align)"
H002_OUT="$("${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H002 \
  --title "Tuned HD-2D matting, halo defringe, dust strip, pocket clear, and grounding lock" \
  --rationale "Eliminate grey halo, floating dust, trapped bow/arm cavities, and 10px grounding drift" \
  --target-metric edge_crispness \
  --patch '{"bg_dist_thresh": 26, "bg_sat_thresh": 22, "halo_defringe_passes": 2, "dust_max_area": 25, "clear_trapped_pockets": true, "ground_align": true, "ink_reinforce": 0.35}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json)"
echo "$H002_OUT"
echo "$H002_OUT" | node -e 'const r = JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (!["BASELINE", "KEEP"].includes(r.outcome.decision) || r.outcome.outerLoopPatches.length === 0) { console.error("Expected promoted BASELINE/KEEP with OUTER_LOOP_GENERATION patch for sheet_02:TR, got " + r.outcome.decision); process.exit(1); }'

echo "==> 6. Capture DEF-001 for sheet_02:TR, sweep, compile & check prompt guard"
"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Flipped facing direction and missing quiver on sheet_02:TR" \
  --category silhouette \
  --severity critical \
  --root-cause "Generator horizontally flipped archer facing left and dropped quiver in TR quadrant only" \
  --units "sheet_02:TR" \
  --positive "archer facing right matching TL/BL/BR;quiver with fletched arrows on back" \
  --negative "no flipped left-facing silhouette;no missing quiver;no grey matting halo" \
  --require "facing right,quiver" \
  --forbid "flipped facing;missing quiver" \
  --triggers "forest ranger,sheet_02,TR,quadrant" \
  --scopes "sprites" \
  --gate "halo_ok && detached_islands_zero && trapped_bg_pockets_zero && silhouette_mass_preserved && tr_facing_parity >= 85" \
  --json

"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage swept \
  --units "sheet_02:TR" \
  --note "Swept TL, TR, BL, BR — only sheet_02:TR is horizontally flipped with missing quiver" --json
"${RSI_CMD[@]}" guard compile --dir "$WORK_DIR" --scope sprites --json
"${RSI_CMD[@]}" guard check --dir "$WORK_DIR" --scope sprites \
  --prompt "Forest Ranger sheet_02 TR quadrant facing right with quiver and arrows on back matching TL, no grey matting halo." \
  --json
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage guarded \
  --note "Guard compiled and verified for single-quadrant replacement" --json

echo "==> 7. Surgically splice ONLY sheet_02:TR (verifying TL/BL/BR SHA-256 unchanged)"
node "$WORK_DIR/splice_quadrant.mjs" \
  --base "$WORK_DIR/raw_sheet_02.png" \
  --quadrant TR \
  --patch "$WORK_DIR/fixed_tr_quadrant.png" \
  --out "$WORK_DIR/spliced_sheet_02.png"

echo "==> 8. Run H003 against spliced_sheet_02.png (expected KEEP, ~98-100 score, 0 bottlenecks)"
H003_OUT="$("${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H003 \
  --title "Evaluate surgically spliced sheet_02 (TR replaced only)" \
  --rationale "Resolve OUTER_LOOP_GENERATION defect on sheet_02:TR with zero collateral drift" \
  --target-metric tr_facing_parity \
  --patch '{"sheet_file": "spliced_sheet_02.png"}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json)"
echo "$H003_OUT"
echo "$H003_OUT" | node -e 'const r = JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (r.outcome.decision !== "KEEP" || r.outcome.outerLoopPatches.length !== 0) { console.error("Expected KEEP with 0 outer-loop patches on spliced sheet"); process.exit(1); }'

echo "==> 9. Gate & verify DEF-001 and submit independent review (generator != reviewer)"
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage gated \
  --gate "halo_ok && detached_islands_zero && trapped_bg_pockets_zero && silhouette_mass_preserved && tr_facing_parity" \
  --non-circular true \
  --note "Non-circular RGBA pixel checks verified on iter_4_atlas.png" --json
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage verified \
  --evidence "out/iter_4_atlas.png,out/iter_4_magenta_proof.png,spliced_sheet_02.png" \
  --reviewer "pixel-qa-reviewer-b" \
  --note "TR spliced cleanly with TL/BL/BR SHA-256 identical" --json

"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "sheet_02:TR" \
  --artifact "out/iter_4_atlas.png" \
  --generator "sprite-pipeline-a" \
  --reviewer "pixel-qa-reviewer-b" \
  --verdict PASS \
  --blind-winner B \
  --evidence "spliced_sheet_02.png,out/iter_4_magenta_proof.png" \
  --json

echo "==> 10. Distill lessons & run doctor"
"${RSI_CMD[@]}" distill --dir "$WORK_DIR" --json
DOCTOR_OUT="$("${RSI_CMD[@]}" doctor --dir "$WORK_DIR" --json)"
echo "$DOCTOR_OUT"
echo "$DOCTOR_OUT" | node -e 'const d = JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (!d.ok || d.errors !== 0 || d.warnings !== 0) { console.error("Doctor check not spotless:", d); process.exit(1); }'

if [[ "$USE_TEMP" == "0" ]]; then
  echo ""
  echo "Generated real artifacts to inspect:"
  echo "  Raw sheet 01 (clean):  $WORK_DIR/raw_sheet_01.png"
  echo "  Raw sheet 02 (defect): $WORK_DIR/raw_sheet_02.png"
  echo "  Fixed TR quadrant:     $WORK_DIR/fixed_tr_quadrant.png"
  echo "  Spliced sheet 02:      $WORK_DIR/spliced_sheet_02.png"
  echo "  Baseline magenta:      $WORK_DIR/out/iter_1_magenta_proof.png"
  echo "  REVERT (H001) proof:   $WORK_DIR/out/iter_2_magenta_proof.png"
  echo "  Matte fixed (H002):    $WORK_DIR/out/iter_3_magenta_proof.png"
  echo "  Final atlas (H003):    $WORK_DIR/out/iter_4_atlas.png"
  echo "  Final magenta proof:   $WORK_DIR/out/iter_4_magenta_proof.png"
  echo "  Distilled lessons:     $WORK_DIR/.rsi/LESSONS.md"
fi
