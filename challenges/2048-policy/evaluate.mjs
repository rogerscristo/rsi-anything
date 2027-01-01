import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { playGame } from "./game.mjs";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const TRAIN_SEEDS = [1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010];
const VAL_SEEDS = [2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010];
const MAX_RUNTIME_MS = 5000;
const MIN_GENERALIZATION_RATIO = 0.65;

const policyPath = join(CHALLENGE_DIR, "policy.mjs");
const { chooseMove } = await import(
  `${pathToFileURL(policyPath).href}?t=${Date.now()}`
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

const t0 = performance.now();
const trainGames = TRAIN_SEEDS.map((seed) => playGame(chooseMove, seed));
const valGames = VAL_SEEDS.map((seed) => playGame(chooseMove, seed));
const runtimeMs = performance.now() - t0;

const allGames = [...trainGames, ...valGames];
const illegalGames = allGames.filter((g) => g.illegalMove);

const trainScores = trainGames.map((g) => g.score);
const valScores = valGames.map((g) => g.score);
const valMaxTiles = valGames.map((g) => g.maxTile);

const trainMeanScore = mean(trainScores);
const valMeanScore = mean(valScores);
const valMedianScore = median(valScores);
const valMaxTile = valMaxTiles.length ? Math.max(...valMaxTiles) : 0;
const valMinScore = valScores.length ? Math.min(...valScores) : 0;
const valMaxScore = valScores.length ? Math.max(...valScores) : 0;
const pctReached1024 = valGames.length
  ? (valGames.filter((g) => g.maxTile >= 1024).length / valGames.length) * 100
  : 0;
const pctReached2048 = valGames.length
  ? (valGames.filter((g) => g.maxTile >= 2048).length / valGames.length) * 100
  : 0;

const zeroIllegalMoves = illegalGames.length === 0;
const runtimeOk = runtimeMs <= MAX_RUNTIME_MS;
const generalizesToVal = valMeanScore >= trainMeanScore * MIN_GENERALIZATION_RATIO;

const compositeScore = Number(valMeanScore.toFixed(2));

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
const iterTag = String(process.env.RSI_ITERATION ?? "0").replace(/[^a-zA-Z0-9_-]/g, "");
const outPayload = {
  iteration: iterTag,
  runtimeMs: Number(runtimeMs.toFixed(2)),
  summary: {
    trainMeanScore: Number(trainMeanScore.toFixed(2)),
    valMeanScore: Number(valMeanScore.toFixed(2)),
    valMedianScore: Number(valMedianScore.toFixed(2)),
    valMaxTile,
    pctReached1024: Number(pctReached1024.toFixed(1)),
    pctReached2048: Number(pctReached2048.toFixed(1)),
  },
  trainGames: trainGames.map(({ finalBoard: _b, ...rest }) => rest),
  valGames: valGames.map(({ finalBoard: _b, ...rest }) => rest),
};
writeFileSync(
  join(outDir, `iter_${iterTag}_games.json`),
  `${JSON.stringify(outPayload, null, 2)}\n`,
  "utf8",
);

const guardrails = [
  {
    name: "zero_illegal_moves",
    passed: zeroIllegalMoves,
    nonCircular: true,
    value: illegalGames.length,
    threshold: "== 0",
    detail: zeroIllegalMoves
      ? "All 20 games returned exclusively legal moves."
      : `${illegalGames.length} game(s) failed with illegal moves: ${illegalGames[0].illegalDetail}`,
  },
  {
    name: "runtime_under_5s",
    passed: runtimeOk,
    nonCircular: true,
    value: Number(runtimeMs.toFixed(2)),
    threshold: `<= ${MAX_RUNTIME_MS}`,
    detail: `Played all 20 games in ${runtimeMs.toFixed(2)} ms.`,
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
if (!zeroIllegalMoves) {
  bottlenecks.push({
    name: "zero_illegal_moves",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: illegalGames.length,
    faultUnits: ["policy.mjs"],
    diagnosis: illegalGames[0].illegalDetail ?? "Policy returned an illegal move.",
    prescription: "Ensure chooseMove always returns an element of legalMoves.",
  });
}
if (!runtimeOk) {
  bottlenecks.push({
    name: "runtime_under_5s",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    impact: Number((runtimeMs - MAX_RUNTIME_MS).toFixed(2)),
    faultUnits: ["policy.mjs"],
    diagnosis: `20 games took ${runtimeMs.toFixed(1)} ms (> ${MAX_RUNTIME_MS} ms budget).`,
    prescription: "Reduce expectimax search depth, add transposition caching, or optimize bitboard/array evaluation.",
  });
}
if (!generalizesToVal) {
  bottlenecks.push({
    name: "generalizes_to_val",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "high",
    impact: Number((trainMeanScore * MIN_GENERALIZATION_RATIO - valMeanScore).toFixed(2)),
    faultUnits: ["policy.mjs"],
    diagnosis: `Validation mean (${valMeanScore.toFixed(1)}) lagged train mean (${trainMeanScore.toFixed(1)}) below 65% threshold.`,
    prescription: "Remove seed-specific branching and use general board-state heuristics (monotonicity, smoothness, empty cells, corner anchor, merge potential).",
  });
}
if (pctReached2048 < 100) {
  bottlenecks.push({
    name: "val_mean_score",
    loopType: "OUTER_LOOP_GENERATION",
    severity: valMeanScore < 5000 ? "high" : "medium",
    impact: Number((100 - pctReached2048).toFixed(1)),
    faultUnits: ["policy.mjs"],
    diagnosis: `valMean=${valMeanScore.toFixed(1)}, maxTile=${valMaxTile}, reached1024=${pctReached1024.toFixed(0)}%, reached2048=${pctReached2048.toFixed(0)}%.`,
    prescription: "Evaluate post-move boards with snake-gradient corner weighting, monotonicity, empty-cell bonus, smoothness, and shallow expectimax within the 5s budget.",
  });
}

const report = {
  compositeScore,
  metrics: {
    train_mean_score: Number(trainMeanScore.toFixed(2)),
    val_mean_score: Number(valMeanScore.toFixed(2)),
    val_median_score: Number(valMedianScore.toFixed(2)),
    val_min_score: valMinScore,
    val_max_score: valMaxScore,
    val_max_tile: valMaxTile,
    pct_reached_1024: Number(pctReached1024.toFixed(1)),
    pct_reached_2048: Number(pctReached2048.toFixed(1)),
    illegal_moves: illegalGames.length,
    runtime_ms: Number(runtimeMs.toFixed(2)),
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `valMean=${valMeanScore.toFixed(2)} (median=${valMedianScore.toFixed(1)}, maxTile=${valMaxTile}, 1024=${pctReached1024.toFixed(0)}%, 2048=${pctReached2048.toFixed(0)}%) trainMean=${trainMeanScore.toFixed(2)} runtime=${runtimeMs.toFixed(1)}ms.`,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
