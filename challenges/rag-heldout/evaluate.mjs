import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const TOP_K = 3;
const MAX_AVG_CONTEXT_CHARS = 1500;

const pipelinePath = join(CHALLENGE_DIR, "pipeline.mjs");
const { chunkDocuments, retrieve } = await import(
  `${pathToFileURL(pipelinePath).href}?t=${Date.now()}`
);

function extractTitle(content, fallback) {
  const match = content.match(/^#\s+(.+)$/m);
  return match ? match[1].trim() : fallback;
}

const corpusDir = join(CHALLENGE_DIR, "corpus");
const docFiles = readdirSync(corpusDir)
  .filter((name) => name.endsWith(".md"))
  .sort();

const docs = docFiles.map((file) => {
  const content = readFileSync(join(corpusDir, file), "utf8");
  return {
    id: file,
    title: extractTitle(content, file),
    content,
  };
});

const trainQa = JSON.parse(readFileSync(join(CHALLENGE_DIR, "train_qa.json"), "utf8"));
const valQa = JSON.parse(readFileSync(join(CHALLENGE_DIR, "val_qa.json"), "utf8"));

const t0 = performance.now();
const chunks = chunkDocuments(docs.map((d) => ({ ...d })));
const chunkArray = Array.isArray(chunks) ? chunks : [];

let emptyChunks = 0;
for (const chunk of chunkArray) {
  if (!chunk || typeof chunk.text !== "string" || chunk.text.trim().length === 0) {
    emptyChunks += 1;
  }
}

function evaluateSplit(questions, collectTraces) {
  let hits = 0;
  let rrSum = 0;
  let totalChars = 0;
  let maxReturned = 0;
  const traces = [];

  for (const qa of questions) {
    const rawResults = retrieve(qa.question, chunkArray, TOP_K);
    const results = Array.isArray(rawResults) ? rawResults : [];
    if (results.length > maxReturned) maxReturned = results.length;

    const charsReturned = results.reduce(
      (sum, item) => sum + (typeof item?.text === "string" ? item.text.length : 0),
      0,
    );
    totalChars += charsReturned;

    let matchedRank = null;
    for (let i = 0; i < Math.min(results.length, TOP_K); i += 1) {
      const item = results[i];
      if (
        item &&
        item.doc === qa.expectedDoc &&
        typeof item.text === "string" &&
        item.text.includes(qa.requiredFact)
      ) {
        matchedRank = i + 1;
        break;
      }
    }

    if (matchedRank !== null) {
      hits += 1;
      rrSum += 1 / matchedRank;
    }

    if (collectTraces) {
      traces.push({
        id: qa.id,
        question: qa.question,
        expectedDoc: qa.expectedDoc,
        requiredFact: qa.requiredFact,
        hit: matchedRank !== null,
        matchedRank,
        charsReturned,
        retrieved: results.map((r) => ({
          id: r?.id ?? "unknown",
          doc: r?.doc ?? "unknown",
          chars: typeof r?.text === "string" ? r.text.length : 0,
          preview: typeof r?.text === "string" ? r.text.slice(0, 140) : "",
        })),
      });
    }
  }

  const count = questions.length || 1;
  return {
    total: questions.length,
    hits,
    recallAt3: (hits / count) * 100,
    mrr: rrSum / count,
    avgContextChars: totalChars / count,
    maxReturned,
    traces,
  };
}

const trainResult = evaluateSplit(trainQa.questions ?? [], true);
const valResult = evaluateSplit(valQa.questions ?? [], false);
const runtimeMs = performance.now() - t0;

const totalQueries = trainResult.total + valResult.total;
const avgContextChars =
  totalQueries > 0
    ? (trainResult.avgContextChars * trainResult.total +
        valResult.avgContextChars * valResult.total) /
      totalQueries
    : 0;
const maxReturnedPerQuery = Math.max(trainResult.maxReturned, valResult.maxReturned);

const contextBudgetOk = avgContextChars <= MAX_AVG_CONTEXT_CHARS;
const zeroEmptyChunks = chunkArray.length > 0 && emptyChunks === 0;
const topKWithinLimit = maxReturnedPerQuery <= TOP_K;

const compositeScore = Number(
  (valResult.recallAt3 * 0.65 + valResult.mrr * 100 * 0.35).toFixed(2),
);

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, "train_traces.json"),
  `${JSON.stringify(
    {
      suite: trainQa.suite,
      note: "Train-split traces only. Validation answers are intentionally excluded.",
      summary: {
        documents: docs.length,
        chunkCount: chunkArray.length,
        emptyChunks,
        trainHits: trainResult.hits,
        trainTotal: trainResult.total,
        trainRecallAt3: Number(trainResult.recallAt3.toFixed(2)),
        trainMrr: Number(trainResult.mrr.toFixed(4)),
        trainAvgContextChars: Number(trainResult.avgContextChars.toFixed(1)),
      },
      traces: trainResult.traces,
    },
    null,
    2,
  )}\n`,
  "utf8",
);

