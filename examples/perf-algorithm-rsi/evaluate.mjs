import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { generateCorpus, generateQueries } from "./corpus.mjs";
import { buildSearchEngine } from "./search_engine.mjs";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE ? dirname(process.env.RSI_WORKSPACE) : EXAMPLE_DIR;

const DEFAULTS = {
  strategy: "linear_scan",
  timed_rounds: 3,
};

function loadJson(filePath, fallback) {
  if (!filePath || !existsSync(filePath)) return fallback;
  return JSON.parse(readFileSync(filePath, "utf8"));
}

function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1));
  return sorted[idx];
}

function arraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

const rawEnvelope = loadJson(process.env.RSI_CANDIDATE_CONFIG, {});
const rawCfg = rawEnvelope.params ?? rawEnvelope;
const strategy = String(rawCfg.strategy ?? DEFAULTS.strategy);
const timedRounds = Math.max(1, Number(rawCfg.timed_rounds ?? DEFAULTS.timed_rounds));

const records = generateCorpus();
const queries = generateQueries();

// Compute brute-force ground truth once and measure linear reference query latency.
const truthEngine = buildSearchEngine(records, "linear_scan");
const groundTruth = new Array(queries.length);
const refStart = performance.now();
for (let i = 0; i < queries.length; i += 1) {
  groundTruth[i] = truthEngine.search(queries[i].text);
}
const refQueryMs = performance.now() - refStart;

// Build and benchmark candidate strategy.
const buildStart = performance.now();
const engine = buildSearchEngine(records, strategy);
const buildMs = performance.now() - buildStart;

// Warmup pass
const candidateResults = new Array(queries.length);
for (let i = 0; i < queries.length; i += 1) {
  candidateResults[i] = engine.search(queries[i].text);
}

// Check exact match against ground truth.
const mismatchedIds = [];
for (let i = 0; i < queries.length; i += 1) {
  if (!arraysEqual(candidateResults[i], groundTruth[i])) {
    mismatchedIds.push(queries[i].id);
  }
}

// Timed rounds
const queryLatencies = [];
let totalQueryMs = 0;
for (let r = 0; r < timedRounds; r += 1) {
  for (let i = 0; i < queries.length; i += 1) {
    const t0 = performance.now();
    const res = engine.search(queries[i].text);
    const dt = performance.now() - t0;
    queryLatencies.push(dt);
    totalQueryMs += dt;
    if (res.length === -1) throw new Error("unreachable");
  }
}

queryLatencies.sort((a, b) => a - b);
const avgRoundMs = totalQueryMs / timedRounds;
const p50Ms = percentile(queryLatencies, 50);
const p95Ms = percentile(queryLatencies, 95);
const totalQueries = queries.length * timedRounds;
const qps = totalQueryMs > 0 ? (totalQueries / totalQueryMs) * 1000 : 0;
const speedupVsLinear = avgRoundMs > 0 ? refQueryMs / avgRoundMs : 1;
const exactMatchPct = ((queries.length - mismatchedIds.length) / queries.length) * 100;

// Throughput score rewards real measured speedup (log-scaled across 1x..1024x: 1x -> 0, 32x -> 30, 256x -> 48, 1024x -> 60).
const speedScore = Math.min(60, Math.max(0, Math.log2(Math.max(1, speedupVsLinear)) * 6));
const buildOverheadPenalty = Math.min(5, buildMs / 200);
const compositeScore = Number(
  Math.max(0, Math.min(100, exactMatchPct * 0.4 + speedScore - buildOverheadPenalty)).toFixed(2),
);

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
const reportPath = join(outDir, "benchmark_report.json");
writeFileSync(
  reportPath,
  `${JSON.stringify(
    {
      strategy,
      recordCount: records.length,
      queryCount: queries.length,
      timedRounds,
      buildMs: Number(buildMs.toFixed(3)),
      refLinearQueryMs: Number(refQueryMs.toFixed(3)),
      avgRoundMs: Number(avgRoundMs.toFixed(3)),
      p50Ms: Number(p50Ms.toFixed(4)),
      p95Ms: Number(p95Ms.toFixed(4)),
      qps: Number(qps.toFixed(1)),
      speedupVsLinear: Number(speedupVsLinear.toFixed(2)),
      exactMatchPct: Number(exactMatchPct.toFixed(2)),
      mismatchedQueries: mismatchedIds.length,
      mismatchedQueryIds: mismatchedIds.slice(0, 20),
    },
    null,
    2,
  )}\n`,
  "utf8",
);

const guardrails = [
  {
    name: "exact_match_100pct",
    passed: mismatchedIds.length === 0,
    nonCircular: true,
    measured: mismatchedIds.length,
    threshold: "== 0",
    detail:
      mismatchedIds.length === 0
        ? "All 60 queries matched brute-force ground truth exactly."
        : `${mismatchedIds.length}/${queries.length} queries diverged from brute-force ground truth.`,
  },
];

const bottlenecks = [];
if (mismatchedIds.length > 0) {
  bottlenecks.push({
    metric: "exact_match_100pct",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    headroom: Number((100 - exactMatchPct).toFixed(2)),
    diagnosis: `Strategy "${strategy}" diverged from exact ground truth on ${mismatchedIds.length}/${queries.length} queries.`,
    prescription: "Replace lossy prefix matching with exact normalized or inverted token indexing.",
    faultUnits: mismatchedIds.slice(0, 12),
  });
}
if (speedupVsLinear < 8 && strategy !== "inverted_token_index") {
  bottlenecks.push({
    metric: "qps",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    headroom: Number((60 - speedScore).toFixed(2)),
    diagnosis: `Strategy "${strategy}" achieved ${speedupVsLinear.toFixed(2)}x vs linear scan (${qps.toFixed(1)} QPS).`,
    prescription: 'Switch strategy to "inverted_token_index" with posting-list intersection.',
    faultUnits: ["search_engine.mjs"],
  });
}

const report = {
  compositeScore,
  metrics: {
    exact_match_pct: Number(exactMatchPct.toFixed(2)),
    speedup_vs_linear: Number(speedupVsLinear.toFixed(2)),
    qps: Number(qps.toFixed(1)),
    p50_ms: Number(p50Ms.toFixed(4)),
    p95_ms: Number(p95Ms.toFixed(4)),
    build_ms: Number(buildMs.toFixed(3)),
    mismatched_queries: mismatchedIds.length,
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `strategy=${strategy} speedup=${speedupVsLinear.toFixed(2)}x p50=${p50Ms.toFixed(4)}ms p95=${p95Ms.toFixed(4)}ms qps=${qps.toFixed(1)} exact=${exactMatchPct.toFixed(2)}% (${mismatchedIds.length} mismatches).`,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
