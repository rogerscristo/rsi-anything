import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildSubtitles, stripVisualNegatedClauses } from "./build_subtitles.mjs";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_DIR = process.env.RSI_WORKSPACE
  ? basename(process.env.RSI_WORKSPACE) === ".rsi"
    ? dirname(process.env.RSI_WORKSPACE)
    : process.env.RSI_WORKSPACE
  : EXAMPLE_DIR;

function loadJson(path, fallback) {
  if (!path || !existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

function sha256File(filePath) {
  return createHash("sha256").update(readFileSync(filePath)).digest("hex");
}

const rawEnvelope = loadJson(process.env.RSI_CANDIDATE_CONFIG, {});
const rawCfg = rawEnvelope.params ?? rawEnvelope;
const iteration = Number(rawEnvelope.iteration ?? process.env.RSI_ITERATION ?? 0);

const overrides = {};
if (rawCfg.scene_02_prompt_file !== undefined) {
  overrides.scene_02_prompt_file = String(rawCfg.scene_02_prompt_file);
}
if (rawCfg.scene_02_start_ms !== undefined) {
  overrides.scene_02_start_ms = Number(rawCfg.scene_02_start_ms);
}
if (rawCfg.scene_02_end_ms !== undefined) {
  overrides.scene_02_end_ms = Number(rawCfg.scene_02_end_ms);
}

// 1. Build real .srt subtitle file & measure actual millisecond gaps/overlaps
const { episodeSrtPath, audit, timeline, scenes } = buildSubtitles({
  workDir: WORK_DIR,
  iteration,
  overrides,
});

const maxWordsLimit = Number(timeline.maxSpokenWordsPerScene ?? 12);

// 2. Capture or verify SHA-256 hashes of locked passing scenes (scene_01, scene_03, scene_04)
const baselineHashesPath = join(WORK_DIR, "baseline_hashes.json");
const lockedScenes = scenes.filter((s) => s.locked);
const currentLockedHashes = {};
for (const s of lockedScenes) {
  currentLockedHashes[s.id] = sha256File(s.promptPath);
}

let collateralDrifted = [];
if (!existsSync(baselineHashesPath)) {
  writeFileSync(
    baselineHashesPath,
    `${JSON.stringify(currentLockedHashes, null, 2)}\n`,
    "utf8",
  );
} else {
  const baselineHashes = loadJson(baselineHashesPath, {});
  for (const [id, expected] of Object.entries(baselineHashes)) {
    if (currentLockedHashes[id] !== expected) {
      collateralDrifted.push(id);
    }
  }
}

// 3. Real negation-aware visual & audio prompt guard audit across ALL 4 scene files
const sceneGuardFailures = [];
for (const scene of scenes) {
  // Separate visual description from quoted narration for visual/audio checks
  const fullLower = scene.promptText.toLowerCase();
  const affirmedLower = stripVisualNegatedClauses(scene.promptText).toLowerCase();

  const hasLimbLock = /two articulated arms/.test(fullLower);
  const hasAffirmedExtraLimb = /\b(?:extra arm|extra limbs|three hands)\b/.test(affirmedLower);
  const hasNegatedMusicBan = /no background music|without background music|zero background music/.test(fullLower);
  const hasAffirmedMusic = /\b(?:upbeat synth|cinematic score|lo-fi beat)\b/.test(affirmedLower);
  const hasScaleLock = /0\.3x torso height/.test(fullLower);
  const hasOversizedProp = /\b(?:huge glowing beaker|oversized prop)\b/.test(affirmedLower);

  const reasons = [];
  if (!hasLimbLock || hasAffirmedExtraLimb) reasons.push("anatomy_limb_lock");
  if (!hasNegatedMusicBan || hasAffirmedMusic) reasons.push("no_background_music");
  if (!hasScaleLock || hasOversizedProp) reasons.push("object_scale_lock");

  if (reasons.length > 0) {
    sceneGuardFailures.push({ sceneId: scene.id, promptFile: scene.promptFile, reasons });
  }
}

const overWordScenes = scenes.filter((s) => s.wordCount > maxWordsLimit);

const zeroSpeechOverlap = audit.totalOverlapMs === 0;
const maxSpokenWordsOk = overWordScenes.length === 0;
const anatomyAndAudioGuardsPass = sceneGuardFailures.length === 0;
const zeroCollateralChanges = collateralDrifted.length === 0;

// 4. Score axes derived purely from real parsed files and SRT timestamps
const timingPrecision = Number(
  Math.max(0, 100 - audit.totalOverlapMs * 0.1).toFixed(2),
);
const wordOverage = overWordScenes.reduce(
  (sum, s) => sum + Math.max(0, s.wordCount - maxWordsLimit),
  0,
);
const dialogueConciseness = Number(
  Math.max(0, 100 - wordOverage * 15).toFixed(2),
);
const guardCompliance = Number(
  Math.max(0, ((scenes.length - sceneGuardFailures.length) / scenes.length) * 100).toFixed(2),
);
const collateralSafety = zeroCollateralChanges ? 100 : 0;

const axes = {
  timing_precision: timingPrecision,
  dialogue_conciseness: dialogueConciseness,
  guard_compliance: guardCompliance,
  collateral_safety: collateralSafety,
};

const compositeScore = Number(
  (
    axes.timing_precision * 0.25 +
    axes.dialogue_conciseness * 0.2 +
    axes.guard_compliance * 0.4 +
    axes.collateral_safety * 0.15
  ).toFixed(2),
);

const guardrails = [
  {
    name: "zero_speech_overlap",
    passed: zeroSpeechOverlap,
    nonCircular: true,
    measured: audit.totalOverlapMs,
    threshold: "== 0 ms",
  },
  {
    name: "max_spoken_words_ok",
    passed: maxSpokenWordsOk,
    nonCircular: true,
    measured: audit.maxSpokenWords,
    threshold: `<= ${maxWordsLimit} words`,
  },
  {
    name: "anatomy_and_audio_guards_pass",
    passed: anatomyAndAudioGuardsPass,
    nonCircular: true,
    measured: sceneGuardFailures.length,
    threshold: "== 0 failing scenes",
  },
  {
    name: "zero_collateral_changes",
    passed: zeroCollateralChanges,
    nonCircular: true,
    measured: collateralDrifted.length,
    threshold: "== 0 modified locked scenes",
  },
];

const bottlenecks = [];
if (!zeroSpeechOverlap) {
  bottlenecks.push({
    metric: "timing_precision",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    headroom: 40.0,
    diagnosis: `SRT timeline contains ${audit.totalOverlapMs}ms speech overlap across consecutive scenes.`,
    prescription: "Shift scene_02_start_ms to 4200 and scene_02_end_ms to 8400 for clean 400ms gaps.",
    faultUnits: audit.gaps.filter((g) => g.overlapMs > 0).map((g) => g.to),
  });
}
if (!maxSpokenWordsOk) {
  bottlenecks.push({
    metric: "dialogue_conciseness",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "medium",
    headroom: 20.0,
    diagnosis: `Quoted dialogue exceeds ${maxWordsLimit} words in ${overWordScenes.map((s) => `${s.id} (${s.wordCount}w)`).join(", ")}.`,
    prescription: "Trim spoken line in failing scene prompt to <= 12 words.",
    faultUnits: overWordScenes.map((s) => s.id),
  });
}
if (!anatomyAndAudioGuardsPass) {
  bottlenecks.push({
    metric: "guard_compliance",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "high",
    headroom: 35.0,
    diagnosis: `Guard failures in ${sceneGuardFailures.map((f) => `${f.sceneId}: [${f.reasons.join(", ")}]`).join("; ")}.`,
    prescription: "Replace failing scene prompt only with guarded v2 while keeping locked scenes untouched.",
    faultUnits: sceneGuardFailures.map((f) => f.sceneId),
    promptPatch: "Apply two articulated arms lock, 0.3x torso height beaker lock, and dry studio voiceover only (no background music).",
  });
}
if (!zeroCollateralChanges) {
  bottlenecks.push({
    metric: "collateral_safety",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    headroom: 100.0,
    diagnosis: `Locked passing scene(s) mutated unexpectedly: ${collateralDrifted.join(", ")}.`,
    prescription: "Restore locked scenes from baseline SHA-256 snapshot.",
    faultUnits: collateralDrifted,
  });
}

const report = {
  compositeScore,
  axes,
  guardrails,
  bottlenecks,
  graderVersion: "2.0.0",
  summary: `srt=${episodeSrtPath} overlapMs=${audit.totalOverlapMs} maxWords=${audit.maxSpokenWords} guardFails=${sceneGuardFailures.length} collateralDrift=${collateralDrifted.length}`,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
