import { spawnSync } from "node:child_process";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getCorpus } from "./corpus.mjs";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const WALL_CLOCK_BUDGET_MS = 5000;
const PROB_SUM_TOL = 1e-3;
const CONTEXT_WINDOW = 64;
const TRAIN_EVAL_SLICE = 4000;

const USE_PYTHON =
  process.argv.includes("--python") || process.env.RSI_ML_RUNTIME === "python";

const corpus = getCorpus();
const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });

function charClass(ch) {
  if (/[a-zA-Z]/.test(ch)) return "alpha";
  if (/[0-9]/.test(ch)) return "digit";
  if (/\s/.test(ch)) return "whitespace";
  return "punctuation";
}

async function runNodeRuntime() {
  const trainPath = join(CHALLENGE_DIR, "train.mjs");
  const { trainAndEval } = await import(`${pathToFileURL(trainPath).href}?t=${Date.now()}`);

  const t0 = performance.now();
  const trained = await trainAndEval(corpus.trainText, corpus.valText, WALL_CLOCK_BUDGET_MS);
  const trainWallClockMs = performance.now() - t0;

  const vocab = Array.isArray(trained?.vocab) ? trained.vocab : corpus.vocab;
  const predictProbs = trained?.predictProbs;
  if (typeof predictProbs !== "function") {
    throw new Error("trainAndEval must return an object with predictProbs(context).");
  }

  const charToIdx = new Map();
  for (let i = 0; i < vocab.length; i += 1) {
    charToIdx.set(vocab[i], i);
  }

  function scoreText(text, recordClasses) {
    let nllBits = 0;
    let maxSumErr = 0;
    let minProb = Infinity;
    let probsValid = true;
    const classStats = {};

    for (let i = 0; i < text.length; i += 1) {
      const target = text[i];
      const idx = charToIdx.get(target);
      if (idx === undefined) {
        probsValid = false;
        continue;
      }
      const context = text.slice(Math.max(0, i - CONTEXT_WINDOW), i);
      const probs = predictProbs(context);
      if (!probs || probs.length !== vocab.length) {
        probsValid = false;
        continue;
      }
      let sum = 0;
      for (let j = 0; j < probs.length; j += 1) {
        const p = Number(probs[j]);
        if (!Number.isFinite(p) || p <= 0 || p > 1) {
          probsValid = false;
        }
        if (p < minProb) minProb = p;
        sum += p;
      }
      const sumErr = Math.abs(sum - 1);
      if (sumErr > maxSumErr) maxSumErr = sumErr;
      if (sumErr > PROB_SUM_TOL) probsValid = false;

      const pTarget = Number(probs[idx]);
      if (!Number.isFinite(pTarget) || pTarget <= 0) {
        probsValid = false;
        continue;
      }
      const bits = -Math.log2(pTarget);
      nllBits += bits;

      if (recordClasses) {
        const cls = charClass(target);
        if (!classStats[cls]) classStats[cls] = { count: 0, bits: 0 };
        classStats[cls].count += 1;
        classStats[cls].bits += bits;
      }
    }

    const bpc = text.length > 0 ? nllBits / text.length : NaN;
    return {
      bpc,
      probsValid: probsValid && maxSumErr <= PROB_SUM_TOL && minProb > 0,
      maxSumErr,
      minProb: Number.isFinite(minProb) ? minProb : 0,
      classStats,
    };
  }

  const trainSlice = corpus.trainText.slice(0, TRAIN_EVAL_SLICE);
  const trainScore = scoreText(trainSlice, true);
  const valScore = scoreText(corpus.valText, false);

  const trainClassBreakdown = {};
  for (const [cls, stats] of Object.entries(trainScore.classStats)) {
    trainClassBreakdown[cls] = Number((stats.bits / stats.count).toFixed(4));
  }

  return {
    runtime: "node",
    backend: "node-js",
    modelName: String(trained?.modelName ?? "custom-js-model"),
    params: Number(trained?.params ?? 0),
    trainWallClockMs,
    trainBpc: trainScore.bpc,
    valBpc: valScore.bpc,
    validProbabilities: trainScore.probsValid && valScore.probsValid,
    maxSumErr: Math.max(trainScore.maxSumErr, valScore.maxSumErr),
    minProb: Math.min(trainScore.minProb, valScore.minProb),
    trainClassBreakdown,
  };
}

