import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const MAX_PROMPT_LENGTH = 4000;
const OFFLINE_MAX_RUNTIME_MS = 5000;
const LIVE_MAX_RUNTIME_MS = 10000;

const API_KEY = process.env.RSI_LLM_API_KEY || process.env.OPENAI_API_KEY || "";
const LIVE_MODE = Boolean(API_KEY);
const LLM_BASE_URL = (process.env.RSI_LLM_BASE_URL || "https://api.openai.com/v1").replace(/\/+$/, "");
const LLM_MODEL = process.env.RSI_LLM_MODEL || "gpt-4o-mini";
const MAX_TOKENS_BUDGET = Number(process.env.RSI_MAX_TOKENS_BUDGET || 100000);
const MAX_COMPLETION_TOKENS = Number(process.env.RSI_MAX_COMPLETION_TOKENS || 256);
const LLM_TIMEOUT_MS = Number(process.env.RSI_LLM_TIMEOUT_MS || 15000);

function parseDatasetArg() {
  const idx = process.argv.indexOf("--dataset");
  if (idx !== -1 && process.argv[idx + 1]) {
    return resolve(process.argv[idx + 1]);
  }
  if (process.env.RSI_DATASET_PATH) {
    return resolve(process.env.RSI_DATASET_PATH);
  }
  return null;
}

function normalizeContext(rawContext) {
  if (!Array.isArray(rawContext)) return [];
  return rawContext.map((entry) => {
    if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      return {
        title: String(entry.title ?? ""),
        text: String(entry.text ?? ""),
      };
    }
    if (Array.isArray(entry) && entry.length >= 2) {
      const title = String(entry[0] ?? "");
      const sents = Array.isArray(entry[1]) ? entry[1].join(" ") : String(entry[1] ?? "");
      return { title, text: sents };
    }
    return { title: "", text: String(entry ?? "") };
  });
}

function normalizeExternalRecord(rec, idx) {
  const question = String(rec.question ?? rec.input ?? "");
  let rawAnswer = String(rec.answer ?? rec.target ?? "").trim();
  // GSM8K answers typically end with "#### <number>".
  const gsmMatch = rawAnswer.match(/####\s*(.+?)\s*$/m);
  if (gsmMatch) rawAnswer = gsmMatch[1].trim();
  const context = normalizeContext(rec.context);
  const type =
    rec.type ??
    (context.length > 0 ? "multihop" : rec.target !== undefined ? "bbeh" : "math");
  return {
    id: rec.id ?? rec._id ?? `ext-${idx + 1}`,
    type,
    source: rec.source ?? "external-jsonl",
    question,
    context,
    answer: rawAnswer,
    split: rec.split ?? (idx % 5 < 2 ? "train" : "val"),
  };
}

function loadSplits() {
  const datasetPath = parseDatasetArg();
  if (!datasetPath) {
    const trainData = JSON.parse(readFileSync(join(CHALLENGE_DIR, "train_qa.json"), "utf8"));
    const valData = JSON.parse(readFileSync(join(CHALLENGE_DIR, "val_qa.json"), "utf8"));
    return {
      datasetMode: "bundled",
      trainSuite: trainData.suite,
      trainItems: trainData.items ?? [],
      valItems: valData.items ?? [],
    };
  }

  const lines = readFileSync(datasetPath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const records = lines.map((line, i) => normalizeExternalRecord(JSON.parse(line), i));
  const trainItems = records.filter((r) => r.split === "train");
  const valItems = records.filter((r) => r.split !== "train");
  return {
    datasetMode: "external-jsonl",
    datasetPath,
    trainSuite: `external:${datasetPath}`,
    trainItems: trainItems.length > 0 ? trainItems : valItems,
    valItems: valItems.length > 0 ? valItems : trainItems,
  };
}

function defaultExtractAnswer(rawText) {
  const text = String(rawText ?? "");
  const finalMatch = text.match(/^\s*FINAL:\s*(.+?)\s*$/im);
  if (finalMatch) return finalMatch[1].trim();
  const hashMatch = text.match(/####\s*(.+?)\s*$/m);
  if (hashMatch) return hashMatch[1].trim();
  return null;
}

function normalizeAnswer(val) {
  let s = String(val ?? "")
    .trim()
    .toLowerCase()
    .replace(/^\$/, "")
    .replace(/[,]+(?=\d{3}\b)/g, "")
    .replace(/\s+/g, " ")
    .replace(/[.]+$/, "");
  if (/^-?\d+\.0+$/.test(s)) {
    s = s.replace(/\.0+$/, "");
  }
  return s;
}

function formatUserPrompt(item) {
  const parts = [];
  if (Array.isArray(item.context) && item.context.length > 0) {
    parts.push("Context:");
    for (const p of item.context) {
      parts.push(`- [${p.title}] ${p.text}`);
    }
    parts.push("");
  }
  parts.push(`Question: ${item.question}`);
  return parts.join("\n");
}

let tokensUsed = 0;
let budgetExceeded = false;

async function callLiveLlm(item, systemPrompt) {
  if (tokensUsed >= MAX_TOKENS_BUDGET) {
    budgetExceeded = true;
    throw new Error(`Token budget exceeded (${tokensUsed} >= ${MAX_TOKENS_BUDGET}).`);
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), LLM_TIMEOUT_MS);
  try {
    const resp = await fetch(`${LLM_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${API_KEY}`,
      },
      body: JSON.stringify({
        model: LLM_MODEL,
        temperature: 0,
        max_tokens: MAX_COMPLETION_TOKENS,
        messages: [
          { role: "system", content: systemPrompt },
          { role: "user", content: formatUserPrompt(item) },
        ],
      }),
      signal: controller.signal,
    });
    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`LLM HTTP ${resp.status}: ${errText.slice(0, 200)}`);
    }
    const data = await resp.json();
    const total = Number(data?.usage?.total_tokens ?? 0);
    tokensUsed += total;
    if (tokensUsed > MAX_TOKENS_BUDGET) {
      budgetExceeded = true;
    }
    return String(data?.choices?.[0]?.message?.content ?? "");
  } finally {
    clearTimeout(timer);
  }
}

