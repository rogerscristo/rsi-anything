# Example: Media Prompt Guard RSI (`astro-bot-storyboard`)

A zero-dependency, pure Node.js (`>= 20`) multi-scene storyboard demo that reads real scene prompt files on disk, compiles **negation-aware prompt guards**, generates a **real `.srt` subtitle file**, audits millisecond speech overlaps and spoken word counts, and verifies **zero collateral drift** across untouched passing scenes via SHA-256.

## Files

- `timeline.json` — 4-scene episode timeline with millisecond start/end timestamps (scene 2 initially overlaps scene 1 by `400ms`).
- `prompts/scene_01.txt`, `prompts/scene_03.txt`, `prompts/scene_04.txt` — locked passing scenes.
- `prompts/scene_02_v1.txt` — failing scene prompt (15 spoken words, `upbeat synth`, `huge glowing beaker`, missing limb lock).
- `prompts/scene_02_v2.txt` — guarded surgical retake prompt (9 spoken words, two-arm lock, `0.3x torso height` beaker anchor, dry voiceover ban).
- `build_subtitles.mjs` — writes real standards-compliant `out/episode.srt` and `out/subtitle_audit.json` with pairwise millisecond gap/overlap metrics.
- `evaluate.mjs` — reads all 4 scene prompts, runs negation-aware visual/audio checks, enforces `zero_speech_overlap`, `max_spoken_words_ok`, `anatomy_and_audio_guards_pass`, and `zero_collateral_changes` (SHA-256 of locked scenes).
- `run-demo.sh` — end-to-end walkthrough verifying `guard check` fails `scene_02_v1.txt` (exit `1`) and passes `scene_02_v2.txt` (exit `0`), demonstrating a `REVERT` veto on a partial fix, promoting the surgical `scene_02_v2` retake, advancing `DEF-001..003` to `verified`, recording independent reviews, and passing `doctor` (`ok: true, errors: 0, warnings: 0`).

## Run It

```bash
# Default interactive mode — writes inspectable SRT & audit JSON into ./demo-output/out/
bash run-demo.sh

# Clean temp/CI mode — leaves working tree untouched
RSI_DEMO_TEMP=1 bash run-demo.sh
# or: bash run-demo.sh --temp
```

## Observed Metrics (Real Parsed Prompts & SRT)

| Iter | Hypothesis | Decision | Score | Overlap | Max Words | Guard Fails | Collateral Drift |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | H000 (Baseline `scene_02_v1`) | `BASELINE` (not promoted) | `71.00` | `400ms` (FAIL) | `15` (FAIL) | `1` (`scene_02`) | `0` (PASS) |
| 2 | H001 (`scene_02_v2` prompt only) | `REVERT` (veto) | `90.00` | `400ms` (FAIL) | `10` (PASS) | `0` (PASS) | `0` (PASS) |
| 3 | H002 (`scene_02_v2` + `4200..8400ms`) | `BASELINE` (promoted) | `100.00` | `0ms` (PASS) | `10` (PASS) | `0` (PASS) | `0` (PASS) |

## Generated Artifacts

- `demo-output/out/episode.srt` — final valid `.srt` subtitle file with clean `400ms` gaps.
- `demo-output/out/iter_1_episode.srt` — baseline `.srt` showing the real `400ms` overlap between scenes 1 and 2.
- `demo-output/out/subtitle_audit.json` — pairwise gap/overlap and word-count audit JSON.
- `demo-output/baseline_hashes.json` — locked SHA-256 hashes for `scene_01`, `scene_03`, and `scene_04`.
- `demo-output/.rsi/LESSONS.md` — distilled lessons and review ledger.