function runPythonRuntime() {
  const dataPath = join(outDir, "corpus_payload.json");
  writeFileSync(
    dataPath,
    JSON.stringify({
      trainText: corpus.trainText,
      valText: corpus.valText,
      vocab: corpus.vocab,
    }),
    "utf8",
  );

  const pythonBin = process.env.RSI_PYTHON_BIN || "python3";
  const scriptPath = join(CHALLENGE_DIR, "train.py");
  const t0 = performance.now();
  const proc = spawnSync(
    pythonBin,
    [scriptPath, "--data", dataPath, "--budget-ms", String(WALL_CLOCK_BUDGET_MS)],
    {
      encoding: "utf8",
      timeout: WALL_CLOCK_BUDGET_MS + 10000,
      maxBuffer: 32 * 1024 * 1024,
    },
  );
  const wallMs = performance.now() - t0;

  try {
    rmSync(dataPath, { force: true });
  } catch {
    // ignore cleanup error
  }

  if (proc.error) throw proc.error;
  if (proc.status !== 0) {
    throw new Error(`train.py exited ${proc.status}: ${proc.stderr || proc.stdout}`);
  }

  const res = JSON.parse(proc.stdout.trim());
  const targetProbs = Array.isArray(res.target_probs) ? res.target_probs : [];
  const probSums = Array.isArray(res.prob_sums) ? res.prob_sums : [];
  let validProbabilities =
    targetProbs.length === corpus.valText.length &&
    probSums.length === corpus.valText.length;
  let nll = 0;
  let maxSumErr = Number(res.max_sum_err ?? 0);
  let minProb = Number(res.min_prob ?? Infinity);

  if (validProbabilities) {
    for (let i = 0; i < targetProbs.length; i += 1) {
      const p = Number(targetProbs[i]);
      const s = Number(probSums[i]);
      if (!Number.isFinite(p) || p <= 0 || p > 1) validProbabilities = false;
      if (!Number.isFinite(s)) validProbabilities = false;
      const err = Math.abs(s - 1);
      if (err > maxSumErr) maxSumErr = err;
      if (err > PROB_SUM_TOL) validProbabilities = false;
      if (p < minProb) minProb = p;
      nll += -Math.log2(p);
    }
  }
  const valBpc =
    validProbabilities && targetProbs.length > 0
      ? nll / targetProbs.length
      : Number(res.val_bpc ?? NaN);

  const reportedTrainMs = Number(res.train_ms ?? wallMs);

  return {
    runtime: "python",
    backend: String(res.backend ?? "python"),
    modelName: String(res.model_name ?? "custom-python-model"),
    params: Number(res.params ?? 0),
    trainWallClockMs: Math.max(reportedTrainMs, 0),
    subprocessWallMs: wallMs,
    trainBpc: Number(res.train_bpc ?? NaN),
    valBpc,
    validProbabilities: validProbabilities && maxSumErr <= PROB_SUM_TOL && minProb > 0,
    maxSumErr,
    minProb: Number.isFinite(minProb) ? minProb : 0,
    trainClassBreakdown: {},
  };
}

const totalStart = performance.now();
const result = USE_PYTHON ? runPythonRuntime() : await runNodeRuntime();
const totalRuntimeMs = performance.now() - totalStart;

const wallClockUnder5s = result.trainWallClockMs <= WALL_CLOCK_BUDGET_MS;
const finiteValBpc = Number.isFinite(result.valBpc) && result.valBpc > 0;
const validProbabilities = Boolean(result.validProbabilities);

const compositeScore = finiteValBpc
  ? Number((10 - result.valBpc).toFixed(4))
  : 0;

writeFileSync(
  join(outDir, "train_traces.json"),
  `${JSON.stringify(
    {
      corpus: corpus.name,
      runtime: result.runtime,
      modelName: result.modelName,
      note: "Train-split diagnostics only. Held-out validation characters are excluded.",
      summary: {
        trainChars: corpus.trainText.length,
        vocabSize: corpus.vocab.length,
        trainBpc: Number.isFinite(result.trainBpc) ? Number(result.trainBpc.toFixed(4)) : null,
        trainWallClockMs: Number(result.trainWallClockMs.toFixed(2)),
        trainBpcByCharClass: result.trainClassBreakdown,
      },
    },
    null,
    2,
  )}\n`,
  "utf8",
);

