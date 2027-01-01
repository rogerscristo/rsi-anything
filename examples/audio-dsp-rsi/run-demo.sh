#!/usr/bin/env bash
set -euo pipefail

EXAMPLE_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
USE_TEMP=0
if [[ "${RSI_DEMO_TEMP:-0}" == "1" ]]; then
  USE_TEMP=1
fi
for arg in "$@"; do
  if [[ "$arg" == "--temp" ]]; then
    USE_TEMP=1
  fi
done

if [[ "$USE_TEMP" == "1" ]]; then
  WORK_DIR="$(mktemp -d "${TMPDIR:-/tmp}/rsi-demo-audio.XXXXXX")"
  trap 'rm -rf "$WORK_DIR"' EXIT
else
  WORK_DIR="$EXAMPLE_DIR/demo-output"
  rm -rf "$WORK_DIR"
  mkdir -p "$WORK_DIR"
fi

cp "$EXAMPLE_DIR/generate_raw_clips.mjs" "$WORK_DIR/"
cp "$EXAMPLE_DIR/evaluate.mjs" "$WORK_DIR/"

REPO_ROOT="$(cd "$EXAMPLE_DIR/../.." && pwd)"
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

echo "==> 1. Generate 4 real 16-bit PCM 16kHz WAV clips with loudness, click, and DC flaws"
node "$WORK_DIR/generate_raw_clips.mjs" "$WORK_DIR/raw_clips"

echo "==> 2. Initialize audio DSP RSI workspace"
"${RSI_CMD[@]}" init --dir "$WORK_DIR" --template media --name "podcast-audio-dsp" --json

echo "==> 3. Run baseline evaluation (unprocessed WAV clips)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H000 \
  --title "Baseline unprocessed PCM clips" \
  --baseline \
  --patch '{"targetRmsDbfs": null, "removeDcOffset": false, "fadeMs": 0, "softLimiterCeiling": 1.0}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 4. Test REVERT candidate (aggressive -4.0 dBFS boost without limiter causes clipping)"
if "${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H001 \
  --title "Aggressive -4 dBFS RMS boost with no soft limiter" \
  --rationale "Verify zero_clipped_samples vetoes real PCM sample clipping" \
  --target-metric loudness_spread_db \
  --patch '{"targetRmsDbfs": -4.0, "removeDcOffset": true, "fadeMs": 25, "softLimiterCeiling": 1.0}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json; then
  echo "Expected H001 hard boost candidate to be vetoed by zero_clipped_samples." >&2
  exit 1
fi

echo "==> 5. Capture DEF-001 (clipping on aggressive gain) and DEF-002 (edge click pops)"
"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Hard PCM sample clipping under aggressive RMS gain without limiter" \
  --category audio_clipping \
  --severity critical \
  --root-cause "Boosting RMS to -4.0 dBFS with softLimiterCeiling=1.0 overflowed signed 16-bit PCM range" \
  --units "clip_01.wav,clip_02.wav,clip_03.wav,clip_04.wav" \
  --positive "target -16.0 dBFS RMS with soft limiter ceiling 0.891 (-1.0 dBFS)" \
  --negative "no hard clipping above 0.891;no unguarded +12 dB boosts" \
  --require "softLimiterCeiling" \
  --forbid "softLimiterCeiling: 1.0;disable limiter" \
  --triggers "audio,gain,rms,limiter" \
  --scopes "audio,dsp" \
  --gate "zero_clipped_samples == 0 in evaluate.mjs" \
  --json

"${RSI_CMD[@]}" defect add --dir "$WORK_DIR" \
  --title "Abrupt start/end discontinuities produce audible click pops" \
  --category boundary_clicks \
  --severity high \
  --root-cause "Clip synthesis started and ended at non-zero phase with fadeMs=0" \
  --units "clip_01.wav,clip_02.wav,clip_03.wav,clip_04.wav" \
  --positive "apply 25ms raised-cosine fade-in and fade-out at clip boundaries" \
  --negative "no abrupt zero-fade cuts" \
  --require "fadeMs" \
  --forbid "fadeMs: 0;no fade" \
  --triggers "audio,click,fade,boundary" \
  --scopes "audio,dsp" \
  --gate "zero_boundary_clicks <= 0.02 in evaluate.mjs" \
  --json

