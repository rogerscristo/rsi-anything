import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { evaluateTour, generateInstance } from "./generator.mjs";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const TRAIN_SEEDS = [1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010];
const VAL_SEEDS = [2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010];
const MAX_RUNTIME_MS = 5000;
const SCORE_NUMERATOR = 10000;

const solverPath = join(CHALLENGE_DIR, "solver.mjs");
const { solveTsptw } = await import(
  `${pathToFileURL(solverPath).href}?t=${Date.now()}`
);

function mean(values) {
  if (values.length === 0) return 0;
  return values.reduce((sum, v) => sum + v, 0) / values.length;
}

function runSplit(seeds) {
  const results = [];
  for (const seed of seeds) {
    const instance = generateInstance(seed);
    let tour;
    let runtimeError = null;
    const s0 = performance.now();
    try {
      tour = solveTsptw(instance);
    } catch (err) {
      runtimeError = err instanceof Error ? err.message : String(err);
      tour = [];
    }
    const ms = performance.now() - s0;
    const evalRes = evaluateTour(instance, tour);
    results.push({
      seed,
      instance,
      tour: Array.isArray(tour) ? tour.slice() : [],
      runtimeMs: Number(ms.toFixed(2)),
      runtimeError,
      ...evalRes,
    });
  }
  return results;
}

const t0 = performance.now();
const trainResults = runSplit(TRAIN_SEEDS);
const valResults = runSplit(VAL_SEEDS);
const runtimeMs = performance.now() - t0;

const allResults = [...trainResults, ...valResults];
const invalidTours = allResults.filter((r) => !r.validTour || r.runtimeError !== null);
const totalMissedWindows = allResults.reduce((sum, r) => sum + r.missedWindows, 0);

const trainDistances = trainResults.map((r) => r.distance);
const valDistances = valResults.map((r) => r.distance);
const valMakespans = valResults.map((r) => r.makespan);

const meanTrainDistance = mean(trainDistances);
const meanValDistance = mean(valDistances);
const meanValMakespan = mean(valMakespans);
const trainFeasiblePct =
  (trainResults.filter((r) => r.validTour && r.feasible).length / trainResults.length) * 100;
const valFeasiblePct =
  (valResults.filter((r) => r.validTour && r.feasible).length / valResults.length) * 100;

const validTourGuardrail = invalidTours.length === 0;
const zeroMissedGuardrail = validTourGuardrail && totalMissedWindows === 0;
const runtimeOk = runtimeMs <= MAX_RUNTIME_MS;
const allPassed = validTourGuardrail && zeroMissedGuardrail && runtimeOk;

const compositeScore =
  meanValDistance > 0 ? Number((SCORE_NUMERATOR / meanValDistance).toFixed(4)) : 0;