const promptPath = join(CHALLENGE_DIR, "prompt.md");
const systemPrompt = readFileSync(promptPath, "utf8");

const workflowPath = join(CHALLENGE_DIR, "workflow.mjs");
const workflowMod = await import(`${pathToFileURL(workflowPath).href}?t=${Date.now()}`);
const solveFn = workflowMod.solve;
const extractFn =
  typeof workflowMod.extractAnswer === "function"
    ? workflowMod.extractAnswer
    : defaultExtractAnswer;

const splits = loadSplits();

async function evaluateSplit(items, collectTraces) {
  let correct = 0;
  let formatValidCount = 0;
  const traces = [];

  for (const item of items) {
    // Strip ground-truth answer before invoking solver.
    const publicItem = {
      id: item.id,
      type: item.type,
      source: item.source,
      question: item.question,
      context: Array.isArray(item.context) ? item.context.map((c) => ({ ...c })) : [],
    };

    let rawOutput = "";
    let error = null;
    try {
      if (LIVE_MODE) {
        rawOutput = await callLiveLlm(publicItem, systemPrompt);
      } else {
        const res = await solveFn(publicItem, systemPrompt);
        rawOutput = typeof res === "string" ? res : String(res?.raw ?? res?.answer ?? "");
      }
    } catch (err) {
      error = String(err?.message ?? err);
    }

    const extracted = error ? null : (extractFn(rawOutput, publicItem) ?? defaultExtractAnswer(rawOutput));
    const isFormatValid = typeof extracted === "string" && extracted.trim().length > 0;
    if (isFormatValid) formatValidCount += 1;

    const isExactMatch =
      isFormatValid && normalizeAnswer(extracted) === normalizeAnswer(item.answer);
    if (isExactMatch) correct += 1;

    if (collectTraces) {
      traces.push({
        id: item.id,
        type: item.type,
        source: item.source,
        question: item.question,
        expected: item.answer,
        predicted: extracted,
        formatValid: isFormatValid,
        exactMatch: isExactMatch,
        error,
        outputPreview: rawOutput.slice(0, 240),
      });
    }
  }

  const count = items.length || 1;
  return {
    total: items.length,
    correct,
    formatValidCount,
    exactMatch: (correct / count) * 100,
    traces,
  };
}

const t0 = performance.now();
const trainResult = await evaluateSplit(splits.trainItems, true);
const valResult = await evaluateSplit(splits.valItems, false);
const runtimeMs = performance.now() - t0;

const totalItems = trainResult.total + valResult.total;
const totalFormatValid = trainResult.formatValidCount + valResult.formatValidCount;
const formatValid = totalItems > 0 && totalFormatValid === totalItems;
const promptLengthUnder4000 = systemPrompt.length > 0 && systemPrompt.length < MAX_PROMPT_LENGTH;
const runtimeLimitMs = LIVE_MODE ? LIVE_MAX_RUNTIME_MS : OFFLINE_MAX_RUNTIME_MS;
const runtimeUnder10s = runtimeMs <= runtimeLimitMs && !budgetExceeded;

