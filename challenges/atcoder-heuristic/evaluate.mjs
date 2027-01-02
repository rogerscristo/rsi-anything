import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { generateInstance, MAX_STEPS, NUM_ORDERS, simulate } from "./engine.mjs";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const TRAIN_SEEDS = [1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010];
const VAL_SEEDS = [2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010];
const MAX_RUNTIME_MS = 5000;
const MIN_GENERALIZATION_RATIO = 0.65;

const solverPath = join(CHALLENGE_DIR, "solver.mjs");
const { solveGridDelivery } = await import(
  `${pathToFileURL(solverPath).href}?t=${Date.now()}`
);

function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function runSplit(seeds) {
  const results = [];
  for (const seed of seeds) {
    const instance = generateInstance(seed);
    let actions;
    let runtimeError = null;
    const s0 = performance.now();
    try {
      actions = solveGridDelivery(instance);
    } catch (err) {
      runtimeError = err instanceof Error ? err.message : String(err);
      actions = [];
    }
    const ms = performance.now() - s0;
    const sim = simulate(instance, actions);
    results.push({
      seed,
      runtimeMs: Number(ms.toFixed(2)),
      runtimeError,
      ...sim,
      validActions: sim.validActions && runtimeError === null,
    });
  }
  return results;
}

const t0 = performance.now();
const trainResults = runSplit(TRAIN_SEEDS);
const valResults = runSplit(VAL_SEEDS);
const runtimeMs = performance.now() - t0;

const allResults = [...trainResults, ...valResults];
const invalidInstances = allResults.filter((r) => !r.validActions);
const overLimitInstances = allResults.filter((r) => !r.withinStepLimit);

const trainScores = trainResults.map((r) => r.score);
const valScores = valResults.map((r) => r.score);

const trainMeanScore = mean(trainScores);
const valMeanScore = mean(valScores);
const valMedianScore = median(valScores);
const valMinScore = valScores.length ? Math.min(...valScores) : 0;
const valMaxScore = valScores.length ? Math.max(...valScores) : 0;
const trainDeliveredPct =
  (trainResults.reduce((sum, r) => sum + r.delivered, 0) / (trainResults.length * NUM_ORDERS)) * 100;
const valDeliveredPct =
  (valResults.reduce((sum, r) => sum + r.delivered, 0) / (valResults.length * NUM_ORDERS)) * 100;
const valMeanSteps = mean(valResults.map((r) => r.stepsUsed));

const validActionsGuardrail = invalidInstances.length === 0;
const withinStepLimitGuardrail = overLimitInstances.length === 0;
const runtimeOk = runtimeMs <= MAX_RUNTIME_MS;
const generalizesToVal = valMeanScore >= trainMeanScore * MIN_GENERALIZATION_RATIO;
const allPassed =
  validActionsGuardrail && withinStepLimitGuardrail && runtimeOk && generalizesToVal;

const compositeScore = Number(valMeanScore.toFixed(2));

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });

// Write ONLY train summary — never leak held-out validation traces.
const trainTraces = {
  iteration: String(process.env.RSI_ITERATION ?? "0"),
  split: "train",
  seeds: TRAIN_SEEDS,
  trainMeanScore: Number(trainMeanScore.toFixed(2)),
  trainDeliveredPct: Number(trainDeliveredPct.toFixed(1)),
  traces: trainResults.map((r) => ({
    seed: r.seed,
    validActions: r.validActions,
    withinStepLimit: r.withinStepLimit,
    score: r.score,
    delivered: r.delivered,
    totalOrders: r.totalOrders,
    stepsUsed: r.stepsUsed,
    runtimeMs: r.runtimeMs,
    detail: r.runtimeError ?? r.detail,
  })),
};
writeFileSync(
  join(outDir, "train_traces.json"),
  `${JSON.stringify(trainTraces, null, 2)}\n`,
  "utf8",
);

