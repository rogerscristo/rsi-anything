import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? resolve(process.env.RSI_WORKSPACE, "..")
  : EXAMPLE_DIR;

const DEFAULTS = {
  draft_file: "drafts/draft_v1_hype.md",
  max_title_chars: 30,
  max_short_desc_chars: 80,
  max_fk_grade: 8.5,
  max_keyword_density_pct: 4.5,
};

const TARGET_KEYWORDS = ["focus timer", "pomodoro", "offline"];

const BANNED_CLAIMS = [
  { id: "unverified_rank", pattern: /#1\b/gi, label: "#1" },
  { id: "guaranteed_claim", pattern: /\bguaranteed\b/gi, label: "guaranteed" },
  { id: "false_free_claim", pattern: /100%\s+free/gi, label: "100% free" },
  { id: "world_superlative", pattern: /\bbest in the world\b/gi, label: "best in the world" },
];

function loadJson(path, fallback) {
  if (!path || !existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

function parseDraftMarkdown(markdown) {
  const titleMatch = markdown.match(/^#\s+(.+)$/m);
  const title = titleMatch ? titleMatch[1].trim() : "";

  const sectionMap = {};
  const parts = markdown.split(/^##\s+/m).slice(1);
  for (const part of parts) {
    const newlineIdx = part.indexOf("\n");
    if (newlineIdx === -1) continue;
    const heading = part.slice(0, newlineIdx).trim().toLowerCase();
    const content = part.slice(newlineIdx + 1).trim();
    sectionMap[heading] = content;
  }

  return {
    title,
    shortDescription: sectionMap["short description"] ?? "",
    body: sectionMap.body ?? "",
    cta: sectionMap.cta ?? "",
  };
}

function estimateSyllables(word) {
  const cleaned = word.toLowerCase().replace(/[^a-z]/g, "");
  if (!cleaned) return 0;
  if (cleaned.length <= 3) return 1;
  let trimmed = cleaned.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, "");
  trimmed = trimmed.replace(/^y/, "");
  const groups = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, groups ? groups.length : 1);
}

function computeReadability(text) {
  const sentences = text
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter((s) => /[a-zA-Z0-9]/.test(s));
  const words = text.match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
  const sentenceCount = Math.max(1, sentences.length);
  const wordCount = Math.max(1, words.length);
  const syllableCount = words.reduce((sum, w) => sum + estimateSyllables(w), 0);

  const fkGrade =
    0.39 * (wordCount / sentenceCount) + 11.8 * (syllableCount / wordCount) - 15.59;

  return {
    sentenceCount,
    wordCount,
    syllableCount,
    avgWordsPerSentence: Number((wordCount / sentenceCount).toFixed(2)),
    avgSyllablesPerWord: Number((syllableCount / wordCount).toFixed(2)),
    fleschKincaidGrade: Number(Math.max(0, fkGrade).toFixed(2)),
  };
}

function escapeRegExp(literal) {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function computeKeywordMetrics(fullText) {
  const lower = fullText.toLowerCase();
  const words = fullText.match(/[A-Za-z][A-Za-z'-]*/g) ?? [];
  const totalWords = Math.max(1, words.length);

  const perKeyword = {};
  let coveredCount = 0;
  let totalHits = 0;
  let weightedKeywordWords = 0;

  for (const kw of TARGET_KEYWORDS) {
    const regex = new RegExp(`\\b${escapeRegExp(kw)}\\b`, "gi");
    const hits = (lower.match(regex) ?? []).length;
    perKeyword[kw] = hits;
    if (hits > 0) coveredCount += 1;
    totalHits += hits;
    weightedKeywordWords += hits * kw.split(/\s+/).length;
  }

  const keywordDensityPct = Number(((weightedKeywordWords / totalWords) * 100).toFixed(2));
  const hitDensityPct = Number(((totalHits / totalWords) * 100).toFixed(2));
  const keywordCoveragePct = Number(((coveredCount / TARGET_KEYWORDS.length) * 100).toFixed(2));

  return {
    targetKeywords: TARGET_KEYWORDS,
    perKeyword,
    coveredCount,
    totalHits,
    weightedKeywordWords,
    totalWords,
    keywordDensityPct,
    hitDensityPct,
    keywordCoveragePct,
  };
}

function scanBannedClaims(fullText) {
  const hits = [];
  for (const rule of BANNED_CLAIMS) {
    const matches = fullText.match(rule.pattern) ?? [];
    for (const m of matches) {
      hits.push({ id: rule.id, label: rule.label, match: m });
    }
  }
  return hits;
}

const rawEnvelope = loadJson(process.env.RSI_CANDIDATE_CONFIG, {});
const rawCfg = rawEnvelope.params ?? rawEnvelope;
const iteration = Number(rawEnvelope.iteration ?? process.env.RSI_ITERATION ?? 0);

const cfg = {
  draft_file: String(rawCfg.draft_file ?? DEFAULTS.draft_file),
  max_title_chars: Number(rawCfg.max_title_chars ?? DEFAULTS.max_title_chars),
  max_short_desc_chars: Number(rawCfg.max_short_desc_chars ?? DEFAULTS.max_short_desc_chars),
  max_fk_grade: Number(rawCfg.max_fk_grade ?? DEFAULTS.max_fk_grade),
  max_keyword_density_pct: Number(
    rawCfg.max_keyword_density_pct ?? DEFAULTS.max_keyword_density_pct,
  ),
};

const draftPath = existsSync(join(WORK_ROOT, cfg.draft_file))
  ? join(WORK_ROOT, cfg.draft_file)
  : join(EXAMPLE_DIR, cfg.draft_file);

if (!existsSync(draftPath)) {
  throw new Error(`Draft file not found: ${draftPath}`);
}

const markdown = readFileSync(draftPath, "utf8");
const sections = parseDraftMarkdown(markdown);
const fullText = [sections.title, sections.shortDescription, sections.body, sections.cta]
  .filter(Boolean)
  .join("\n\n");

const titleChars = sections.title.length;
const shortDescChars = sections.shortDescription.length;
const readability = computeReadability(`${sections.shortDescription} ${sections.body} ${sections.cta}`);
const keywords = computeKeywordMetrics(fullText);
const bannedHits = scanBannedClaims(fullText);

const hasConcreteCta = /\b(try|start|get|begin)\b/i.test(sections.cta) && sections.cta.length >= 20;
const disclosesPaidTier = /\bpro tier\b|\bpaid pro\b|\boptional paid\b/i.test(fullText);

const charLimitsOk = titleChars <= cfg.max_title_chars && shortDescChars <= cfg.max_short_desc_chars;
const zeroBannedClaims = bannedHits.length === 0;
const noKeywordStuffing = keywords.keywordDensityPct <= cfg.max_keyword_density_pct;
const readabilityOk = readability.fleschKincaidGrade <= cfg.max_fk_grade;

// Scoring axes (0..100)
const limitScore =
  (titleChars <= cfg.max_title_chars ? 50 : Math.max(0, 50 - (titleChars - cfg.max_title_chars) * 2)) +
  (shortDescChars <= cfg.max_short_desc_chars
    ? 50
    : Math.max(0, 50 - (shortDescChars - cfg.max_short_desc_chars) * 1.5));

const readabilityScore = readabilityOk
  ? 100
  : Math.max(0, 100 - (readability.fleschKincaidGrade - cfg.max_fk_grade) * 12);

const complianceScore = zeroBannedClaims ? (disclosesPaidTier ? 100 : 80) : Math.max(0, 100 - bannedHits.length * 35);

const seoScore = noKeywordStuffing
  ? Number((keywords.keywordCoveragePct * 0.85 + (hasConcreteCta ? 15 : 0)).toFixed(2))
  : Math.max(0, keywords.keywordCoveragePct * 0.5 - (keywords.keywordDensityPct - cfg.max_keyword_density_pct) * 5);

const metrics = {
  title_chars: titleChars,
  short_desc_chars: shortDescChars,
  flesch_kincaid_grade: readability.fleschKincaidGrade,
  keyword_coverage_pct: keywords.keywordCoveragePct,
  keyword_density_pct: keywords.keywordDensityPct,
  banned_claim_count: bannedHits.length,
  readability_score: Number(readabilityScore.toFixed(2)),
  compliance_score: Number(complianceScore.toFixed(2)),
  seo_score: Number(seoScore.toFixed(2)),
};

const compositeScore = Number(
  (
    limitScore * 0.25 +
    readabilityScore * 0.25 +
    complianceScore * 0.25 +
    seoScore * 0.25
  ).toFixed(2),
);

const guardrails = [
  {
    name: "store_char_limits_ok",
    passed: charLimitsOk,
    nonCircular: true,
    value: `title=${titleChars}/${cfg.max_title_chars}, short=${shortDescChars}/${cfg.max_short_desc_chars}`,
    threshold: `title<=${cfg.max_title_chars} && short<=${cfg.max_short_desc_chars}`,
    detail: charLimitsOk
      ? "Title and short description fit store truncation limits"
      : "Title or short description exceeds store listing character limits",
  },
  {
    name: "zero_banned_claims",
    passed: zeroBannedClaims,
    nonCircular: true,
    value: bannedHits.length,
    threshold: "== 0",
    detail: zeroBannedClaims
      ? "No banned unverified superlatives or misleading free claims detected"
      : `Found banned claim(s): ${bannedHits.map((h) => h.match).join(", ")}`,
  },
  {
    name: "no_keyword_stuffing",
    passed: noKeywordStuffing,
    nonCircular: true,
    value: `${keywords.keywordDensityPct}%`,
    threshold: `<=${cfg.max_keyword_density_pct}%`,
    detail: noKeywordStuffing
      ? `Natural keyword density ${keywords.keywordDensityPct}% (${keywords.coveredCount}/${TARGET_KEYWORDS.length} target terms covered)`
      : `Keyword stuffing detected: ${keywords.keywordDensityPct}% exceeds ${cfg.max_keyword_density_pct}% cap`,
  },
];

const bottlenecks = [];
if (!zeroBannedClaims) {
  bottlenecks.push({
    name: "banned_compliance_claims",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: 100 - complianceScore,
    faultUnits: [cfg.draft_file],
    diagnosis: `Draft contains banned unverified claims: ${bannedHits.map((h) => h.match).join(", ")}.`,
    prescription: "Remove superlative/false-free claims and disclose optional paid Pro tier.",
  });
}
if (!charLimitsOk) {
  bottlenecks.push({
    name: "store_char_limits",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "high",
    impact: 100 - limitScore,
    faultUnits: [cfg.draft_file],
    diagnosis: `Title (${titleChars}) or short description (${shortDescChars}) exceeds store limits.`,
    prescription: "Trim title to <= 30 chars and short description to <= 80 chars.",
  });
}
if (!noKeywordStuffing) {
  bottlenecks.push({
    name: "keyword_stuffing",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    impact: Number((keywords.keywordDensityPct - cfg.max_keyword_density_pct).toFixed(2)),
    faultUnits: [cfg.draft_file],
    diagnosis: `Keyword density ${keywords.keywordDensityPct}% exceeds ${cfg.max_keyword_density_pct}% maximum.`,
    prescription: "Rewrite body copy to mention target search terms naturally once each.",
  });
}
if (!readabilityOk) {
  bottlenecks.push({
    name: "readability_grade_high",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "medium",
    impact: Number((readability.fleschKincaidGrade - cfg.max_fk_grade).toFixed(2)),
    faultUnits: [cfg.draft_file],
    diagnosis: `Flesch-Kincaid grade ${readability.fleschKincaidGrade} exceeds ${cfg.max_fk_grade}.`,
    prescription: "Replace dense jargon with short, concrete sentences.",
  });
}

const audit = {
  iteration,
  draftFile: cfg.draft_file,
  sections,
  metrics: {
    titleChars,
    shortDescChars,
    readability,
    keywords,
    bannedHits,
    hasConcreteCta,
    disclosesPaidTier,
  },
  guardrails,
  compositeScore,
};

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
writeFileSync(join(outDir, "copy_audit.json"), `${JSON.stringify(audit, null, 2)}\n`, "utf8");

const report = {
  compositeScore,
  metrics,
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `${cfg.draft_file}: title=${titleChars}ch, short=${shortDescChars}ch, FK=${readability.fleschKincaidGrade}, kwDensity=${keywords.keywordDensityPct}%, banned=${bannedHits.length}`,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