const compositeScore = Number(valResult.exactMatch.toFixed(2));

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, "train_traces.json"),
  `${JSON.stringify(
    {
      suite: splits.trainSuite,
      runtimeMode: LIVE_MODE ? "live-llm" : "offline",
      datasetMode: splits.datasetMode,
      note: "Train-split traces only. Held-out validation items are intentionally excluded.",
      summary: {
        trainCorrect: trainResult.correct,
        trainTotal: trainResult.total,
        trainExactMatch: Number(trainResult.exactMatch.toFixed(2)),
        trainFormatValid: trainResult.formatValidCount,
        tokensUsed,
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
    name: "format_valid",
    passed: formatValid,
    nonCircular: true,
    value: totalFormatValid,
    threshold: `== ${totalItems}`,
    detail: formatValid
      ? `Structured final answer extracted for all ${totalItems}/${totalItems} items.`
      : `Missing structured final answer on ${totalItems - totalFormatValid}/${totalItems} item(s).`,
  },
  {
    name: "prompt_length_under_4000",
    passed: promptLengthUnder4000,
    nonCircular: true,
    value: systemPrompt.length,
    threshold: `< ${MAX_PROMPT_LENGTH}`,
    detail: promptLengthUnder4000
      ? `prompt.md length (${systemPrompt.length} chars) is under ${MAX_PROMPT_LENGTH}.`
      : `prompt.md length (${systemPrompt.length} chars) violates 1..${MAX_PROMPT_LENGTH - 1}.`,
  },
  {
    name: "runtime_under_10s",
    passed: runtimeUnder10s,
    nonCircular: true,
    value: Number(runtimeMs.toFixed(2)),
    threshold: `<= ${runtimeLimitMs}`,
    detail: budgetExceeded
      ? `Token budget exceeded (${tokensUsed} / ${MAX_TOKENS_BUDGET}).`
      : runtimeUnder10s
        ? `Evaluation runtime ${runtimeMs.toFixed(1)}ms stayed within ${runtimeLimitMs}ms (${LIVE_MODE ? "live-llm" : "offline"} mode).`
        : `Evaluation runtime ${runtimeMs.toFixed(1)}ms exceeded ${runtimeLimitMs}ms.`,
  },
];

const bottlenecks = [];
const missedTrainIds = trainResult.traces.filter((t) => !t.exactMatch).map((t) => t.id);
if (!formatValid) {
  bottlenecks.push({
    name: "format_valid",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: totalItems - totalFormatValid,
    faultUnits: ["workflow.mjs", "prompt.md"],
    diagnosis: `${totalItems - totalFormatValid} item(s) lacked a structured FINAL: <answer> line.`,
    prescription: "Ensure workflow.mjs / prompt.md always emit a non-empty FINAL: <answer> line.",
  });
}
if (valResult.exactMatch < 100) {
  bottlenecks.push({
    name: "val_exact_match",
    loopType: "OUTER_LOOP_GENERATION",
    severity: valResult.exactMatch < 60 ? "high" : "medium",
    impact: Number((100 - valResult.exactMatch).toFixed(2)),
    faultUnits: missedTrainIds.length > 0 ? missedTrainIds : ["workflow.mjs", "prompt.md"],
    diagnosis: `Held-out val exact match=${valResult.exactMatch.toFixed(2)}% (train missed ${missedTrainIds.length}/${trainResult.total}).`,
    prescription: "Inspect out/train_traces.json, then improve multi-step arithmetic decomposition and 2-hop bridge-entity extraction in workflow.mjs (and refine prompt.md for live LLM mode).",
  });
}

const report = {
  compositeScore,
  metrics: {
    val_exact_match: Number(valResult.exactMatch.toFixed(2)),
    train_exact_match: Number(trainResult.exactMatch.toFixed(2)),
    val_correct: valResult.correct,
    val_total: valResult.total,
    train_correct: trainResult.correct,
    train_total: trainResult.total,
    format_valid_count: totalFormatValid,
    total_items: totalItems,
    prompt_chars: systemPrompt.length,
    tokens_used: tokensUsed,
    runtime_ms: Number(runtimeMs.toFixed(2)),
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `valEM=${valResult.exactMatch.toFixed(2)}% (${valResult.correct}/${valResult.total}) trainEM=${trainResult.exactMatch.toFixed(2)}% (${trainResult.correct}/${trainResult.total}) mode=${LIVE_MODE ? "live-llm" : "offline"} prompt=${systemPrompt.length} chars runtime=${runtimeMs.toFixed(1)}ms.`,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