"${RSI_CMD[@]}" guard compile --dir "$WORK_DIR" --scope audio --json

echo "==> 6. Advance DEF-001 and DEF-002 through swept -> guarded"
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage swept \
  --units "clip_01.wav,clip_02.wav,clip_03.wav,clip_04.wav" \
  --note "H001 clipped PCM samples across all 4 clips when limiter was disabled" --json
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage guarded \
  --note "Compiled soft-limiter guard for audio scope" --json

"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage swept \
  --units "clip_01.wav,clip_02.wav,clip_03.wav,clip_04.wav" \
  --note "All 4 raw clips exceeded 0.02 edge amplitude in first/last 2ms" --json
"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage guarded \
  --note "Compiled raised-cosine fade guard" --json

echo "==> 7. Run winning DSP configuration (-16 dBFS RMS, DC removal, 25ms fade, -1 dBFS soft limiter)"
"${RSI_CMD[@]}" run --dir "$WORK_DIR" \
  --hypothesis H002 \
  --title "Normalize to -16 dBFS RMS with DC removal, 25ms fade, and -1 dBFS soft limiter" \
  --rationale "Pass all 4 real PCM guardrails with 0 clipping and < 0.2 dB spread" \
  --target-metric loudness_spread_db \
  --patch '{"targetRmsDbfs": -16.0, "removeDcOffset": true, "fadeMs": 25, "softLimiterCeiling": 0.891}' \
  --exec "node $WORK_DIR/evaluate.mjs" \
  --json

echo "==> 8. Advance DEF-001 and DEF-002 through gated -> verified"
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage gated \
  --gate "zero_clipped_samples" \
  --non-circular true \
  --note "H002 produced 0 clipped samples across all 4 written WAV files" --json
"${RSI_CMD[@]}" defect advance DEF-001 --dir "$WORK_DIR" --stage verified \
  --evidence "out/dsp_report.json" \
  --reviewer "audio-qa-engineer-b" \
  --note "Verified 0 samples >= 32767 and -1.0 dBFS limiter ceiling" --json

"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage gated \
  --gate "zero_boundary_clicks" \
  --non-circular true \
  --note "H002 verified max edge amplitude <= 0.02 across all 4 clips" --json
"${RSI_CMD[@]}" defect advance DEF-002 --dir "$WORK_DIR" --stage verified \
  --evidence "out/dsp_report.json" \
  --reviewer "audio-qa-engineer-b" \
  --note "Smooth 25ms raised-cosine fades eliminate edge clicks" --json

echo "==> 9. Submit independent review hashing out/dsp_report.json"
"${RSI_CMD[@]}" review submit --dir "$WORK_DIR" \
  --unit "podcast_clips_dsp_v1" \
  --artifact "out/dsp_report.json" \
  --generator "dsp-tuner-a" \
  --reviewer "audio-qa-engineer-b" \
  --verdict PASS \
  --blind-winner B \
  --evidence "out/dsp_report.json,out/iter_3/clip_01.wav" \
  --json

echo "==> 10. Distill lessons & run doctor"
"${RSI_CMD[@]}" distill --dir "$WORK_DIR" --json
"${RSI_CMD[@]}" doctor --dir "$WORK_DIR" --json

if [[ "$USE_TEMP" == "0" ]]; then
  echo ""
  echo "==> Generated artifacts ready to inspect & play:"
  echo "    Raw WAV Clips       : $WORK_DIR/raw_clips/"
  echo "    Processed WAV Clips : $WORK_DIR/out/iter_3/"
  echo "    DSP Report JSON     : $WORK_DIR/out/dsp_report.json"
  echo "    RSI Ledger          : $WORK_DIR/.rsi/ledger.jsonl"
  echo "    Lessons             : $WORK_DIR/.rsi/LESSONS.md"
  echo "    RSI Log             : $WORK_DIR/.rsi/RSI_LOG.md"
fi
