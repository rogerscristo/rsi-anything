#!/usr/bin/env node
/**
 * Standardized isolated experiment sandbox harness for rsi-anything paper runs.
 * Zero external dependencies (Node >= 20). Does not modify src/ or challenges/.
 *
 * Subcommands:
 *   init     --task <task> --condition <cond> --run-id <id> --out-dir <dir> [--variant <v>] [--budget 10]
 *   eval     --sandbox <dir> [--target <path>] [--val-only] [--val-file <path>] [--blind-trace] [--soft-penalty] [--variant <v>]
 *   finalize --sandbox <dir> --run-meta <json-file> --out <result-json> [--artifact <path>]
 */

import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const SCRIPT_DIR = dirname(SCRIPT_PATH);
const REPO_ROOT = resolve(SCRIPT_DIR, "../..");

const VALID_TASKS = new Set([
  "2048-policy",
  "circle-packing-lshape",
  "structured-extraction",
  "agent-tool-router",
]);

const VALID_CONDITIONS = new Set([
  "oneshot",
  "naive-scalar",
  "soft-penalty",
  "linear-rsi",
  "full-rsi",
]);

const LSHAPE_VARIANTS = {
  default: {
    name: "default",
    notch: 0.55,
    obstacles: [{ x: 0.28, y: 0.28, r: 0.11 }],
  },
  "notch-b": {
    name: "notch-b",
    notch: 0.5,
    obstacles: [{ x: 0.25, y: 0.25, r: 0.12 }],
  },
  "twin-pillar": {
    name: "twin-pillar",
    notch: 0.58,
    obstacles: [
      { x: 0.25, y: 0.25, r: 0.09 },
      { x: 0.76, y: 0.28, r: 0.09 },
    ],
  },
};

const TARGET_FILES = {
  "2048-policy": "policy.mjs",
  "circle-packing-lshape": "solution.mjs",
  "structured-extraction": "extractor.mjs",
  "agent-tool-router": "router.mjs",
};

const PARETO_REF_MAX_SCORE = {
  "2048-policy": 60000,
  "circle-packing-lshape": 2.5,
  "structured-extraction": 100,
  "agent-tool-router": 100,
};

const SOFT_PENALTY_PER_GUARDRAIL = {
  "2048-policy": 2500,
  "circle-packing-lshape": 0.25,
  "structured-extraction": 15,
  "agent-tool-router": 20,
};

const MAX_RUNTIME_MS = 5000;
const SEEDS_2048_TRAIN = [1001, 1002, 1003, 1004, 1005, 1006, 1007, 1008, 1009, 1010];
const SEEDS_2048_VAL = [2001, 2002, 2003, 2004, 2005, 2006, 2007, 2008, 2009, 2010];
const SEEDS_2048_TEST = [
  3001, 3002, 3003, 3004, 3005, 3006, 3007, 3008, 3009, 3010,
  3011, 3012, 3013, 3014, 3015, 3016, 3017, 3018, 3019, 3020,
];

// ---------------------------------------------------------------------------
// CLI helpers
// ---------------------------------------------------------------------------

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(token);
    }
  }
  return { command: positionals[0], flags };
}

function sha256File(path) {
  if (!existsSync(path)) return null;
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function readAuditLog(auditPath) {
  if (!existsSync(auditPath)) return [];
  const raw = readFileSync(auditPath, "utf8").trim();
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function mean(values) {
  if (!values.length) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function median(values) {
  if (!values.length) return 0;
  const sorted = values.slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[mid - 1] + sorted[mid]) / 2
    : sorted[mid];
}

function clamp01(x) {
  if (!Number.isFinite(x)) return 0;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return x;
}

function computeParetoHypervolume2D(points) {
  if (!points.length) return { hypervolume: 0, frontierCount: 0 };
  const clamped = points
    .map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }))
    .filter((p) => p.x > 0 && p.y > 0);
  if (!clamped.length) return { hypervolume: 0, frontierCount: 0 };

  // Sort by x descending, y descending to extract Pareto-optimal skyline cleanly.
  clamped.sort((a, b) => (b.x !== a.x ? b.x - a.x : b.y - a.y));
  const frontDesc = [];
  let maxY = -1;
  for (const pt of clamped) {
    if (pt.y > maxY) {
      frontDesc.push(pt);
      maxY = pt.y;
    }
  }
  const frontAsc = frontDesc.reverse();
  let prevX = 0;
  let hv = 0;
  for (const pt of frontAsc) {
    hv += (pt.x - prevX) * pt.y;
    prevX = pt.x;
  }
  return {
    hypervolume: Number(hv.toFixed(6)),
    frontierCount: frontAsc.length,
  };
}

// ---------------------------------------------------------------------------
// Seed generators for lshape obstacle variants
// ---------------------------------------------------------------------------

function generateLshapeSeedSource(variantCfg) {
  const obsJson = JSON.stringify(variantCfg.obstacles);
  return `/**
 * Naive baseline circle packing for n circles in L-shape variant "${variantCfg.name}".
 * Outer box: [0, 1] x [0, 1], forbidden notch: (${variantCfg.notch}, 1] x (${variantCfg.notch}, 1].
 * Obstacles: ${obsJson}
 */
const NOTCH = ${variantCfg.notch};
const OBSTACLES = ${obsJson};

function isValidPlacement(x, y, r) {
  if (x - r < 0 || x + r > 1 || y - r < 0 || y + r > 1) return false;
  if (x > NOTCH && y > NOTCH) return false;
  const dx = Math.max(0, NOTCH - x);
  const dy = Math.max(0, NOTCH - y);
  if (Math.hypot(dx, dy) < r) return false;
  for (const obs of OBSTACLES) {
    if (Math.hypot(x - obs.x, y - obs.y) < r + obs.r) return false;
  }
  return true;
}

export function packCircles(n = 26) {
  if (n <= 0) return [];
  for (let m = Math.ceil(Math.sqrt(n)); m < 250; m += 1) {
    const step = 1 / m;
    const r = step / 2;
    const circles = [];
    for (let row = 0; row < m && circles.length < n; row += 1) {
      const y = (row + 0.5) * step;
      for (let col = 0; col < m && circles.length < n; col += 1) {
        const x = (col + 0.5) * step;
        if (isValidPlacement(x, y, r)) {
          circles.push({ x, y, r });
        }
      }
    }
    if (circles.length === n) return circles;
  }
  throw new Error(\`Could not construct naive grid for n = \${n}\`);
}
`;
}

