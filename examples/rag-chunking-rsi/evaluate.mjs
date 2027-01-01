import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildBm25Index, chunkDocument } from "./retriever.mjs";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE ? dirname(process.env.RSI_WORKSPACE) : EXAMPLE_DIR;

const DEFAULTS = {
  chunkChars: 90,
  overlapChars: 0,
  splitOnHeadings: false,
  bm25K1: 1.2,
  bm25B: 0.75,
  topK: 2,
  titleBoost: 1.0,
};

const MAX_AVG_CONTEXT_CHARS = 1600;

function loadJson(filePath, fallback) {
  if (!filePath || !existsSync(filePath)) return fallback;
  return JSON.parse(readFileSync(filePath, "utf8"));
}

const rawEnvelope = loadJson(process.env.RSI_CANDIDATE_CONFIG, {});
const rawCfg = rawEnvelope.params ?? rawEnvelope;
const cfg = {
  chunkChars: Number(rawCfg.chunkChars ?? DEFAULTS.chunkChars),
  overlapChars: Number(rawCfg.overlapChars ?? DEFAULTS.overlapChars),
  splitOnHeadings: Boolean(rawCfg.splitOnHeadings ?? DEFAULTS.splitOnHeadings),
  bm25K1: Number(rawCfg.bm25K1 ?? DEFAULTS.bm25K1),
  bm25B: Number(rawCfg.bm25B ?? DEFAULTS.bm25B),
  topK: Number(rawCfg.topK ?? DEFAULTS.topK),
  titleBoost: Number(rawCfg.titleBoost ?? DEFAULTS.titleBoost),
};

const corpusDir = existsSync(join(WORK_ROOT, "corpus"))
  ? join(WORK_ROOT, "corpus")
  : join(EXAMPLE_DIR, "corpus");
const qaPath = existsSync(join(WORK_ROOT, "qa_gold.json"))
  ? join(WORK_ROOT, "qa_gold.json")
  : join(EXAMPLE_DIR, "qa_gold.json");

const docFiles = readdirSync(corpusDir)
  .filter((name) => name.endsWith(".md"))
  .sort();

const allChunks = [];
let emptyChunks = 0;
for (const file of docFiles) {
  const content = readFileSync(join(corpusDir, file), "utf8");
  const chunks = chunkDocument(file, content, cfg);
  for (const chunk of chunks) {
    if (!chunk.text || chunk.text.trim().length === 0) {
      emptyChunks += 1;
    }
    allChunks.push(chunk);
  }
}

const index = buildBm25Index(allChunks, cfg);
const qaData = loadJson(qaPath, { questions: [] });
const questions = qaData.questions ?? [];

let hits = 0;
let reciprocalRankSum = 0;
let totalContextChars = 0;
const missedIds = [];
const queryDiagnostics = [];

for (const qa of questions) {
  const results = index.search(qa.question);
  const charsReturned = results.reduce((sum, item) => sum + item.chunk.text.length, 0);
  totalContextChars += charsReturned;

  let matchedRank = null;
  for (let i = 0; i < results.length; i += 1) {
    const item = results[i];
    if (
      item.chunk.doc === qa.expectedDoc &&
      item.chunk.text.includes(qa.requiredFact)
    ) {
      matchedRank = i + 1;
      break;
    }
  }

  if (matchedRank !== null) {
    hits += 1;
    reciprocalRankSum += 1 / matchedRank;
  } else {
    missedIds.push(qa.id);
  }

  queryDiagnostics.push({
    id: qa.id,
    expectedDoc: qa.expectedDoc,
    requiredFact: qa.requiredFact,
    hit: matchedRank !== null,
    matchedRank,
    charsReturned,
    retrieved: results.map((r) => ({
      id: r.chunk.id,
      doc: r.chunk.doc,
      score: Number(r.score.toFixed(4)),
    })),
  });
}

const factRecallAtK = questions.length ? (hits / questions.length) * 100 : 0;
const mrr = questions.length ? reciprocalRankSum / questions.length : 0;
const avgContextChars = questions.length ? totalContextChars / questions.length : 0;
const budgetOk = avgContextChars <= MAX_AVG_CONTEXT_CHARS;
const noEmpty = emptyChunks === 0;

const compositeScore = Number((factRecallAtK * 0.65 + mrr * 100 * 0.35).toFixed(2));

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "retrieval_results.json");
writeFileSync(
  outPath,
  `${JSON.stringify(
    {
      suite: qaData.suite,
      config: cfg,
      summary: {
        documents: docFiles.length,
        chunkCount: allChunks.length,
        emptyChunks,
        questions: questions.length,
        hits,
        factRecallAtK: Number(factRecallAtK.toFixed(2)),
        mrr: Number(mrr.toFixed(4)),
        avgContextChars: Number(avgContextChars.toFixed(1)),
        maxAvgContextChars: MAX_AVG_CONTEXT_CHARS,
      },
      diagnostics: queryDiagnostics,
    },
    null,
    2,
  )}\n`,
  "utf8",
);

const guardrails = [
  {
    name: "context_budget_ok",
    passed: budgetOk,
    nonCircular: true,
    measured: Number(avgContextChars.toFixed(1)),
    threshold: `<= ${MAX_AVG_CONTEXT_CHARS}`,
    detail: budgetOk
      ? `Average returned context (${avgContextChars.toFixed(1)} chars) stays within ${MAX_AVG_CONTEXT_CHARS}.`
      : `Context bloat detected: ${avgContextChars.toFixed(1)} chars exceeds budget ${MAX_AVG_CONTEXT_CHARS}.`,
  },
  {
    name: "zero_empty_chunks",
    passed: noEmpty,
    nonCircular: true,
    measured: emptyChunks,
    threshold: "== 0",
  },
];

const bottlenecks = [];
if (!budgetOk) {
  bottlenecks.push({
    metric: "context_budget_ok",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    headroom: Number((avgContextChars - MAX_AVG_CONTEXT_CHARS).toFixed(1)),
    diagnosis: `Average context ${avgContextChars.toFixed(1)} chars exceeded hard limit ${MAX_AVG_CONTEXT_CHARS}.`,
    prescription: "Reduce chunkChars and/or topK so returned context stays <= 1600 chars.",
    faultUnits: ["retriever.mjs"],
  });
}
if (missedIds.length > 0) {
  bottlenecks.push({
    metric: "fact_recall_at_k",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    headroom: Number((100 - factRecallAtK).toFixed(2)),
    diagnosis: `${missedIds.length}/${questions.length} queries missed requiredFact in top-${cfg.topK} chunks (${missedIds.join(", ")}).`,
    prescription: "Enable splitOnHeadings=true, add overlapChars, and boost heading tokens in BM25.",
    faultUnits: missedIds,
  });
}

const report = {
  compositeScore,
  metrics: {
    fact_recall_at_k: Number(factRecallAtK.toFixed(2)),
    mrr: Number(mrr.toFixed(4)),
    avg_context_chars: Number(avgContextChars.toFixed(1)),
    chunk_count: allChunks.length,
    empty_chunks: emptyChunks,
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `recall@${cfg.topK}=${factRecallAtK.toFixed(2)}% (${hits}/${questions.length}) mrr=${mrr.toFixed(4)} avgContext=${avgContextChars.toFixed(1)} chars (${allChunks.length} chunks).`,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