const guardrails = [
  {
    name: "valid_actions",
    passed: validActionsGuardrail,
    nonCircular: true,
    value: invalidInstances.length,
    threshold: "== 0",
    detail: validActionsGuardrail
      ? "All 20 train and validation instances executed exclusively valid actions."
      : `${invalidInstances.length} instance(s) failed action validation: ${invalidInstances[0].runtimeError ?? invalidInstances[0].detail}`,
  },
  {
    name: "within_step_limit",
    passed: withinStepLimitGuardrail,
    nonCircular: true,
    value: overLimitInstances.length,
    threshold: `== 0 (max ${MAX_STEPS} steps)`,
    detail: withinStepLimitGuardrail
      ? `All 20 instances stayed within ${MAX_STEPS} steps.`
      : `${overLimitInstances.length} instance(s) exceeded ${MAX_STEPS} steps (worst ${Math.max(...overLimitInstances.map((r) => r.stepsUsed))}).`,
  },
  {
    name: "runtime_under_5s",
    passed: runtimeOk,
    nonCircular: true,
    value: Number(runtimeMs.toFixed(2)),
    threshold: `<= ${MAX_RUNTIME_MS}`,
    detail: `Solved and simulated all 20 instances in ${runtimeMs.toFixed(2)} ms.`,
  },
  {
    name: "generalizes_to_val",
    passed: generalizesToVal,
    nonCircular: true,
    value: Number(valMeanScore.toFixed(2)),
    threshold: `>= ${(trainMeanScore * MIN_GENERALIZATION_RATIO).toFixed(2)}`,
    detail: `valMean=${valMeanScore.toFixed(2)} vs 0.65 * trainMean=${(trainMeanScore * MIN_GENERALIZATION_RATIO).toFixed(2)} (trainMean=${trainMeanScore.toFixed(2)}).`,
  },
];

const bottlenecks = [];
if (!validActionsGuardrail) {
  bottlenecks.push({
    name: "valid_actions",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: invalidInstances.length,
    faultUnits: ["solver.mjs"],
    diagnosis: invalidInstances[0].runtimeError ?? invalidInstances[0].detail,
    prescription: "Track exact grid position, obstacle cells, carried capacity, and pending orders before emitting PICK/DROP/moves.",
  });
}
if (!withinStepLimitGuardrail) {
  bottlenecks.push({
    name: "within_step_limit",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: overLimitInstances.length,
    faultUnits: ["solver.mjs"],
    diagnosis: `${overLimitInstances.length} instance(s) exceeded the ${MAX_STEPS}-step budget.`,
    prescription: "Check actions.length against instance.maxSteps before appending paths.",
  });
}
if (!generalizesToVal) {
  bottlenecks.push({
    name: "generalizes_to_val",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "high",
    impact: Number((trainMeanScore * MIN_GENERALIZATION_RATIO - valMeanScore).toFixed(2)),
    faultUnits: ["solver.mjs"],
    diagnosis: `Validation mean (${valMeanScore.toFixed(1)}) trailed train mean (${trainMeanScore.toFixed(1)}) below 65%.`,
    prescription: "Remove seed-specific logic and rely on general shortest-path distance and batching heuristics.",
  });
}
if (allPassed && valDeliveredPct < 100) {
  bottlenecks.push({
    name: "val_mean_score",
    loopType: "OUTER_LOOP_GENERATION",
    severity: valDeliveredPct < 60 ? "high" : "medium",
    impact: Number((100 - valDeliveredPct).toFixed(1)),
    faultUnits: ["solver.mjs"],
    diagnosis: `valMean=${valMeanScore.toFixed(1)} delivering ${valDeliveredPct.toFixed(1)}% of orders across ${valMeanSteps.toFixed(1)} avg steps.`,
    prescription: "Precompute all-pairs BFS distances between key cells, batch up to capacity=3 parcels simultaneously, and optimize pickup/dropoff ordering via beam search, simulated annealing, or LNS.",
  });
}

const report = {
  compositeScore,
  metrics: {
    val_mean_score: Number(valMeanScore.toFixed(2)),
    train_mean_score: Number(trainMeanScore.toFixed(2)),
    val_median_score: Number(valMedianScore.toFixed(2)),
    val_min_score: valMinScore,
    val_max_score: valMaxScore,
    val_delivered_pct: Number(valDeliveredPct.toFixed(1)),
    train_delivered_pct: Number(trainDeliveredPct.toFixed(1)),
    val_mean_steps: Number(valMeanSteps.toFixed(1)),
    invalid_instances: invalidInstances.length,
    over_limit_instances: overLimitInstances.length,
    runtime_ms: Number(runtimeMs.toFixed(2)),
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `valMean=${valMeanScore.toFixed(2)} (median=${valMedianScore.toFixed(1)}, delivered=${valDeliveredPct.toFixed(1)}%, steps=${valMeanSteps.toFixed(1)}) trainMean=${trainMeanScore.toFixed(2)} runtime=${runtimeMs.toFixed(1)}ms.`,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