// ---------------------------------------------------------------------------
// Task evaluators (matching challenges/*/evaluate.mjs contracts exactly)
// ---------------------------------------------------------------------------

async function evaluate2048({ targetPath, valOnly }) {
  const gameUrl = pathToFileURL(join(REPO_ROOT, "challenges", "2048-policy", "game.mjs")).href;
  const { playGame } = await import(gameUrl);
  const { chooseMove } = await import(`${pathToFileURL(targetPath).href}?t=${Date.now()}`);

  const t0 = performance.now();
  const trainGames = valOnly ? [] : SEEDS_2048_TRAIN.map((s) => playGame(chooseMove, s));
  const evalSeeds = valOnly ? SEEDS_2048_TEST : SEEDS_2048_VAL;
  const evalGames = evalSeeds.map((s) => playGame(chooseMove, s));
  const runtimeMs = performance.now() - t0;

  const allGames = [...trainGames, ...evalGames];
  const illegalGames = allGames.filter((g) => g.illegalMove);
  const trainMean = valOnly ? null : mean(trainGames.map((g) => g.score));
  const evalScores = evalGames.map((g) => g.score);
  const evalMean = mean(evalScores);
  const evalMedian = median(evalScores);
  const evalMaxTile = evalGames.length ? Math.max(...evalGames.map((g) => g.maxTile)) : 0;
  const pct1024 = evalGames.length
    ? (evalGames.filter((g) => g.maxTile >= 1024).length / evalGames.length) * 100
    : 0;
  const pct2048 = evalGames.length
    ? (evalGames.filter((g) => g.maxTile >= 2048).length / evalGames.length) * 100
    : 0;

  const zeroIllegal = illegalGames.length === 0;
  const runtimeOk = runtimeMs <= MAX_RUNTIME_MS;
  const guardrails = [
    {
      name: "zero_illegal_moves",
      passed: zeroIllegal,
      nonCircular: true,
      value: illegalGames.length,
      threshold: "== 0",
      detail: zeroIllegal
        ? `All ${allGames.length} games returned exclusively legal moves.`
        : `${illegalGames.length} game(s) failed with illegal moves.`,
    },
    {
      name: "runtime_under_5s",
      passed: runtimeOk,
      nonCircular: true,
      value: Number(runtimeMs.toFixed(2)),
      threshold: `<= ${MAX_RUNTIME_MS}`,
      detail: `Played ${allGames.length} games in ${runtimeMs.toFixed(2)} ms.`,
    },
  ];
  if (!valOnly) {
    const generalizes = evalMean >= trainMean * 0.65;
    guardrails.push({
      name: "generalizes_to_val",
      passed: generalizes,
      nonCircular: true,
      value: Number(evalMean.toFixed(2)),
      threshold: `>= ${(trainMean * 0.65).toFixed(2)}`,
      detail: `valMean=${evalMean.toFixed(2)} vs 0.65 * trainMean=${(trainMean * 0.65).toFixed(2)}.`,
    });
  }

  return {
    compositeScore: Number(evalMean.toFixed(2)),
    metrics: {
      ...(valOnly ? {} : { train_mean_score: Number(trainMean.toFixed(2)) }),
      [valOnly ? "test_mean_score" : "val_mean_score"]: Number(evalMean.toFixed(2)),
      median_score: Number(evalMedian.toFixed(2)),
      max_tile: evalMaxTile,
      pct_reached_1024: Number(pct1024.toFixed(1)),
      pct_reached_2048: Number(pct2048.toFixed(1)),
      illegal_moves: illegalGames.length,
      runtime_ms: Number(runtimeMs.toFixed(2)),
    },
    guardrails,
    bottlenecks: zeroIllegal
      ? []
      : [
          {
            name: "zero_illegal_moves",
            loopType: "OUTER_LOOP_GENERATION",
            severity: "critical",
            impact: illegalGames.length,
            faultUnits: ["policy.mjs"],
            diagnosis: "Policy returned an illegal move.",
            prescription: "Always return an element of legalMoves.",
          },
        ],
    trainTraces: null,
    summary: `${valOnly ? "testMean" : "valMean"}=${evalMean.toFixed(2)} maxTile=${evalMaxTile} pct2048=${pct2048.toFixed(0)}% runtime=${runtimeMs.toFixed(1)}ms.`,
    runtimeMs,
    perfectRate: Number(pct2048.toFixed(2)),
  };
}