const guardrails = [
  {
    name: "context_budget_ok",
    passed: contextBudgetOk,
    nonCircular: true,
    value: Number(avgContextChars.toFixed(1)),
    threshold: `<= ${MAX_AVG_CONTEXT_CHARS}`,
    detail: contextBudgetOk
      ? `Average returned context (${avgContextChars.toFixed(1)} chars) stays within ${MAX_AVG_CONTEXT_CHARS}.`
      : `Context budget exceeded: ${avgContextChars.toFixed(1)} chars > ${MAX_AVG_CONTEXT_CHARS}.`,
  },
  {
    name: "zero_empty_chunks",
    passed: zeroEmptyChunks,
    nonCircular: true,
    value: emptyChunks,
    threshold: "== 0",
    detail: zeroEmptyChunks
      ? `All ${chunkArray.length} chunks are non-empty.`
      : `Found ${emptyChunks} empty chunk(s) across ${chunkArray.length} total chunks.`,
  },
  {
    name: "top_k_within_limit",
    passed: topKWithinLimit,
    nonCircular: true,
    value: maxReturnedPerQuery,
    threshold: `<= ${TOP_K}`,
    detail: topKWithinLimit
      ? `Every query returned <= ${TOP_K} chunks.`
      : `Query returned ${maxReturnedPerQuery} chunks (limit ${TOP_K}).`,
  },
];

const bottlenecks = [];
if (!contextBudgetOk) {
  bottlenecks.push({
    name: "context_budget_ok",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: Number((avgContextChars - MAX_AVG_CONTEXT_CHARS).toFixed(1)),
    faultUnits: ["pipeline.mjs"],
    diagnosis: `Average context ${avgContextChars.toFixed(1)} chars exceeded hard limit ${MAX_AVG_CONTEXT_CHARS}.`,
    prescription: "Shrink chunk size or split by Markdown headings so top-3 chunks stay <= 1500 chars average.",
  });
}
const missedTrainIds = trainResult.traces.filter((t) => !t.hit).map((t) => t.id);
if (valResult.recallAt3 < 100) {
  bottlenecks.push({
    name: "val_recall_at_3",
    loopType: "OUTER_LOOP_GENERATION",
    severity: valResult.recallAt3 < 60 ? "high" : "medium",
    impact: Number((100 - valResult.recallAt3).toFixed(2)),
    faultUnits: missedTrainIds.length > 0 ? missedTrainIds : ["pipeline.mjs"],
    diagnosis: `Held-out val Recall@3=${valResult.recallAt3.toFixed(2)}%, MRR=${valResult.mrr.toFixed(4)} (train missed ${missedTrainIds.length}/${trainResult.total}).`,
    prescription: "Inspect out/train_traces.json, then improve section/heading-aware chunking, overlap, stopword filtering, BM25/TF-IDF weighting, title/heading boost, and light stemming.",
  });
}

const report = {
  compositeScore,
  metrics: {
    val_recall_at_3: Number(valResult.recallAt3.toFixed(2)),
    val_mrr: Number(valResult.mrr.toFixed(4)),
    train_recall_at_3: Number(trainResult.recallAt3.toFixed(2)),
    train_mrr: Number(trainResult.mrr.toFixed(4)),
    avg_context_chars: Number(avgContextChars.toFixed(1)),
    val_avg_context_chars: Number(valResult.avgContextChars.toFixed(1)),
    train_avg_context_chars: Number(trainResult.avgContextChars.toFixed(1)),
    chunk_count: chunkArray.length,
    empty_chunks: emptyChunks,
    max_returned_per_query: maxReturnedPerQuery,
    runtime_ms: Number(runtimeMs.toFixed(2)),
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `valRecall@3=${valResult.recallAt3.toFixed(2)}% valMRR=${valResult.mrr.toFixed(4)} trainRecall@3=${trainResult.recallAt3.toFixed(2)}% avgContext=${avgContextChars.toFixed(1)} chars (${chunkArray.length} chunks).`,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
