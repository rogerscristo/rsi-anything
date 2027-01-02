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
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rsi-demo-media.XXXXXX")"
  trap 'rm -rf "$WORK_DIR"' EXIT
else
  WORK_DIR="$EXAMPLE_DIR/demo-output"
  rm -rf "$WORK_DIR"
  mkdir -p "$WORK_DIR"
fi

cp "$EXAMPLE_DIR/timeline.json" "$WORK_DIR/"
cp "$EXAMPLE_DIR/build_subtitles.mjs" "$WORK_DIR/"
cp "$EXAMPLE_DIR/evaluate.mjs" "$WORK_DIR/"
cp -r "$EXAMPLE_DIR/prompts" "$WORK_DIR/prompts"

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

echo "==> 1. Initialize media storyboard workspace"
"${RSI_CMD[@]}" init --dir "$WORK_DIR" --template media --name "astro-bot-storyboard" --json

echo "==> 2. Capture DEF-001 (limb lock), DEF-002 (music ban), DEF-003 (prop scale lock)"
"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Extra arm spawned during prop interaction" \
  --category anatomy \
  --severity critical \
  --root-cause "Action prompt omitted explicit limb count lock" \
  --units "scene_02" \
  --positive "exactly two articulated arms and two hands" \
  --negative "no extra limbs;no floating hands" \
  --require "two articulated arms" \
  --forbid "extra arm;three hands;extra limbs" \
  --triggers "astro bot,character,arms,hands" \
  --scopes "media,storyboard" \
  --gate "anatomy_and_audio_guards_pass in evaluate.mjs" \
  --json

"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Background music bleeds into dry narration" \
  --category audio \
  --severity high \
  --root-cause "Default music bed added unless explicitly negated" \
  --units "scene_02" \
  --positive "dry studio voiceover only" \
  --negative "no background music;no ambient soundtrack" \
  --require "no background music" \
  --forbid "upbeat synth;cinematic score;lo-fi beat" \
  --triggers "voiceover,narration,audio,scene,music" \
  --scopes "media,storyboard" \
  --gate "anatomy_and_audio_guards_pass in evaluate.mjs" \
  --json

"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Oversized handheld beaker breaks continuity" \
  --category scale \
  --severity medium \
  --root-cause "No torso-relative proportion anchor specified" \
  --units "scene_02" \
  --positive "compact beaker at 0.3x torso height" \
  --negative "no giant props;no oversized beaker" \
  --require "0.3x torso height" \
  --forbid "huge glowing beaker;oversized prop" \
  --triggers "beaker,prop,scale,hold" \
  --scopes "media,storyboard" \
  --gate "anatomy_and_audio_guards_pass in evaluate.mjs" \
  --json

for ID in DEF-001 DEF-002 DEF-003; do
  "${RSI_CMD[@]}" defect advance "$ID" --dir "$WORK_DIR" --stage swept \
    --units "scene_02" \
    --note "Swept scene_01..scene_04 — only scene_02_v1.txt fails guardrails" --json
done

echo "==> 3. Compile negation-aware prompt guards"
"${RSI_CMD[@]}" guard compile --dir "$WORK_DIR" --scope media --json

echo "==> 4. Check BAD prompt scene_02_v1.txt (expected exit 1)"
BAD_STATUS=0
"${RSI_CMD[@]}" guard check --dir "$WORK_DIR" --scope media --file "$WORK_DIR/prompts/scene_02_v1.txt" --json || BAD_STATUS=$?
if [[ "$BAD_STATUS" -ne 1 ]]; then
  echo "Expected scene_02_v1.txt guard check to fail with exit 1, got $BAD_STATUS" >&2
  exit 1
fi

echo "==> 5. Check FIXED prompt scene_02_v2.txt (expected exit 0)"
"${RSI_CMD[@]}" guard check --dir "$WORK_DIR" --scope media --file "$WORK_DIR/prompts/scene_02_v2.txt" --json

for ID in DEF-001 DEF-002 DEF-003; do
  "${RSI_CMD[@]}" defect advance "$ID" --dir "$WORK_DIR" --stage guarded \
    --note "Verified guard check fails scene_02_v1.txt and passes scene_02_v2.txt" --json
done

echo "==> 6. Run baseline evaluation (scene_02_v1.txt + 400ms real SRT overlap)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H000 \
  --title "Baseline episode with scene_02_v1 and 400ms overlap" \
  --baseline \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 7. Run H001 (expected REVERT: swaps to scene_02_v2 but leaves 400ms SRT overlap)"