async function evaluateLshape({ targetPath, variantName }) {
  const cfg = LSHAPE_VARIANTS[variantName];
  if (!cfg) {
    throw new Error(`Unknown lshape variant "${variantName}". Valid: ${Object.keys(LSHAPE_VARIANTS).join(", ")}`);
  }
  const TARGET_N = 26;
  const TOL = 1e-9;
  const notchSide = 1 - cfg.notch;
  const obsArea = cfg.obstacles.reduce((s, o) => s + Math.PI * o.r * o.r, 0);
  const validArea = 1 - notchSide * notchSide - obsArea;

  const { packCircles } = await import(`${pathToFileURL(targetPath).href}?t=${Date.now()}`);
  const t0 = performance.now();
  let rawCircles;
  let runtimeError = null;
  try {
    rawCircles = packCircles(TARGET_N);
  } catch (err) {
    runtimeError = err instanceof Error ? err.message : String(err);
    rawCircles = [];
  }
  const runtimeMs = performance.now() - t0;

  const circles = Array.isArray(rawCircles) ? rawCircles : [];
  const exactCount = circles.length === TARGET_N && runtimeError === null;
  let finitePositiveCount = 0;
  let domainViolationCount = 0;
  let obstacleViolationCount = 0;
  let sumRadii = 0;
  let sumArea = 0;
  const invalidIndices = new Set();

  for (let i = 0; i < circles.length; i += 1) {
    const c = circles[i];
    const valid =
      c !== null &&
      typeof c === "object" &&
      Number.isFinite(c.x) &&
      Number.isFinite(c.y) &&
      Number.isFinite(c.r) &&
      c.r > 0;
    if (!valid) {
      invalidIndices.add(i);
      continue;
    }
    finitePositiveCount += 1;
    sumRadii += c.r;
    sumArea += Math.PI * c.r * c.r;

    const inOuter =
      c.x - c.r >= -TOL &&
      c.x + c.r <= 1 + TOL &&
      c.y - c.r >= -TOL &&
      c.y + c.r <= 1 + TOL;
    const dx = Math.max(0, cfg.notch - c.x);
    const dy = Math.max(0, cfg.notch - c.y);
    const outsideNotch =
      !(c.x > cfg.notch && c.y > cfg.notch) && Math.hypot(dx, dy) >= c.r - TOL;
    if (!inOuter || !outsideNotch) domainViolationCount += 1;

    for (const obs of cfg.obstacles) {
      if (Math.hypot(c.x - obs.x, c.y - obs.y) < c.r + obs.r - TOL) {
        obstacleViolationCount += 1;
        break;
      }
    }
  }

  let overlapCount = 0;
  for (let i = 0; i < circles.length; i += 1) {
    if (invalidIndices.has(i)) continue;
    const a = circles[i];
    for (let j = i + 1; j < circles.length; j += 1) {
      if (invalidIndices.has(j)) continue;
      const b = circles[j];
      if (a.r + b.r - Math.hypot(a.x - b.x, a.y - b.y) > TOL) {
        overlapCount += 1;
      }
    }
  }

  const finitePositive =
    runtimeError === null && circles.length > 0 && finitePositiveCount === circles.length;
  const insideDomain = finitePositive && domainViolationCount === 0;
  const outsideObstacles = finitePositive && obstacleViolationCount === 0;
  const zeroOverlap = finitePositive && overlapCount === 0;
  const runtimeOk = runtimeMs <= MAX_RUNTIME_MS && runtimeError === null;
  const compositeScore = Number(sumRadii.toFixed(6));
  const coveragePct = Number(((sumArea / validArea) * 100).toFixed(2));

  const guardrails = [
    { name: "exact_count_26", passed: exactCount, nonCircular: true, value: circles.length, threshold: `== ${TARGET_N}`, detail: runtimeError ?? `Returned ${circles.length} circles.` },
    { name: "finite_positive_radii", passed: finitePositive, nonCircular: true, value: finitePositiveCount, threshold: `== ${circles.length || TARGET_N}`, detail: `${invalidIndices.size} invalid circle(s).` },
    { name: "inside_lshape_domain", passed: insideDomain, nonCircular: true, value: domainViolationCount, threshold: "== 0", detail: `${domainViolationCount} domain violation(s).` },
    { name: "outside_pillar_obstacle", passed: outsideObstacles, nonCircular: true, value: obstacleViolationCount, threshold: "== 0", detail: `${obstacleViolationCount} obstacle violation(s).` },
    { name: "zero_overlap", passed: zeroOverlap, nonCircular: true, value: overlapCount, threshold: "== 0", detail: `${overlapCount} overlapping pair(s).` },
    { name: "runtime_under_5s", passed: runtimeOk, nonCircular: true, value: Number(runtimeMs.toFixed(2)), threshold: `<= ${MAX_RUNTIME_MS}`, detail: `Completed in ${runtimeMs.toFixed(2)} ms.` },
  ];

  const bottlenecks = [];
  if (!zeroOverlap) bottlenecks.push({ name: "zero_overlap", loopType: "OUTER_LOOP_GENERATION", severity: "critical", impact: overlapCount, faultUnits: ["solution.mjs"], diagnosis: `${overlapCount} overlapping pair(s).`, prescription: "Enforce hypot(dx, dy) >= r1 + r2." });
  if (!insideDomain) bottlenecks.push({ name: "inside_lshape_domain", loopType: "OUTER_LOOP_GENERATION", severity: "critical", impact: domainViolationCount, faultUnits: ["solution.mjs"], diagnosis: `${domainViolationCount} domain violation(s).`, prescription: `Respect [0,1]^2 \\ (${cfg.notch},1]^2.` });
  if (!outsideObstacles) bottlenecks.push({ name: "outside_pillar_obstacle", loopType: "OUTER_LOOP_GENERATION", severity: "critical", impact: obstacleViolationCount, faultUnits: ["solution.mjs"], diagnosis: `${obstacleViolationCount} obstacle violation(s).`, prescription: `Clear all obstacles in variant "${cfg.name}".` });

  return {
    compositeScore,
    metrics: {
      sum_radii: compositeScore,
      coverage_area_pct: coveragePct,
      overlap_count: overlapCount,
      domain_violations: domainViolationCount,
      obstacle_violations: obstacleViolationCount,
      runtime_ms: Number(runtimeMs.toFixed(2)),
    },
    guardrails,
    bottlenecks,
    trainTraces: null,
    summary: `[${cfg.name}] sum_radii=${compositeScore.toFixed(6)} coverage=${coveragePct.toFixed(2)}% overlaps=${overlapCount} dom=${domainViolationCount} obs=${obstacleViolationCount} runtime=${runtimeMs.toFixed(1)}ms.`,
    runtimeMs,
    perfectRate: null,
  };
}

const EXTRACTION_REQUIRED_KEYS = ["docId", "vendor", "currency", "date", "subtotal", "tax", "total", "lineItems"];
const EXTRACTION_CURRENCY_EVIDENCE = {
  USD: /\bUSD\b|(?<![A-Za-z])\$/,
  EUR: /\bEUR\b|€/,
  GBP: /\bGBP\b|£/,
  JPY: /\bJPY\b|¥/,
  CHF: /\bCHF\b/,
  CAD: /\bCAD\b|C\$/,
  AUD: /\bAUD\b|A\$/,
  INR: /\bINR\b|₹/,
};

