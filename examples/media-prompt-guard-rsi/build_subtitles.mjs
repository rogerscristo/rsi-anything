import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));

export function formatSrtTime(ms) {
  const clamped = Math.max(0, Math.round(ms));
  const hours = Math.floor(clamped / 3_600_000);
  const mins = Math.floor((clamped % 3_600_000) / 60_000);
  const secs = Math.floor((clamped % 60_000) / 1000);
  const millis = clamped % 1000;
  return `${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")},${String(millis).padStart(3, "0")}`;
}

export function extractSpokenDialogue(promptText) {
  const matches = [...promptText.matchAll(/"([^"]+)"/g)].map((m) => m[1].trim());
  const spoken = matches.join(" ").trim();
  const words = spoken
    .split(/\s+/)
    .map((w) => w.replace(/^[^a-zA-Z0-9]+|[^a-zA-Z0-9]+$/g, ""))
    .filter(Boolean);
  return { spoken, wordCount: words.length };
}

export function stripVisualNegatedClauses(text) {
  return text.replace(/\b(?:never|no|zero|without|avoid|not)\b[^.,;\n]*/gi, " ");
}

export function resolveActiveScenes(workDir, overrides = {}) {
  const timelinePath = existsSync(join(workDir, "timeline.json"))
    ? join(workDir, "timeline.json")
    : join(EXAMPLE_DIR, "timeline.json");
  const timeline = JSON.parse(readFileSync(timelinePath, "utf8"));

  const scenes = timeline.scenes.map((scene) => {
    const startOverride = overrides[`${scene.id}_start_ms`];
    const endOverride = overrides[`${scene.id}_end_ms`];
    const fileOverride = overrides[`${scene.id}_prompt_file`];
    const promptFile = fileOverride ? String(fileOverride) : scene.promptFile;
    const promptPath = existsSync(join(workDir, promptFile))
      ? join(workDir, promptFile)
      : join(EXAMPLE_DIR, promptFile);
    const promptText = readFileSync(promptPath, "utf8").trim();
    const { spoken, wordCount } = extractSpokenDialogue(promptText);
    return {
      ...scene,
      startMs: startOverride !== undefined ? Number(startOverride) : scene.startMs,
      endMs: endOverride !== undefined ? Number(endOverride) : scene.endMs,
      promptFile,
      promptPath,
      promptText,
      spoken,
      wordCount,
    };
  });

  return { timeline, scenes };
}

export function buildSubtitles({ workDir, iteration = 0, overrides = {} }) {
  const { timeline, scenes } = resolveActiveScenes(workDir, overrides);
  const sorted = [...scenes].sort((a, b) => a.startMs - b.startMs);

  const gaps = [];
  let totalOverlapMs = 0;
  let minGapMs = Infinity;
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1];
    const curr = sorted[i];
    const gapMs = curr.startMs - prev.endMs;
    const overlapMs = Math.max(0, -gapMs);
    totalOverlapMs += overlapMs;
    if (gapMs < minGapMs) minGapMs = gapMs;
    gaps.push({
      from: prev.id,
      to: curr.id,
      gapMs,
      overlapMs,
    });
  }
  if (!Number.isFinite(minGapMs)) minGapMs = 0;

  const srtBlocks = sorted.map(
    (s, idx) =>
      `${idx + 1}\n${formatSrtTime(s.startMs)} --> ${formatSrtTime(s.endMs)}\n${s.spoken}\n`,
  );
  const srtContent = `${srtBlocks.join("\n")}`;

  const outDir = join(workDir, "out");
  mkdirSync(outDir, { recursive: true });
  const episodeSrtPath = join(outDir, "episode.srt");
  writeFileSync(episodeSrtPath, srtContent, "utf8");

  if (iteration > 0) {
    writeFileSync(join(outDir, `iter_${iteration}_episode.srt`), srtContent, "utf8");
  }

  const audit = {
    episode: timeline.episode,
    iteration,
    totalOverlapMs,
    minGapMs,
    maxSpokenWords: Math.max(...sorted.map((s) => s.wordCount)),
    gaps,
    scenes: sorted.map((s) => ({
      id: s.id,
      promptFile: s.promptFile,
      startMs: s.startMs,
      endMs: s.endMs,
      wordCount: s.wordCount,
      spoken: s.spoken,
    })),
  };
  const auditPath = join(outDir, "subtitle_audit.json");
  writeFileSync(auditPath, `${JSON.stringify(audit, null, 2)}\n`, "utf8");

  return { episodeSrtPath, auditPath, audit, timeline, scenes: sorted };
}

if (process.argv[1] && basename(process.argv[1]) === basename(fileURLToPath(import.meta.url))) {
  const args = process.argv.slice(2);
  const overrides = {};
  let workDir = EXAMPLE_DIR;
  for (let i = 0; i < args.length; i++) {
    if (args[i] === "--dir" && args[i + 1]) {
      workDir = args[++i];
    } else if (args[i] === "--scene-02-prompt" && args[i + 1]) {
      overrides.scene_02_prompt_file = args[++i];
    } else if (args[i] === "--scene-02-start" && args[i + 1]) {
      overrides.scene_02_start_ms = Number(args[++i]);
    } else if (args[i] === "--scene-02-end" && args[i + 1]) {
      overrides.scene_02_end_ms = Number(args[++i]);
    }
  }
  const res = buildSubtitles({ workDir, overrides });
  process.stdout.write(`${JSON.stringify({ srt: res.episodeSrtPath, audit: res.audit }, null, 2)}\n`);
}