H001_STATUS=0
H001_OUT="$("${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H001 \
  --title "Swap scene_02_v2 prompt without fixing SRT overlap" \
  --rationale "Prove zero_speech_overlap guardrail vetoes partial fix" \
  --patch '{"scene_02_prompt_file": "prompts/scene_02_v2.txt"}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json)" || H001_STATUS=$?
echo "$H001_OUT"
if [[ "$H001_STATUS" -ne 1 ]]; then
  echo "Expected H001 to be vetoed (exit 1 / REVERT), got exit $H001_STATUS" >&2
  exit 1
fi
echo "$H001_OUT" | node -e 'const r = JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (!["REVERT", "REPAIR_KEEP"].includes(r.outcome.decision) || r.bestConfig) { console.error("Expected REVERT/REPAIR_KEEP with no promoted bestConfig, got " + r.outcome.decision); process.exit(1); }'

echo "==> 8. Run H002 (KEEP: surgical scene_02_v2 retake + clean 400ms SRT gap)"
H002_OUT="$("${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H002 \
  --title "Surgical scene_02_v2 retake with clean timeline gap" \
  --rationale "Fix guards, trim spoken line to 9 words, shift scene_02 to 4200..8400ms; leave scene_01/03/04 byte-identical" \
  --target-metric guard_compliance \
  --patch '{"scene_02_prompt_file": "prompts/scene_02_v2.txt", "scene_02_start_ms": 4200, "scene_02_end_ms": 8400}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --cost-usd 0.05 \
  --json)"
echo "$H002_OUT"
echo "$H002_OUT" | node -e 'const r = JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (!["BASELINE", "KEEP"].includes(r.outcome.decision) || !r.bestConfig || r.outcome.outerLoopPatches.length !== 0) { console.error("Expected promoted BASELINE/KEEP with 0 outer-loop patches, got " + r.outcome.decision); process.exit(1); }'

echo "==> 9. Gate & verify DEF-001..003 and submit independent reviews"
for ID in DEF-001 DEF-002 DEF-003; do
  "${RSI_CMD[@]}" defect advance "$ID" --dir "$WORK_DIR" --stage gated \
    --gate "zero_speech_overlap && max_spoken_words_ok && anatomy_and_audio_guards_pass && zero_collateral_changes" \
    --non-circular true \
    --note "All 4 deterministic file & SRT checks passed" --json
  "${RSI_CMD[@]}" defect advance "$ID" --dir "$WORK_DIR" --stage verified \
    --evidence "out/episode.srt,out/subtitle_audit.json,prompts/scene_02_v2.txt" \
    --reviewer "storyboard-qa-b" \
    --note "Verified scene_02_v2 passes and scene_01/03/04 hashes unchanged" --json
done

"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "scene_02_v1" \
  --artifact "prompts/scene_02_v1.txt" \
  --generator "media-gen-a" \
  --reviewer "storyboard-qa-b" \
  --verdict SUPERSEDED \
  --gap "Failed limb lock, music ban, scale lock, word count, and SRT overlap" \
  --json

"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "scene_02_v2" \
  --artifact "prompts/scene_02_v2.txt" \
  --generator "media-gen-a" \
  --reviewer "storyboard-qa-b" \
  --verdict PASS \
  --blind-winner B \
  --evidence "out/episode.srt,out/subtitle_audit.json" \
  --json

echo "==> 10. Distill lessons & run doctor"
"${RSI_CMD[@]}" distill --dir "$WORK_DIR" --json
DOCTOR_OUT="$("${RSI_CMD[@]}" doctor --dir "$WORK_DIR" --json)"
echo "$DOCTOR_OUT"
echo "$DOCTOR_OUT" | node -e 'const d = JSON.parse(require("node:fs").readFileSync(0,"utf8")); if (!d.ok || d.errors !== 0 || d.warnings !== 0) { console.error("Doctor check not spotless:", d); process.exit(1); }'

if [[ "$USE_TEMP" == "0" ]]; then
  echo ""
  echo "Generated real artifacts to inspect:"
  echo "  Final SRT subtitles:   $WORK_DIR/out/episode.srt"
  echo "  Baseline SRT (iter 1): $WORK_DIR/out/iter_1_episode.srt"
  echo "  Subtitle audit JSON:   $WORK_DIR/out/subtitle_audit.json"
  echo "  Locked scene hashes:   $WORK_DIR/baseline_hashes.json"
  echo "  Distilled lessons:     $WORK_DIR/.rsi/LESSONS.md"
fi