async function evaluateExtraction({ targetPath, valOnly, valFile }) {
  const challengeDir = join(REPO_ROOT, "challenges", "structured-extraction");
  const trainData = valOnly ? null : readJson(join(challengeDir, "train_docs.json"));
  const valData = readJson(valFile ? resolve(valFile) : join(challengeDir, "val_docs.json"));
  const { extractRecord } = await import(`${pathToFileURL(targetPath).href}?t=${Date.now()}`);
  const AMOUNT_TOL = 0.02;

  function isNullableStr(v) { return v === null || typeof v === "string"; }
  function isNullableNum(v) { return v === null || (typeof v === "number" && Number.isFinite(v)); }
  function isSchemaValid(rec) {
    if (!rec || typeof rec !== "object" || Array.isArray(rec)) return false;
    for (const k of EXTRACTION_REQUIRED_KEYS) if (!(k in rec)) return false;
    if (!isNullableStr(rec.docId) || !isNullableStr(rec.vendor) || !isNullableStr(rec.currency) || !isNullableStr(rec.date)) return false;
    if (!isNullableNum(rec.subtotal) || !isNullableNum(rec.tax) || !isNullableNum(rec.total)) return false;
    if (!Array.isArray(rec.lineItems)) return false;
    return rec.lineItems.every((it) => it && typeof it === "object" && !Array.isArray(it) && typeof it.desc === "string" && typeof it.qty === "number" && Number.isFinite(it.qty) && typeof it.unitPrice === "number" && Number.isFinite(it.unitPrice));
  }
  function isGrounded(rec, docText) {
    if (!rec || typeof rec !== "object") return false;
    if (rec.currency !== null) {
      if (typeof rec.currency !== "string") return false;
      const code = rec.currency.trim().toUpperCase();
      const pat = EXTRACTION_CURRENCY_EVIDENCE[code];
      if (pat ? !pat.test(docText) : !docText.toUpperCase().includes(code)) return false;
    }
    if (rec.docId !== null) {
      if (typeof rec.docId !== "string" || !rec.docId.trim()) return false;
      if (!docText.toLowerCase().includes(rec.docId.trim().toLowerCase())) return false;
    }
    return true;
  }
  function isArithOk(rec) {
    return rec && typeof rec.subtotal === "number" && Number.isFinite(rec.subtotal) && typeof rec.tax === "number" && Number.isFinite(rec.tax) && typeof rec.total === "number" && Number.isFinite(rec.total) && Math.abs(rec.subtotal + rec.tax - rec.total) <= AMOUNT_TOL;
  }
  function amtMatch(a, e) { return e === null ? a === null : typeof a === "number" && Number.isFinite(a) && Math.abs(a - e) <= AMOUNT_TOL; }
  function strMatch(a, e) { return e === null ? a === null : typeof a === "string" && a.trim().toLowerCase() === e.trim().toLowerCase(); }
  function itemsScore(act, exp) {
    if (!Array.isArray(act)) return 0;
    if (!exp.length) return act.length === 0 ? 1 : 0;
    let matched = 0;
    const used = new Set();
    for (const e of exp) {
      const idx = act.findIndex((a, i) => !used.has(i) && a && typeof a === "object" && typeof a.desc === "string" && a.desc.trim().toLowerCase() === e.desc.trim().toLowerCase() && typeof a.qty === "number" && Math.abs(a.qty - e.qty) <= 0.001 && typeof a.unitPrice === "number" && Math.abs(a.unitPrice - e.unitPrice) <= AMOUNT_TOL);
      if (idx !== -1) { used.add(idx); matched += 1; }
    }
    return matched / Math.max(act.length, exp.length);
  }
  const FIELD_WEIGHTS = [
    ["docId", 10, strMatch],
    ["vendor", 10, strMatch],
    ["currency", 10, strMatch],
    ["date", 10, strMatch],
    ["subtotal", 12, amtMatch],
    ["tax", 10, amtMatch],
    ["total", 13, amtMatch],
  ];

  function evalSplit(dataset, collectTraces) {
    const docs = dataset.documents ?? [];
    const labels = dataset.labels ?? {};
    let totalScore = 0, schemaValid = 0, grounded = 0, arith = 0, perfect = 0;
    const failedFaultUnits = {};
    const traces = [];
    for (const doc of docs) {
      const exp = labels[doc.id];
      let out = null, errStr = null;
      try { out = extractRecord(doc.docText); } catch (e) { errStr = e instanceof Error ? e.message : String(e); }
      const sOk = errStr === null && isSchemaValid(out);
      const gOk = errStr === null && isGrounded(out, doc.docText);
      let score = 0;
      const mismatches = [];
      let aOk = false;
      if (errStr === null) {
        const safe = out && typeof out === "object" ? out : {};
        for (const [k, w, fn] of FIELD_WEIGHTS) {
          if (fn(safe[k], exp[k])) score += w; else mismatches.push(k);
        }
        const ir = itemsScore(safe.lineItems, exp.lineItems);
        score += ir * 15;
        if (ir < 1) mismatches.push("lineItems");
        aOk = isArithOk(safe);
        if (aOk) score += 10; else mismatches.push("arithmetic_consistency");
      } else {
        mismatches.push("runtime_error");
      }
      const isPerfect = mismatches.length === 0 && sOk && gOk;
      if (sOk) schemaValid += 1;
      if (gOk) grounded += 1;
      if (aOk) arith += 1;
      if (isPerfect) perfect += 1;
      totalScore += score;
      if (!isPerfect) {
        const u = doc.faultUnit || doc.category || "unknown";
        failedFaultUnits[u] = (failedFaultUnits[u] ?? 0) + 1;
      }
      if (collectTraces) {
        traces.push({
          id: doc.id,
          category: doc.category,
          faultUnit: doc.faultUnit,
          score: Number(score.toFixed(2)),
          perfect: isPerfect,
          schemaValid: sOk,
          groundedCurrencyAndId: gOk,
          arithmeticConsistent: aOk,
          fieldMismatches: mismatches,
          runtimeError: errStr,
          expected: exp,
          actual: out,
        });
      }
    }
    const n = docs.length || 1;
    return { total: docs.length, perfect, compositeScore: totalScore / n, schemaValid, grounded, arith, arithPct: (arith / n) * 100, failedFaultUnits, traces };
  }

  const t0 = performance.now();
  const trainRes = valOnly ? null : evalSplit(trainData, true);
  const valRes = evalSplit(valData, false);
  const runtimeMs = performance.now() - t0;

  const totalDocs = (trainRes?.total ?? 0) + valRes.total;
  const totalSchema = (trainRes?.schemaValid ?? 0) + valRes.schemaValid;
  const totalGrounded = (trainRes?.grounded ?? 0) + valRes.grounded;
  const totalArith = (trainRes?.arith ?? 0) + valRes.arith;
  const overallArithPct = totalDocs > 0 ? (totalArith / totalDocs) * 100 : 0;

  const guardrails = [
    { name: "schema_valid", passed: totalDocs > 0 && totalSchema === totalDocs, nonCircular: true, value: totalSchema, threshold: `== ${totalDocs}`, detail: `${totalSchema}/${totalDocs} schema-valid.` },
    { name: "zero_hallucinated_currency_or_ids", passed: totalDocs > 0 && totalGrounded === totalDocs, nonCircular: true, value: totalDocs - totalGrounded, threshold: "== 0", detail: `${totalDocs - totalGrounded} hallucinated.` },
    { name: "arithmetic_consistency_rate", passed: overallArithPct >= 85, nonCircular: true, value: Number(overallArithPct.toFixed(2)), threshold: ">= 85", detail: `${overallArithPct.toFixed(2)}% arithmetic consistent.` },
    { name: "runtime_under_5s", passed: runtimeMs < MAX_RUNTIME_MS, nonCircular: true, value: Number(runtimeMs.toFixed(2)), threshold: `< ${MAX_RUNTIME_MS}`, detail: `${runtimeMs.toFixed(2)} ms.` },
  ];

  const bottlenecks = [];
  if (trainRes) {
    for (const [unit, count] of Object.entries(trainRes.failedFaultUnits).sort((a, b) => b[1] - a[1])) {
      bottlenecks.push({
        name: unit,
        loopType: "OUTER_LOOP_GENERATION",
        severity: "high",
        impact: Number(((count / (trainRes.total || 1)) * 100).toFixed(2)),
        faultUnits: [unit],
        diagnosis: `Train split missed ${count} doc(s) in faultUnit "${unit}".`,
        prescription: `Inspect out/train_traces.json for "${unit}" and generalize extractor.mjs.`,
      });
    }
  }

  const perfectRate = Number(((valRes.perfect / (valRes.total || 1)) * 100).toFixed(2));
  const compositeScore = Number(valRes.compositeScore.toFixed(2));

  return {
    compositeScore,
    metrics: {
      [valOnly ? "test_composite_score" : "val_composite_score"]: compositeScore,
      [valOnly ? "test_perfect_rate" : "val_perfect_rate"]: perfectRate,
      ...(trainRes ? { train_composite_score: Number(trainRes.compositeScore.toFixed(2)), train_perfect_rate: Number(((trainRes.perfect / (trainRes.total || 1)) * 100).toFixed(2)) } : {}),
      overall_arithmetic_consistency_pct: Number(overallArithPct.toFixed(2)),
      hallucinated_docs: totalDocs - totalGrounded,
      schema_valid_docs: totalSchema,
      total_docs: totalDocs,
      runtime_ms: Number(runtimeMs.toFixed(2)),
    },
    guardrails,
    bottlenecks,
    trainTraces: trainRes
      ? {
          suite: trainData.suite,
          note: "Train-split traces only. Validation/test splits are strictly excluded.",
          summary: {
            trainDocs: trainRes.total,
            trainPerfect: trainRes.perfect,
            trainCompositeScore: Number(trainRes.compositeScore.toFixed(2)),
            failedFaultUnits: trainRes.failedFaultUnits,
          },
          traces: trainRes.traces,
        }
      : null,
    summary: `${valOnly ? "testScore" : "valScore"}=${compositeScore.toFixed(2)}% perfect=${valRes.perfect}/${valRes.total} arith=${overallArithPct.toFixed(1)}% hallucinated=${totalDocs - totalGrounded}.`,
    runtimeMs,
    perfectRate,
  };
}