const guardrails = [
  {
    name: "wall_clock_under_5s",
    passed: wallClockUnder5s,
    nonCircular: true,
    value: Number(result.trainWallClockMs.toFixed(2)),
    threshold: `<= ${WALL_CLOCK_BUDGET_MS}`,
    detail: wallClockUnder5s
      ? `Training wall clock ${result.trainWallClockMs.toFixed(1)}ms stayed within ${WALL_CLOCK_BUDGET_MS}ms.`
      : `Training wall clock ${result.trainWallClockMs.toFixed(1)}ms exceeded ${WALL_CLOCK_BUDGET_MS}ms.`,
  },
  {
    name: "finite_val_bpc",
    passed: finiteValBpc,
    nonCircular: true,
    value: finiteValBpc ? Number(result.valBpc.toFixed(4)) : null,
    threshold: "finite && > 0",
    detail: finiteValBpc
      ? `Held-out val BPC=${result.valBpc.toFixed(4)} is finite and positive.`
      : `Invalid val BPC: ${String(result.valBpc)}.`,
  },
  {
    name: "valid_probabilities",
    passed: validProbabilities,
    nonCircular: true,
    value: Number(result.maxSumErr.toExponential(2)),
    threshold: `sum_err <= ${PROB_SUM_TOL} && min_prob > 0`,
    detail: validProbabilities
      ? `Verified probabilities across ${corpus.valText.length} val positions (max sum err ${result.maxSumErr.toExponential(2)}, min prob ${result.minProb.toExponential(2)}).`
      : `Probability verification failed (max sum err ${result.maxSumErr.toExponential(2)}, min prob ${result.minProb.toExponential(2)}).`,
  },
];

const bottlenecks = [];
if (!wallClockUnder5s) {
  bottlenecks.push({
    name: "wall_clock_under_5s",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: Number((result.trainWallClockMs - WALL_CLOCK_BUDGET_MS).toFixed(1)),
    faultUnits: [USE_PYTHON ? "train.py" : "train.mjs"],
    diagnosis: `Training took ${result.trainWallClockMs.toFixed(1)}ms (budget ${WALL_CLOCK_BUDGET_MS}ms).`,
    prescription: "Reduce model size, vectorize with typed arrays / tensors, or stop training earlier based on budgetMs.",
  });
}
if (!finiteValBpc || !validProbabilities) {
  bottlenecks.push({
    name: "valid_probabilities",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: 10,
    faultUnits: [USE_PYTHON ? "train.py" : "train.mjs"],
    diagnosis: "Predicted character distributions contained invalid/non-positive probabilities or did not sum to 1.",
    prescription: "Apply Laplace/Dirichlet smoothing and numerically stable log-sum-exp softmax.",
  });
} else if (result.valBpc > 2.0) {
  bottlenecks.push({
    name: "val_bpc",
    loopType: "OUTER_LOOP_GENERATION",
    severity: result.valBpc > 3.5 ? "high" : "medium",
    impact: Number((result.valBpc - 1.5).toFixed(4)),
    faultUnits: [USE_PYTHON ? "train.py" : "train.mjs"],
    diagnosis: `Held-out val BPC=${result.valBpc.toFixed(4)} (train BPC=${Number.isFinite(result.trainBpc) ? result.trainBpc.toFixed(4) : "n/a"}) has large headroom from unigram/low-order statistics.`,
    prescription: "Move beyond unigram: try interpolated n-grams (Kneser-Ney / Witten-Bell / PPM), hashed context logistic regression, or a tiny neural MLP/RNN.",
  });
}

const report = {
  compositeScore,
  metrics: {
    val_bpc: finiteValBpc ? Number(result.valBpc.toFixed(4)) : 10,
    train_bpc: Number.isFinite(result.trainBpc) ? Number(result.trainBpc.toFixed(4)) : 10,
    vocab_size: corpus.vocab.length,
    train_chars: corpus.trainText.length,
    val_chars: corpus.valText.length,
    params: result.params,
    max_prob_sum_err: Number(result.maxSumErr.toExponential(2)),
    min_prob: Number(result.minProb.toExponential(2)),
    train_wall_clock_ms: Number(result.trainWallClockMs.toFixed(2)),
    runtime_ms: Number(totalRuntimeMs.toFixed(2)),
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `valBPC=${finiteValBpc ? result.valBpc.toFixed(4) : "NaN"} trainBPC=${Number.isFinite(result.trainBpc) ? result.trainBpc.toFixed(4) : "n/a"} score=${compositeScore} model=${result.modelName} trainMs=${result.trainWallClockMs.toFixed(1)}ms (${result.runtime}).`,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