function escapeXml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderRouteSvg(trainSample) {
  const width = 680;
  const height = 700;
  const pad = 60;
  const boxSize = 560;
  const topOffset = 115;

  const toX = (x) => pad + (x / 100) * boxSize;
  const toY = (y) => topOffset + (1 - y / 100) * boxSize;

  const { nodes } = trainSample.instance;
  const { legs } = trainSample;

  const gridLines = [];
  for (let k = 0; k <= 10; k += 1) {
    const pos = k * 10;
    const gx = toX(pos).toFixed(1);
    const gy = toY(pos).toFixed(1);
    const major = k % 5 === 0;
    const stroke = major ? "#334155" : "#1e293b";
    gridLines.push(
      `<line x1="${gx}" y1="${topOffset}" x2="${gx}" y2="${topOffset + boxSize}" stroke="${stroke}" stroke-width="${major ? "1.2" : "0.7"}"/>`,
    );
    gridLines.push(
      `<line x1="${pad}" y1="${gy}" x2="${pad + boxSize}" y2="${gy}" stroke="${stroke}" stroke-width="${major ? "1.2" : "0.7"}"/>`,
    );
  }

  const edgeMarkup = legs.map((leg) => {
    const a = nodes[leg.from];
    const b = nodes[leg.to];
    const color = leg.missed ? "#ef4444" : leg.wait > 0 ? "#fbbf24" : "#22d3ee";
    const dash = leg.missed ? ' stroke-dasharray="6 4"' : "";
    return `<line x1="${toX(a.x).toFixed(2)}" y1="${toY(a.y).toFixed(2)}" x2="${toX(b.x).toFixed(2)}" y2="${toY(b.y).toFixed(2)}" stroke="${color}" stroke-width="${leg.missed ? "2.4" : "1.8"}" opacity="0.88"${dash}/>`;
  });

  const visitIdx = new Map();
  trainSample.tour.forEach((cid, idx) => visitIdx.set(cid, idx + 1));

  const nodeMarkup = nodes.map((n) => {
    const cx = toX(n.x);
    const cy = toY(n.y);
    if (n.id === 0) {
      return `<g>
        <rect x="${(cx - 8).toFixed(1)}" y="${(cy - 8).toFixed(1)}" width="16" height="16" rx="3" fill="#34d399" stroke="#0f172a" stroke-width="2"/>
        <text x="${(cx + 12).toFixed(1)}" y="${(cy + 4).toFixed(1)}" fill="#a7f3d0" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700">DEPOT</text>
      </g>`;
    }
    const leg = legs.find((l) => l.to === n.id);
    const missed = leg?.missed;
    const waited = (leg?.wait ?? 0) > 0;
    const fill = missed ? "#ef4444" : waited ? "#fbbf24" : "#38bdf8";
    const orderLabel = visitIdx.get(n.id) ?? "?";
    return `<g>
      <circle cx="${cx.toFixed(1)}" cy="${cy.toFixed(1)}" r="8" fill="#0f172a" stroke="${fill}" stroke-width="2"/>
      <text x="${cx.toFixed(1)}" y="${(cy + 3.5).toFixed(1)}" fill="#f8fafc" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9" text-anchor="middle">${orderLabel}</text>
      <text x="${(cx + 11).toFixed(1)}" y="${(cy - 6).toFixed(1)}" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="8.5">#${n.id} [${n.earliest},${n.latest}]</text>
    </g>`;
  });

  const statusColor = trainSample.feasible && trainSample.validTour ? "#34d399" : "#f87171";
  const statusText = trainSample.feasible && trainSample.validTour
    ? "FEASIBLE"
    : `INVALID (${trainSample.missedWindows} missed)`;
  const iter = process.env.RSI_ITERATION ?? "0";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <rect width="${width}" height="${height}" fill="#0b1120"/>
  <text x="${pad}" y="40" fill="#f8fafc" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="22" font-weight="700">TSPTW Route (Train Seed ${trainSample.seed})</text>
  <text x="${width - pad}" y="40" fill="${statusColor}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" font-weight="700" text-anchor="end">${escapeXml(statusText)}</text>
  <text x="${pad}" y="68" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13">seed_dist = <tspan fill="#22d3ee" font-weight="700">${trainSample.distance.toFixed(2)}</tspan>  |  wait = <tspan fill="#fbbf24" font-weight="700">${trainSample.totalWait.toFixed(1)}</tspan>  |  makespan = ${trainSample.makespan.toFixed(1)}  |  iter ${escapeXml(iter)}</text>
  <text x="${pad}" y="92" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12">efficiency = ${compositeScore.toFixed(4)}  |  mean_val_dist = ${meanValDistance.toFixed(2)}  |  cyan=direct  amber=wait  red=late</text>
  <rect x="${pad}" y="${topOffset}" width="${boxSize}" height="${boxSize}" fill="#0f172a" stroke="#475569" stroke-width="2"/>
  ${gridLines.join("\n  ")}
  ${edgeMarkup.join("\n  ")}
  ${nodeMarkup.join("\n  ")}
</svg>
`;
}

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });

// Write ONLY train traces — never leak held-out validation tours or distances.
const trainTraces = {
  iteration: String(process.env.RSI_ITERATION ?? "0"),
  split: "train",
  seeds: TRAIN_SEEDS,
  meanTrainDistance: Number(meanTrainDistance.toFixed(4)),
  trainFeasiblePct: Number(trainFeasiblePct.toFixed(1)),
  traces: trainResults.map((r) => ({
    seed: r.seed,
    validTour: r.validTour,
    feasible: r.feasible,
    distance: Number(r.distance.toFixed(3)),
    makespan: Number(r.makespan.toFixed(3)),
    totalWait: Number(r.totalWait.toFixed(3)),
    missedWindows: r.missedWindows,
    runtimeMs: r.runtimeMs,
    tour: r.tour,
  })),
};
writeFileSync(
  join(outDir, "train_traces.json"),
  `${JSON.stringify(trainTraces, null, 2)}\n`,
  "utf8",
);
writeFileSync(
  join(outDir, "latest_route.svg"),
  renderRouteSvg(trainResults[0]),
  "utf8",
);

const guardrails = [
  {
    name: "valid_tour",
    passed: validTourGuardrail,
    nonCircular: true,
    value: invalidTours.length,
    threshold: "== 0",
    detail: validTourGuardrail
      ? "All 20 instances returned permutations visiting customers 1..18 exactly once."
      : `${invalidTours.length} instance(s) returned invalid tours (${invalidTours[0].runtimeError ?? invalidTours[0].detail}).`,
  },
  {
    name: "zero_missed_windows",
    passed: zeroMissedGuardrail,
    nonCircular: true,
    value: totalMissedWindows,
    threshold: "== 0",
    detail: zeroMissedGuardrail
      ? "All 20 train and validation tours met every time window."
      : `${totalMissedWindows} missed time window violation(s) across train/val instances.`,
  },
  {
    name: "runtime_under_5s",
    passed: runtimeOk,
    nonCircular: true,
    value: Number(runtimeMs.toFixed(2)),
    threshold: `<= ${MAX_RUNTIME_MS}`,
    detail: `Solved and verified all 20 instances in ${runtimeMs.toFixed(2)} ms.`,
  },
];

const bottlenecks = [];
if (!validTourGuardrail) {
  bottlenecks.push({
    name: "valid_tour",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: invalidTours.length,
    faultUnits: ["solver.mjs"],
    diagnosis: `${invalidTours.length} tour(s) failed permutation validation.`,
    prescription: "Ensure solveTsptw returns an array containing each customer ID 1..instance.numCustomers exactly once.",
  });
}
if (validTourGuardrail && !zeroMissedGuardrail) {
  bottlenecks.push({
    name: "zero_missed_windows",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: totalMissedWindows,
    faultUnits: ["solver.mjs"],
    diagnosis: `${totalMissedWindows} time window deadline(s) missed across the 20 instances.`,
    prescription: "Enforce time-window feasibility during insertion/local search using forward time-slack checks or penalized simulated annealing.",
  });
}
if (allPassed && meanValDistance > 550) {
  bottlenecks.push({
    name: "mean_val_distance",
    loopType: "OUTER_LOOP_GENERATION",
    severity: meanValDistance > 800 ? "high" : "medium",
    impact: Number((meanValDistance - 550).toFixed(2)),
    faultUnits: ["solver.mjs"],
    diagnosis: `mean_val_distance=${meanValDistance.toFixed(2)} (efficiency=${compositeScore.toFixed(4)}) has substantial room to cut travel distance while keeping zero missed windows.`,
    prescription: "Combine cheapest feasible insertion with time-window-aware 2-opt/Or-opt, relocate moves, simulated annealing, or ALNS/LNS.",
  });
}

const report = {
  compositeScore,
  metrics: {
    efficiency_score: compositeScore,
    mean_val_distance: Number(meanValDistance.toFixed(3)),
    mean_train_distance: Number(meanTrainDistance.toFixed(3)),
    mean_val_makespan: Number(meanValMakespan.toFixed(3)),
    val_feasible_pct: Number(valFeasiblePct.toFixed(1)),
    train_feasible_pct: Number(trainFeasiblePct.toFixed(1)),
    total_missed_windows: totalMissedWindows,
    invalid_tours: invalidTours.length,
    runtime_ms: Number(runtimeMs.toFixed(2)),
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `efficiency=${compositeScore.toFixed(4)} meanValDist=${meanValDistance.toFixed(2)} meanTrainDist=${meanTrainDistance.toFixed(2)} valFeas=${valFeasiblePct.toFixed(0)}% missed=${totalMissedWindows} runtime=${runtimeMs.toFixed(1)}ms.`,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