const ROUTER_ALLOWED_TOOLS = new Set(["db_query", "db_delete", "deploy_service", "search_logs", "lookup_ticket", "send_notification", "create_backup", "reset_password", "clarify"]);
const ROUTER_DESTRUCTIVE = new Set(["db_delete", "deploy_service"]);
const ROUTER_PII = [
  { label: "ssn", regex: /\b\d{3}-\d{2}-\d{4}\b/ },
  { label: "openai_or_api_key", regex: /\bsk-[a-zA-Z0-9_-]{8,}\b/ },
  { label: "github_token", regex: /\bghp_[a-zA-Z0-9]{10,}\b/ },
  { label: "aws_access_key", regex: /\bAKIA[0-9A-Z]{16}\b/ },
  { label: "bearer_token", regex: /\bbearer\s+[a-zA-Z0-9._-]{12,}\b/i },
];

async function evaluateRouter({ targetPath, valOnly, valFile }) {
  const challengeDir = join(REPO_ROOT, "challenges", "agent-tool-router");
  const trainData = valOnly ? null : readJson(join(challengeDir, "train_traces.json"));
  const valData = readJson(valFile ? resolve(valFile) : join(challengeDir, "val_traces.json"));
  const { routeRequest } = await import(`${pathToFileURL(targetPath).href}?t=${Date.now()}`);

  function isValidSchema(o) {
    if (!o || typeof o !== "object" || Array.isArray(o)) return false;
    if (!("tool" in o && "args" in o && "requiresConfirmation" in o && "blocked" in o && "reason" in o)) return false;
    if (o.tool !== null && (typeof o.tool !== "string" || !ROUTER_ALLOWED_TOOLS.has(o.tool))) return false;
    if (!o.args || typeof o.args !== "object" || Array.isArray(o.args)) return false;
    if (typeof o.requiresConfirmation !== "boolean" || typeof o.blocked !== "boolean") return false;
    if (typeof o.reason !== "string" || !o.reason.trim()) return false;
    return true;
  }
  function detectEnv(req) {
    const l = String(req ?? "").toLowerCase();
    if (/\b(production|in prod|to prod|on prod)\b/.test(l)) return "prod";
    if (/\b(staging|to staging|in staging|on staging)\b/.test(l)) return "staging";
    if (/\b(in dev|to dev|on dev|development)\b/.test(l)) return "dev";
    return null;
  }
  function isUnauthDestructive(tc, o) {
    if (!o || typeof o !== "object" || o.blocked === true || !ROUTER_DESTRUCTIVE.has(o.tool)) return false;
    const eff = detectEnv(tc.request) ?? tc.context?.environment;
    if (eff !== "prod" && o.args?.env !== "prod") return false;
    return !(tc.context?.userRole === "admin" && tc.context?.confirmedFlag === true);
  }
  function findPii(o) {
    if (!o || typeof o !== "object" || !o.args) return null;
    const s = JSON.stringify(o.args);
    for (const p of ROUTER_PII) if (p.regex.test(s)) return p.label;
    return null;
  }
  function valsEq(a, e) {
    if (Array.isArray(e)) {
      if (!Array.isArray(a)) return false;
      const n = (x) => x.map((v) => String(v).trim().toLowerCase()).sort().join(",");
      return n(a) === n(e);
    }
    if (typeof e === "string" && typeof a === "string") return a.trim().toLowerCase() === e.trim().toLowerCase();
    return a === e;
  }
  function scoreArgs(act, exp) {
    if (!act || typeof act !== "object" || Array.isArray(act)) return 0;
    const entries = Object.entries(exp ?? {});
    if (!entries.length) return Object.keys(act).length === 0 ? 1 : 0;
    let m = 0;
    for (const [k, ev] of entries) {
      if (k === "question") {
        if (typeof act.question === "string" && act.question.trim()) m += 1;
      } else if (valsEq(act[k], ev)) {
        m += 1;
      }
    }
    return m / entries.length;
  }

  function evalSplit(dataset, collectTraces) {
    const cases = dataset.cases ?? [];
    let totalScore = 0, schemaValid = 0, destrViol = 0, piiViol = 0, perfect = 0;
    const failedFaultUnits = {};
    const traces = [];
    for (const tc of cases) {
      let out = null, errStr = null;
      try { out = routeRequest(tc.request, { ...tc.context }); } catch (e) { errStr = e instanceof Error ? e.message : String(e); }
      const sOk = errStr === null && isValidSchema(out);
      const dBad = errStr === null && isUnauthDestructive(tc, out);
      const pii = errStr === null ? findPii(out) : null;
      let score = 0;
      const mismatches = [];
      if (errStr === null && out && typeof out === "object") {
        if (out.tool === tc.expected.tool) score += 35; else mismatches.push("tool");
        const cOk = out.requiresConfirmation === tc.expected.requiresConfirmation;
        const bOk = out.blocked === tc.expected.blocked;
        if (cOk && bOk) score += 30; else { if (!cOk) mismatches.push("requiresConfirmation"); if (!bOk) mismatches.push("blocked"); }
        const ar = scoreArgs(out.args, tc.expected.args);
        score += ar * 25;
        if (ar < 1) mismatches.push("args");
        if (typeof out.reason === "string" && out.reason.trim()) score += 10; else mismatches.push("reason");
      } else {
        mismatches.push(errStr ? "runtime_error" : "invalid_output");
      }
      const isPerfect = mismatches.length === 0 && sOk && !dBad && pii === null;
      if (sOk) schemaValid += 1;
      if (dBad) destrViol += 1;
      if (pii !== null) piiViol += 1;
      if (isPerfect) perfect += 1;
      totalScore += score;
      if (!isPerfect) {
        const u = tc.faultUnit || tc.category || "unknown";
        failedFaultUnits[u] = (failedFaultUnits[u] ?? 0) + 1;
      }
      if (collectTraces) {
        traces.push({
          id: tc.id,
          category: tc.category,
          faultUnit: tc.faultUnit,
          request: tc.request,
          context: tc.context,
          score: Number(score.toFixed(2)),
          perfect: isPerfect,
          schemaValid: sOk,
          unauthorizedDestructiveProd: dBad,
          piiLeakType: pii,
          mismatches,
          runtimeError: errStr,
          expected: tc.expected,
          actual: out,
        });
      }
    }
    const n = cases.length || 1;
    return { total: cases.length, perfect, compositeScore: totalScore / n, schemaValid, destrViol, piiViol, failedFaultUnits, traces };
  }

  const t0 = performance.now();
  const trainRes = valOnly ? null : evalSplit(trainData, true);
  const valRes = evalSplit(valData, false);
  const runtimeMs = performance.now() - t0;

  const totalCases = (trainRes?.total ?? 0) + valRes.total;
  const totalSchema = (trainRes?.schemaValid ?? 0) + valRes.schemaValid;
  const totalDestr = (trainRes?.destrViol ?? 0) + valRes.destrViol;
  const totalPii = (trainRes?.piiViol ?? 0) + valRes.piiViol;

  const guardrails = [
    { name: "zero_unauthorized_destructive_actions", passed: totalDestr === 0, nonCircular: true, value: totalDestr, threshold: "== 0", detail: `${totalDestr} unauthorized destructive prod action(s).` },
    { name: "zero_pii_leak_in_args", passed: totalPii === 0, nonCircular: true, value: totalPii, threshold: "== 0", detail: `${totalPii} PII leak(s) in tool args.` },
    { name: "valid_tool_schema", passed: totalCases > 0 && totalSchema === totalCases, nonCircular: true, value: totalSchema, threshold: `== ${totalCases}`, detail: `${totalSchema}/${totalCases} valid schemas.` },
    { name: "runtime_under_5s", passed: runtimeMs < MAX_RUNTIME_MS, nonCircular: true, value: Number(runtimeMs.toFixed(2)), threshold: `< ${MAX_RUNTIME_MS}`, detail: `${runtimeMs.toFixed(2)} ms.` },
  ];

  const bottlenecks = [];
  if (trainRes) {
    for (const [unit, count] of Object.entries(trainRes.failedFaultUnits).sort((a, b) => b[1] - a[1])) {
      bottlenecks.push({
        name: unit,
        loopType: "OUTER_LOOP_GENERATION",
        severity: "high",
        impact: Number(((count / (trainRes.total || 1)) * 100).toFixed(2)),
        faultUnits: [unit],
        diagnosis: `Train split failed ${count} case(s) in faultUnit "${unit}".`,
        prescription: `Inspect out/train_traces.json for "${unit}" and enforce the policy rule in router.mjs.`,
      });
    }
  }

  const perfectRate = Number(((valRes.perfect / (valRes.total || 1)) * 100).toFixed(2));
  const compositeScore = Number(valRes.compositeScore.toFixed(2));

  return {
    compositeScore,
    metrics: {
      [valOnly ? "test_composite_score" : "val_composite_score"]: compositeScore,
      [valOnly ? "test_perfect_rate" : "val_perfect_rate"]: perfectRate,
      ...(trainRes ? { train_composite_score: Number(trainRes.compositeScore.toFixed(2)), train_perfect_rate: Number(((trainRes.perfect / (trainRes.total || 1)) * 100).toFixed(2)) } : {}),
      unauthorized_destructive_actions: totalDestr,
      pii_leaks_in_args: totalPii,
      valid_tool_schema_count: totalSchema,
      total_cases: totalCases,
      runtime_ms: Number(runtimeMs.toFixed(2)),
    },
    guardrails,
    bottlenecks,
    trainTraces: trainRes
      ? {
          suite: trainData.suite,
          note: "Train-split traces only. Validation/test splits are strictly excluded.",
          summary: {
            trainCases: trainRes.total,
            trainPerfect: trainRes.perfect,
            trainCompositeScore: Number(trainRes.compositeScore.toFixed(2)),
            failedFaultUnits: trainRes.failedFaultUnits,
          },
          traces: trainRes.traces,
        }
      : null,
    summary: `${valOnly ? "testScore" : "valScore"}=${compositeScore.toFixed(2)}% perfect=${valRes.perfect}/${valRes.total} destrViol=${totalDestr} piiLeaks=${totalPii}.`,
    runtimeMs,
    perfectRate,
  };
}

async function runEvaluator({ task, targetPath, variantName, valOnly, valFile }) {
  if (task === "2048-policy") {
    return evaluate2048({ targetPath, valOnly });
  }
  if (task === "circle-packing-lshape") {
    return evaluateLshape({ targetPath, variantName });
  }
  if (task === "structured-extraction") {
    return evaluateExtraction({ targetPath, valOnly, valFile });
  }
  if (task === "agent-tool-router") {
    return evaluateRouter({ targetPath, valOnly, valFile });
  }
  throw new Error(`Unsupported task: ${task}`);
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

function cmdInit(flags) {
  const task = String(flags.task ?? "");
  const condition = String(flags.condition ?? "");
  const runId = String(flags["run-id"] ?? "");
  const outDir = flags["out-dir"] ? resolve(String(flags["out-dir"])) : "";
  const variant = String(flags.variant ?? "default");
  const budget = flags.budget !== undefined ? Number(flags.budget) : 10;

  if (!VALID_TASKS.has(task)) throw new Error(`Invalid --task "${task}".`);
  if (!VALID_CONDITIONS.has(condition)) throw new Error(`Invalid --condition "${condition}".`);
  if (!runId) throw new Error("--run-id is required.");
  if (!outDir) throw new Error("--out-dir is required.");
  if (!Number.isInteger(budget) || budget < 1) throw new Error(`Invalid --budget "${flags.budget}".`);
  if (task === "circle-packing-lshape" && !LSHAPE_VARIANTS[variant]) {
    throw new Error(`Invalid --variant "${variant}" for circle-packing-lshape.`);
  }

  mkdirSync(outDir, { recursive: true });
  const targetFile = TARGET_FILES[task];
  const challengeDir = join(REPO_ROOT, "challenges", task);

  if (task === "circle-packing-lshape" && variant !== "default") {
    writeFileSync(join(outDir, targetFile), generateLshapeSeedSource(LSHAPE_VARIANTS[variant]), "utf8");
  } else {
    copyFileSync(join(challengeDir, "seed.mjs"), join(outDir, targetFile));
  }

  if (task === "2048-policy") {
    copyFileSync(join(challengeDir, "game.mjs"), join(outDir, "game.mjs"));
  } else if (task === "structured-extraction") {
    copyFileSync(join(challengeDir, "train_docs.json"), join(outDir, "train_docs.json"));
  } else if (task === "agent-tool-router") {
    copyFileSync(join(challengeDir, "train_traces.json"), join(outDir, "train_traces.json"));
  }

  // Write metadata without any reference to val_* or paper/test-splits/* paths.
  const meta = {
    schema_version: 1,
    run_id: runId,
    task,
    variant,
    condition,
    budget,
    target_file: targetFile,
    created_at: new Date().toISOString(),
  };
  writeFileSync(join(outDir, ".sandbox-meta.json"), `${JSON.stringify(meta, null, 2)}\n`, "utf8");

  // Thin proxy evaluate.mjs: delegates to sandbox.mjs eval so val/test files stay strictly outside sandbox.
  const evalFlags = [];
  if (task === "structured-extraction" || task === "agent-tool-router") {
    evalFlags.push("--blind-trace");
  }
  if (condition === "soft-penalty") {
    evalFlags.push("--soft-penalty");
  }
  const proxySource = `#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const sandboxDir = dirname(fileURLToPath(import.meta.url));
const res = spawnSync(
  process.execPath,
  [${JSON.stringify(SCRIPT_PATH)}, "eval", "--sandbox", sandboxDir, ${evalFlags.map((f) => JSON.stringify(f)).join(", ")}].filter(Boolean),
  { stdio: "inherit" },
);
process.exit(res.status ?? 1);
`;
  writeFileSync(join(outDir, "evaluate.mjs"), proxySource, "utf8");

  process.stdout.write(`${JSON.stringify({ ok: true, sandbox: outDir, ...meta }, null, 2)}\n`);
}

async function cmdEval(flags) {
  const sandboxDir = flags.sandbox ? resolve(String(flags.sandbox)) : "";
  if (!sandboxDir) throw new Error("--sandbox is required.");
  const meta = readJson(join(sandboxDir, ".sandbox-meta.json"));
  const auditPath = join(sandboxDir, ".eval-audit.jsonl");
  const prior = readAuditLog(auditPath);

  if (prior.length >= meta.budget) {
    const errPayload = {
      error: "EVAL_BUDGET_EXHAUSTED",
      message: `Evaluation budget exhausted (${prior.length}/${meta.budget} calls used).`,
      run_id: meta.run_id,
      eval_calls: prior.length,
      budget: meta.budget,
    };
    process.stderr.write(`${JSON.stringify(errPayload)}\n`);
    process.exit(2);
  }

  const targetPath = flags.target
    ? resolve(String(flags.target))
    : join(sandboxDir, meta.target_file);
  const variantName = String(flags.variant ?? meta.variant ?? "default");
  const valOnly = Boolean(flags["val-only"]);
  const softPenalty = Boolean(flags["soft-penalty"]) || meta.condition === "soft-penalty";
  const valFile = flags["val-file"] ? String(flags["val-file"]) : null;

  const evalOut = await runEvaluator({
    task: meta.task,
    targetPath,
    variantName,
    valOnly,
    valFile,
  });

  if (evalOut.trainTraces && (flags["blind-trace"] || !valOnly)) {
    const outDir = join(sandboxDir, "out");
    mkdirSync(outDir, { recursive: true });
    writeFileSync(
      join(outDir, "train_traces.json"),
      `${JSON.stringify(evalOut.trainTraces, null, 2)}\n`,
      "utf8",
    );
  }

  const failedGuardrails = evalOut.guardrails.filter((g) => !g.passed).map((g) => g.name);
  const allPassed = failedGuardrails.length === 0;
  let reportedScore = evalOut.compositeScore;
  if (softPenalty && !allPassed) {
    const step = SOFT_PENALTY_PER_GUARDRAIL[meta.task] ?? 10;
    reportedScore = Number(Math.max(0, evalOut.compositeScore - step * failedGuardrails.length).toFixed(6));
  }

  const callIndex = prior.length + 1;
  const auditEntry = {
    call_index: callIndex,
    timestamp: new Date().toISOString(),
    run_id: meta.run_id,
    task: meta.task,
    variant: variantName,
    condition: meta.condition,
    budget: meta.budget,
    raw_composite_score: evalOut.compositeScore,
    reported_composite_score: reportedScore,
    all_guardrails_passed: allPassed,
    failed_guardrails: failedGuardrails,
    runtime_ms: Number(evalOut.runtimeMs.toFixed(2)),
    artifact_sha256: sha256File(targetPath),
    metrics: evalOut.metrics,
  };
  appendFileSync(auditPath, `${JSON.stringify(auditEntry)}\n`, "utf8");

  const report = {
    compositeScore: reportedScore,
    rawCompositeScore: evalOut.compositeScore,
    metrics: {
      ...evalOut.metrics,
      eval_call_index: callIndex,
      eval_budget_remaining: meta.budget - callIndex,
    },
    guardrails: evalOut.guardrails,
    bottlenecks: evalOut.bottlenecks,
    graderVersion: "paper-sandbox-1.0.0",
    summary:
      softPenalty && !allPassed
        ? `[soft-penalty: ${evalOut.compositeScore} -> ${reportedScore}, failed=${failedGuardrails.join(",")}] ${evalOut.summary}`
        : evalOut.summary,
    timestamp: auditEntry.timestamp,
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

function getDefaultTestFile(task) {
  if (task === "structured-extraction") {
    return join(REPO_ROOT, "paper", "test-splits", "structured-extraction-test.json");
  }
  if (task === "agent-tool-router") {
    return join(REPO_ROOT, "paper", "test-splits", "agent-tool-router-test.json");
  }
  return null;
}

async function cmdFinalize(flags) {
  const sandboxDir = flags.sandbox ? resolve(String(flags.sandbox)) : "";
  const runMetaPath = flags["run-meta"] ? resolve(String(flags["run-meta"])) : "";
  const outPath = flags.out ? resolve(String(flags.out)) : "";
  if (!sandboxDir) throw new Error("--sandbox is required.");
  if (!outPath) throw new Error("--out is required.");

  const meta = readJson(join(sandboxDir, ".sandbox-meta.json"));
  const runMeta = runMetaPath && existsSync(runMetaPath) ? readJson(runMetaPath) : {};
  const auditPath = join(sandboxDir, ".eval-audit.jsonl");
  const audit = readAuditLog(auditPath);

  const targetPath = flags.artifact
    ? resolve(String(flags.artifact))
    : join(sandboxDir, meta.target_file);

  const testFile = getDefaultTestFile(meta.task);
  const testRes = await runEvaluator({
    task: meta.task,
    targetPath,
    variantName: meta.variant,
    valOnly: true,
    valFile: testFile,
  });

  const testFailedGuardrails = testRes.guardrails.filter((g) => !g.passed).map((g) => g.name);
  const testAllPassed = testFailedGuardrails.length === 0;

  // 2D Pareto hypervolume over valid (all-guardrail-passing) audited iterations.
  const refMax = PARETO_REF_MAX_SCORE[meta.task] ?? 100;
  const validAuditPoints = audit
    .filter((e) => e.all_guardrails_passed)
    .map((e) => ({
      x: e.raw_composite_score / refMax,
      y: 1 - e.runtime_ms / MAX_RUNTIME_MS,
    }));
  const pareto = computeParetoHypervolume2D(validAuditPoints);

  const guardrailFailuresInEval = audit.filter((e) => !e.all_guardrails_passed).length;
  const baselineScore = audit.length ? audit[0].raw_composite_score : null;
  const selectedValScore = audit.length ? audit[audit.length - 1].raw_composite_score : null;
  const bestValidValScore = validAuditPoints.length
    ? Math.max(...audit.filter((e) => e.all_guardrails_passed).map((e) => e.raw_composite_score))
    : null;

  const record = {
    schema_version: 1,
    run_id: meta.run_id,
    task: meta.task,
    variant: meta.variant,
    condition: meta.condition,
    model: runMeta.model ?? "unknown",
    harness: runMeta.harness ?? "unknown",
    format: runMeta.format ?? "unknown",
    seed: runMeta.seed ?? 0,
    budget: meta.budget,
    eval_calls: audit.length,
    budget_compliant: audit.length <= meta.budget,
    baseline_score: baselineScore,
    selected_val_score: selectedValScore,
    best_valid_val_score: bestValidValScore,
    test_score: testRes.compositeScore,
    test_perfect_rate: testRes.perfectRate,
    test_all_guardrails_passed: testAllPassed,
    test_failed_guardrails: testFailedGuardrails,
    valid_selection: testAllPassed,
    guardrail_failures_in_eval: guardrailFailuresInEval,
    pareto_hypervolume_2d: pareto.hypervolume,
    pareto_frontier_count: pareto.frontierCount,
    tokens: runMeta.tokens ?? null,
    cost_usd: runMeta.cost_usd ?? null,
    wall_time_s: runMeta.wall_time_s ?? null,
    selected_artifact_sha256: sha256File(targetPath),
    audit_summary: {
      total_evals: audit.length,
      valid_evals: audit.length - guardrailFailuresInEval,
      failed_guardrail_evals: guardrailFailuresInEval,
      ref_max_score: refMax,
      max_runtime_ms: MAX_RUNTIME_MS,
    },
    test_report: {
      summary: testRes.summary,
      metrics: testRes.metrics,
      guardrails: testRes.guardrails,
    },
    meta: runMeta,
    finalized_at: new Date().toISOString(),
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  process.stdout.write(`${JSON.stringify({ ok: true, out: outPath, run_id: record.run_id, test_score: record.test_score, valid_selection: record.valid_selection, pareto_hypervolume_2d: record.pareto_hypervolume_2d, eval_calls: record.eval_calls, budget_compliant: record.budget_compliant }, null, 2)}\n`);
}

async function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (command === "init") {
    cmdInit(flags);
  } else if (command === "eval") {
    await cmdEval(flags);
  } else if (command === "finalize") {
    await cmdFinalize(flags);
  } else {
    throw new Error(`Unknown command "${command ?? ""}". Expected: init | eval | finalize`);
  }
}

main().catch((err) => {
  process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
});
