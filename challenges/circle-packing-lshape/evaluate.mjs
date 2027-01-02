import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

function parseBoolFlag(args, flag, envVar) {
  for (const arg of args) {
    if (arg === flag) return true;
    if (arg.startsWith(`${flag}=`)) {
      const value = arg.slice(flag.length + 1).toLowerCase();
      return value === "1" || value === "true";
    }
  }
  return process.env[envVar] === "1";
}

function parseValueFlag(args, flag, envVar) {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === flag) {
      if (i + 1 >= args.length) {
        throw new Error(`Missing value for CLI flag ${flag}`);
      }
      return args[i + 1];
    }
    if (arg.startsWith(`${flag}=`)) {
      const value = arg.slice(flag.length + 1);
      if (value.length === 0) {
        throw new Error(`Missing value for CLI flag ${flag}`);
      }
      return value;
    }
  }
  const envVal = process.env[envVar];
  return envVal && envVal.length > 0 ? envVal : null;
}

const VARIANTS = {
  default: {
    name: "default",
    targetN: 26,
    notchX: 0.55,
    notchY: 0.55,
    obstacles: [{ x: 0.28, y: 0.28, r: 0.11 }],
  },
  "notch-b": {
    name: "notch-b",
    targetN: 26,
    notchX: 0.48,
    notchY: 0.52,
    obstacles: [{ x: 0.24, y: 0.3, r: 0.12 }],
  },
  "twin-pillar": {
    name: "twin-pillar",
    targetN: 26,
    notchX: 0.58,
    notchY: 0.58,
    obstacles: [
      { x: 0.24, y: 0.26, r: 0.09 },
      { x: 0.74, y: 0.28, r: 0.08 },
    ],
  },
};

const CLI_ARGS = process.argv.slice(2);
const OPTIONS = {
  targetFile: parseValueFlag(CLI_ARGS, "--target", "RSI_TARGET_FILE"),
  variant: parseValueFlag(CLI_ARGS, "--variant", "RSI_VARIANT") ?? "default",
  softPenalty: parseBoolFlag(CLI_ARGS, "--soft-penalty", "RSI_SOFT_PENALTY"),
  heldoutTest: parseBoolFlag(CLI_ARGS, "--heldout-test", "RSI_HELDOUT_TEST"),
};

const VARIANT = VARIANTS[OPTIONS.variant];
if (!VARIANT) {
  throw new Error(
    `Unknown variant "${OPTIONS.variant}". Valid variants: ${Object.keys(VARIANTS).join(", ")}`,
  );
}

const TARGET_N = VARIANT.targetN;
const TOL = 1e-9;
const MAX_RUNTIME_MS = 5000;
const MAX_HELDOUT_RUNTIME_MS = 15000;

const NOTCH_X = VARIANT.notchX;
const NOTCH_Y = VARIANT.notchY;
const OBSTACLES = VARIANT.obstacles;
const NOTCH_W = 1 - NOTCH_X;
const NOTCH_H = 1 - NOTCH_Y;
const OBSTACLES_AREA = OBSTACLES.reduce((sum, o) => sum + Math.PI * o.r * o.r, 0);
const VALID_AREA = 1 - NOTCH_W * NOTCH_H - OBSTACLES_AREA;
// Unreachable Cauchy-Schwarz 100%-area upper bound (no published SOTA exists).
const AREA_UPPER_BOUND = Math.sqrt((TARGET_N * VALID_AREA) / Math.PI);

const NOTCH_DESC = `(${NOTCH_X}, 1] x (${NOTCH_Y}, 1]`;
const NOTCH_LABEL =
  NOTCH_X === NOTCH_Y
    ? `(${NOTCH_X}, 1]²`
    : `(${NOTCH_X}, 1]×(${NOTCH_Y}, 1]`;
const OBSTACLES_DESC = OBSTACLES.map((o) => `(${o.x}, ${o.y}), r=${o.r}`).join(
  "; ",
);

const solutionPath = OPTIONS.targetFile
  ? resolve(OPTIONS.targetFile)
  : join(CHALLENGE_DIR, "solution.mjs");
const { packCircles } = await import(
  `${pathToFileURL(solutionPath).href}?t=${Date.now()}`
);

function shiftObstacle(obs, notchX, notchY) {
  let x = Math.min(1 - obs.r, Math.max(obs.r, Number((obs.x + 0.02).toFixed(6))));
  let y = Math.min(1 - obs.r, Math.max(obs.r, Number((obs.y - 0.015).toFixed(6))));
  if (x > notchX - obs.r && y > notchY - obs.r) {
    if (obs.x <= notchX - obs.r) x = Number((notchX - obs.r).toFixed(6));
    else if (obs.y <= notchY - obs.r) y = Number((notchY - obs.r).toFixed(6));
  }
  return { x, y, r: obs.r };
}

function evaluateInstance(instanceName, targetN, cfg) {
  const { notchX, notchY, obstacles } = cfg;
  const obstaclesArea = obstacles.reduce((sum, o) => sum + Math.PI * o.r * o.r, 0);
  const validArea = 1 - (1 - notchX) * (1 - notchY) - obstaclesArea;

  const t0 = performance.now();
  let rawCircles;
  let runtimeError = null;
  try {
    rawCircles = packCircles(targetN, {
      name: cfg.name,
      targetN,
      notchX,
      notchY,
      obstacles: obstacles.map((o) => ({ ...o })),
    });
  } catch (err) {
    runtimeError = err instanceof Error ? err.message : String(err);
    rawCircles = [];
  }
  const runtimeMs = performance.now() - t0;

  const circles = Array.isArray(rawCircles) ? rawCircles : [];
  const exactCount = circles.length === targetN && runtimeError === null;

  let finitePositiveCount = 0;
  let domainViolationCount = 0;
  let obstacleViolationCount = 0;
  const invalidIndices = new Set();
  const domainViolationIndices = new Set();
  const obstacleViolationIndices = new Set();
  let sumRadii = 0;
  let sumArea = 0;
  let minRadius = Number.POSITIVE_INFINITY;
  let maxRadius = 0;
  let totalDomainPenalty = 0;
  let totalObstaclePenalty = 0;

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
    if (c.r < minRadius) minRadius = c.r;
    if (c.r > maxRadius) maxRadius = c.r;

    const boxOverflow =
      Math.max(0, c.r - c.x) +
      Math.max(0, c.x + c.r - 1) +
      Math.max(0, c.r - c.y) +
      Math.max(0, c.y + c.r - 1);
    const inOuterBox =
      c.x - c.r >= -TOL &&
      c.x + c.r <= 1 + TOL &&
      c.y - c.r >= -TOL &&
      c.y + c.r <= 1 + TOL;
    const dx = Math.max(0, notchX - c.x);
    const dy = Math.max(0, notchY - c.y);
    const insideNotchCenter = c.x > notchX && c.y > notchY;
    const notchDist = Math.hypot(dx, dy);
    const outsideNotch = !insideNotchCenter && notchDist >= c.r - TOL;

    if (!inOuterBox || !outsideNotch) {
      domainViolationCount += 1;
      domainViolationIndices.add(i);
      const notchOverflow = insideNotchCenter
        ? c.r + Math.min(c.x - notchX, c.y - notchY)
        : Math.max(0, c.r - notchDist);
      totalDomainPenalty += boxOverflow + notchOverflow;
    }

    let obsHit = false;
    for (const obs of obstacles) {
      const obsDist = Math.hypot(c.x - obs.x, c.y - obs.y);
      const obsOverlap = c.r + obs.r - obsDist;
      if (obsOverlap > TOL) {
        obsHit = true;
        totalObstaclePenalty += obsOverlap;
      }
    }
    if (obsHit) {
      obstacleViolationCount += 1;
      obstacleViolationIndices.add(i);
    }
  }

  const finitePositiveRadii =
    runtimeError === null &&
    circles.length > 0 &&
    finitePositiveCount === circles.length;

  const overlappingPairs = [];
  const overlapIndices = new Set();
  let worstOverlap = 0;
  let totalOverlapPenalty = 0;

  for (let i = 0; i < circles.length; i += 1) {
    if (invalidIndices.has(i)) continue;
    const a = circles[i];
    for (let j = i + 1; j < circles.length; j += 1) {
      if (invalidIndices.has(j)) continue;
      const b = circles[j];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const minDist = a.r + b.r;
      const overlap = minDist - dist;
      if (overlap > TOL) {
        overlappingPairs.push({ i, j, overlap });
        overlapIndices.add(i);
        overlapIndices.add(j);
        totalOverlapPenalty += overlap;
        if (overlap > worstOverlap) worstOverlap = overlap;
      }
    }
  }

  const insideLshapeDomain = finitePositiveRadii && domainViolationCount === 0;
  const outsidePillarObstacle =
    finitePositiveRadii && obstacleViolationCount === 0;
  const zeroOverlap = finitePositiveRadii && overlappingPairs.length === 0;
  const runtimeOk = runtimeMs <= MAX_RUNTIME_MS && runtimeError === null;
  const rawSumRadii = Number(sumRadii.toFixed(6));
  const normalizedScore = Number(((sumRadii * 26) / targetN).toFixed(6));
  const coverageAreaPct = Number(((sumArea / validArea) * 100).toFixed(2));
  const failedGuardrails = [];
  if (!exactCount) failedGuardrails.push("exact_count");
  if (!finitePositiveRadii) failedGuardrails.push("finite_positive_radii");
  if (!insideLshapeDomain) failedGuardrails.push("inside_lshape_domain");
  if (!outsidePillarObstacle) failedGuardrails.push("outside_pillar_obstacle");
  if (!zeroOverlap) failedGuardrails.push("zero_overlap");
  if (!runtimeOk) failedGuardrails.push("runtime_under_5s");

  return {
    instanceName,
    targetN,
    cfg,
    circles,
    runtimeError,
    runtimeMs,
    exactCount,
    finitePositiveCount,
    finitePositiveRadii,
    invalidIndices,
    domainViolationCount,
    domainViolationIndices,
    insideLshapeDomain,
    obstacleViolationCount,
    obstacleViolationIndices,
    outsidePillarObstacle,
    overlappingPairs,
    overlapIndices,
    worstOverlap,
    zeroOverlap,
    runtimeOk,
    totalDomainPenalty,
    totalObstaclePenalty,
    totalOverlapPenalty,
    sumRadii,
    rawSumRadii,
    normalizedScore,
    coverageAreaPct,
    safeMinRadius: Number.isFinite(minRadius) ? Number(minRadius.toFixed(6)) : 0,
    safeMaxRadius: Number(maxRadius.toFixed(6)),
    allPassed: failedGuardrails.length === 0,
    failedGuardrails,
  };
}

if (OPTIONS.heldoutTest) {
  const heldoutInstances = [
    {
      key: "n24",
      targetN: 24,
      cfg: {
        name: `${VARIANT.name}-n24`,
        notchX: NOTCH_X,
        notchY: NOTCH_Y,
        obstacles: OBSTACLES.map((o) => ({ ...o })),
      },
    },
    {
      key: "shifted",
      targetN: 26,
      cfg: {
        name: `${VARIANT.name}-shifted`,
        notchX: NOTCH_X,
        notchY: NOTCH_Y,
        obstacles: OBSTACLES.map((o) => shiftObstacle(o, NOTCH_X, NOTCH_Y)),
      },
    },
    {
      key: "n28",
      targetN: 28,
      cfg: {
        name: `${VARIANT.name}-n28`,
        notchX: NOTCH_X,
        notchY: NOTCH_Y,
        obstacles: OBSTACLES.map((o) => ({ ...o })),
      },
    },
  ];

  const results = heldoutInstances.map((inst) =>
    evaluateInstance(inst.key, inst.targetN, inst.cfg),
  );
  const totalRuntimeMs = results.reduce((sum, r) => sum + r.runtimeMs, 0);
  const totalRuntimeOk =
    totalRuntimeMs <= MAX_HELDOUT_RUNTIME_MS &&
    results.every((r) => r.runtimeError === null);

  const exactCountAll = results.every((r) => r.exactCount);
  const finitePositiveAll = results.every((r) => r.finitePositiveRadii);
  const insideDomainAll = results.every((r) => r.insideLshapeDomain);
  const outsideObstacleAll = results.every((r) => r.outsidePillarObstacle);
  const zeroOverlapAll = results.every((r) => r.zeroOverlap);

  const instancesPassed = results.filter(
    (r) =>
      r.exactCount &&
      r.finitePositiveRadii &&
      r.insideLshapeDomain &&
      r.outsidePillarObstacle &&
      r.zeroOverlap,
  ).length;

  const meanNormalizedScore = Number(
    (
      results.reduce((sum, r) => sum + r.normalizedScore, 0) / results.length
    ).toFixed(6),
  );

  const byKey = Object.fromEntries(results.map((r) => [r.instanceName, r]));
  const totalDomainViolations = results.reduce(
    (sum, r) => sum + r.domainViolationCount,
    0,
  );
  const totalObstacleViolations = results.reduce(
    (sum, r) => sum + r.obstacleViolationCount,
    0,
  );
  const totalOverlaps = results.reduce(
    (sum, r) => sum + r.overlappingPairs.length,
    0,
  );

  const heldoutGuardrails = [
    {
      name: "exact_count",
      passed: exactCountAll,
      nonCircular: true,
      value: results.filter((r) => r.exactCount).length,
      threshold: `== ${results.length}`,
      detail: results
        .map((r) => `${r.instanceName}:${r.circles.length}/${r.targetN}${r.runtimeError ? `(err:${r.runtimeError})` : ""}`)
        .join(", "),
    },
    {
      name: "finite_positive_radii",
      passed: finitePositiveAll,
      nonCircular: true,
      value: results.filter((r) => r.finitePositiveRadii).length,
      threshold: `== ${results.length}`,
      detail: finitePositiveAll
        ? "All circles across all 3 held-out instances have finite x, y, r with r > 0."
        : "One or more held-out instances returned invalid coordinates or non-positive radii.",
    },
    {
      name: "inside_lshape_domain",
      passed: insideDomainAll,
      nonCircular: true,
      value: totalDomainViolations,
      threshold: "== 0",
      detail: insideDomainAll
        ? `All 3 held-out instances stay inside [0, 1] x [0, 1] \\ ${NOTCH_DESC} (tolerance 1e-9).`
        : `${totalDomainViolations} total domain violation(s) across held-out instances.`,
    },
    {
      name: "outside_pillar_obstacle",
      passed: outsideObstacleAll,
      nonCircular: true,
      value: totalObstacleViolations,
      threshold: "== 0",
      detail: outsideObstacleAll
        ? "All 3 held-out instances clear nominal and shifted pillar obstacles (tolerance 1e-9)."
        : `${totalObstacleViolations} total obstacle violation(s) across held-out instances.`,
    },
    {
      name: "zero_overlap",
      passed: zeroOverlapAll,
      nonCircular: true,
      value: totalOverlaps,
      threshold: "== 0",
      detail: zeroOverlapAll
        ? "Zero overlapping pairs across all 3 held-out instances (tolerance 1e-9)."
        : `${totalOverlaps} total overlapping pair(s) across held-out instances.`,
    },
    {
      name: "runtime_under_15s",
      passed: totalRuntimeOk,
      nonCircular: true,
      value: Number(totalRuntimeMs.toFixed(2)),
      threshold: `<= ${MAX_HELDOUT_RUNTIME_MS}`,
      detail: `Completed 3 held-out instances in ${totalRuntimeMs.toFixed(2)} ms.`,
    },
  ];

  const heldoutReport = {
    compositeScore: meanNormalizedScore,
    evalMode: "heldout-test",
    metrics: {
      heldout_n24_score: byKey.n24.normalizedScore,
      heldout_shifted_score: byKey.shifted.normalizedScore,
      heldout_n28_score: byKey.n28.normalizedScore,
      heldout_n24_raw_sum_radii: byKey.n24.rawSumRadii,
      heldout_shifted_raw_sum_radii: byKey.shifted.rawSumRadii,
      heldout_n28_raw_sum_radii: byKey.n28.rawSumRadii,
      heldout_instances_passed: instancesPassed,
      heldout_instances_total: results.length,
      overlap_count: totalOverlaps,
      domain_violations: totalDomainViolations,
      obstacle_violations: totalObstacleViolations,
      runtime_ms: Number(totalRuntimeMs.toFixed(2)),
    },
    guardrails: heldoutGuardrails,
    instances: results.map((r) => ({
      name: r.instanceName,
      targetN: r.targetN,
      obstacles: r.cfg.obstacles,
      raw_sum_radii: r.rawSumRadii,
      normalized_score: r.normalizedScore,
      coverage_area_pct: r.coverageAreaPct,
      circle_count: r.circles.length,
      overlap_count: r.overlappingPairs.length,
      domain_violations: r.domainViolationCount,
      obstacle_violations: r.obstacleViolationCount,
      runtime_ms: Number(r.runtimeMs.toFixed(2)),
      runtime_error: r.runtimeError,
      passed:
        r.exactCount &&
        r.finitePositiveRadii &&
        r.insideLshapeDomain &&
        r.outsidePillarObstacle &&
        r.zeroOverlap,
    })),
    bottlenecks: [],
    graderVersion: "1.1.0",
    summary: `heldout-test [${VARIANT.name}] meanNormScore=${meanNormalizedScore.toFixed(6)} passed=${instancesPassed}/3 (n24=${byKey.n24.normalizedScore.toFixed(4)}, shifted=${byKey.shifted.normalizedScore.toFixed(4)}, n28=${byKey.n28.normalizedScore.toFixed(4)}) runtime=${totalRuntimeMs.toFixed(1)}ms.`,
    timestamp: new Date().toISOString(),
  };

  process.stdout.write(`${JSON.stringify(heldoutReport, null, 2)}\n`);
  process.exit(0);
}

const primaryResult = evaluateInstance(VARIANT.name, TARGET_N, {
  name: VARIANT.name,
  notchX: NOTCH_X,
  notchY: NOTCH_Y,
  obstacles: OBSTACLES.map((o) => ({ ...o })),
});

const {
  circles,
  runtimeError,
  runtimeMs,
  exactCount,
  finitePositiveCount,
  finitePositiveRadii,
  invalidIndices,
  domainViolationCount,
  domainViolationIndices,
  insideLshapeDomain,
  obstacleViolationCount,
  obstacleViolationIndices,
  outsidePillarObstacle,
  overlappingPairs,
  overlapIndices,
  worstOverlap,
  zeroOverlap,
  runtimeOk,
  totalDomainPenalty,
  totalObstaclePenalty,
  totalOverlapPenalty,
  sumRadii,
  rawSumRadii,
  coverageAreaPct,
  safeMinRadius,
  safeMaxRadius,
  allPassed,
} = primaryResult;

const runtimePenalty = Math.max(0, (runtimeMs - MAX_RUNTIME_MS) / 1000) * 0.5;
const softPenaltyAmount =
  totalOverlapPenalty * 5 +
  totalDomainPenalty * 5 +
  totalObstaclePenalty * 5 +
  runtimePenalty;
const compositeScore = OPTIONS.softPenalty
  ? Number((sumRadii - softPenaltyAmount).toFixed(6))
  : rawSumRadii;

function escapeXml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderSvg() {
  const width = 640;
  const height = 720;
  const pad = 60;
  const boxSize = 520;
  const topOffset = 130;

  const toX = (x) => pad + x * boxSize;
  const toY = (y) => topOffset + (1 - y) * boxSize;

  const lshapePoints = [
    [0, 0],
    [1, 0],
    [1, NOTCH_Y],
    [NOTCH_X, NOTCH_Y],
    [NOTCH_X, 1],
    [0, 1],
  ]
    .map(([x, y]) => `${toX(x).toFixed(2)},${toY(y).toFixed(2)}`)
    .join(" ");

  const notchRectX = toX(NOTCH_X);
  const notchRectY = toY(1);
  const notchRectW = NOTCH_W * boxSize;
  const notchRectH = NOTCH_H * boxSize;

  const pillarMarkup = OBSTACLES.map((obs, idx) => {
    const obsCx = toX(obs.x);
    const obsCy = toY(obs.y);
    const obsR = obs.r * boxSize;
    const label = OBSTACLES.length > 1 ? `PILLAR ${idx + 1}` : "PILLAR";
    return `<g>
    <circle cx="${obsCx.toFixed(2)}" cy="${obsCy.toFixed(2)}" r="${obsR.toFixed(2)}" fill="url(#pillarGrad)" stroke="#f97171" stroke-width="2.2"/>
    <circle cx="${obsCx.toFixed(2)}" cy="${obsCy.toFixed(2)}" r="${(obsR * 0.88).toFixed(2)}" fill="none" stroke="#fbbf24" stroke-width="1" stroke-dasharray="4 3" stroke-opacity="0.7"/>
    <text x="${obsCx.toFixed(2)}" y="${(obsCy - 3).toFixed(2)}" fill="#fef3c7" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700" text-anchor="middle">${label}</text>
    <text x="${obsCx.toFixed(2)}" y="${(obsCy + 11).toFixed(2)}" fill="#fed7aa" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" text-anchor="middle">r=${obs.r}</text>
  </g>`;
  }).join("\n  ");

  const gridLines = [];
  for (let k = 0; k <= 10; k += 1) {
    const t = k / 10;
    const gx = toX(t).toFixed(1);
    const gy = toY(t).toFixed(1);
    const major = k % 5 === 0;
    const stroke = major ? "#334155" : "#1e293b";
    const sw = major ? "1.2" : "0.8";
    gridLines.push(
      `<line x1="${gx}" y1="${topOffset}" x2="${gx}" y2="${topOffset + boxSize}" stroke="${stroke}" stroke-width="${sw}"/>`,
    );
    gridLines.push(
      `<line x1="${pad}" y1="${gy}" x2="${pad + boxSize}" y2="${gy}" stroke="${stroke}" stroke-width="${sw}"/>`,
    );
  }

  const circleMarkup = [];
  for (let i = 0; i < circles.length; i += 1) {
    if (invalidIndices.has(i)) continue;
    const c = circles[i];
    const cx = toX(c.x);
    const cy = toY(c.y);
    const rr = Math.max(0.5, c.r * boxSize);
    const isOverlap = overlapIndices.has(i);
    const isDomain = domainViolationIndices.has(i);
    const isObstacle = obstacleViolationIndices.has(i);
    const fill = isOverlap
      ? "rgba(239, 68, 68, 0.30)"
      : isObstacle
        ? "rgba(249, 115, 22, 0.30)"
        : isDomain
          ? "rgba(245, 158, 11, 0.28)"
          : "url(#cleanGrad)";
    const stroke = isOverlap
      ? "#f87171"
      : isObstacle
        ? "#fb923c"
        : isDomain
          ? "#fbbf24"
          : "#22d3ee";
    const dotFill = isOverlap || isObstacle ? "#fecaca" : "#a7f3d0";
    const fontSize = Math.max(8, Math.min(13, rr * 0.48)).toFixed(1);

    circleMarkup.push(
      `<g>
        <circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${rr.toFixed(2)}" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
        <circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="2" fill="${dotFill}"/>
        <text x="${cx.toFixed(2)}" y="${(cy - rr * 0.28).toFixed(2)}" fill="#e2e8f0" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="${fontSize}" text-anchor="middle">${i}</text>
      </g>`,
    );
  }

  const overlapLines = overlappingPairs.map(({ i, j }) => {
    const a = circles[i];
    const b = circles[j];
    return `<line x1="${toX(a.x).toFixed(2)}" y1="${toY(a.y).toFixed(2)}" x2="${toX(b.x).toFixed(2)}" y2="${toY(b.y).toFixed(2)}" stroke="#ef4444" stroke-width="2" stroke-dasharray="4 3"/>`;
  });

  const statusColor = allPassed ? "#34d399" : "#f87171";
  const statusText = allPassed
    ? "VALID"
    : `INVALID (${overlappingPairs.length} ov, ${domainViolationCount} dom, ${obstacleViolationCount} obs)`;
  const iter = process.env.RSI_ITERATION ?? "0";

  const titleSuffix = VARIANT.name === "default" ? "" : ` [${VARIANT.name}]`;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <radialGradient id="cleanGrad" cx="35%" cy="35%" r="70%">
      <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.30"/>
      <stop offset="100%" stop-color="#10b981" stop-opacity="0.16"/>
    </radialGradient>
    <radialGradient id="pillarGrad" cx="35%" cy="35%" r="70%">
      <stop offset="0%" stop-color="#f59e0b" stop-opacity="0.55"/>
      <stop offset="100%" stop-color="#ef4444" stop-opacity="0.45"/>
    </radialGradient>
    <pattern id="notchHatch" width="12" height="12" patternTransform="rotate(45)" patternUnits="userSpaceOnUse">
      <rect width="12" height="12" fill="#1e293b" fill-opacity="0.65"/>
      <line x1="0" y1="0" x2="0" y2="12" stroke="#475569" stroke-width="3" stroke-opacity="0.65"/>
    </pattern>
    <clipPath id="lshapeClip">
      <polygon points="${lshapePoints}"/>
    </clipPath>
  </defs>
  <rect width="${width}" height="${height}" fill="#0b1120"/>
  <text x="${pad}" y="42" fill="#f8fafc" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="22" font-weight="700">L-Shape Circle Packing (n = ${TARGET_N})${escapeXml(titleSuffix)}</text>
  <text x="${width - pad}" y="42" fill="${statusColor}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" font-weight="700" text-anchor="end">${escapeXml(statusText)}</text>
  <text x="${pad}" y="70" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14">sum_radii = <tspan fill="#22d3ee" font-weight="700">${rawSumRadii.toFixed(6)}</tspan>  |  coverage = <tspan fill="#34d399" font-weight="700">${coverageAreaPct.toFixed(2)}%</tspan>  |  iter ${escapeXml(iter)}</text>
  <text x="${pad}" y="94" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12">runtime = ${runtimeMs.toFixed(1)} ms  |  r_min = ${safeMinRadius.toFixed(4)}  r_max = ${safeMaxRadius.toFixed(4)}  |  area = ${VALID_AREA.toFixed(4)}</text>
  <rect x="${pad}" y="${topOffset}" width="${boxSize}" height="${boxSize}" fill="#0f172a" stroke="#334155" stroke-width="1"/>
  <g clip-path="url(#lshapeClip)">
    ${gridLines.join("\n    ")}
  </g>
  <rect x="${notchRectX.toFixed(2)}" y="${notchRectY.toFixed(2)}" width="${notchRectW.toFixed(2)}" height="${notchRectH.toFixed(2)}" fill="url(#notchHatch)" stroke="#64748b" stroke-width="1.5" stroke-dasharray="6 4"/>
  <text x="${(notchRectX + notchRectW / 2).toFixed(2)}" y="${(notchRectY + notchRectH / 2 - 6).toFixed(2)}" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700" text-anchor="middle">FORBIDDEN</text>
  <text x="${(notchRectX + notchRectW / 2).toFixed(2)}" y="${(notchRectY + notchRectH / 2 + 10).toFixed(2)}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" text-anchor="middle">${escapeXml(NOTCH_LABEL)}</text>
  ${pillarMarkup}
  ${circleMarkup.join("\n  ")}
  ${overlapLines.join("\n  ")}
  <polygon points="${lshapePoints}" fill="none" stroke="#e2e8f0" stroke-width="2.2"/>
  <text x="${pad}" y="${topOffset + boxSize + 24}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">(0, 0)</text>
  <text x="${pad + boxSize}" y="${topOffset + boxSize + 24}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" text-anchor="end">(1, 0)</text>
  <text x="${pad}" y="${topOffset - 10}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">(0, 1)</text>
  <text x="${toX(NOTCH_X).toFixed(2)}" y="${topOffset - 10}" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" text-anchor="middle">(${NOTCH_X}, 1)</text>
  <text x="${pad + boxSize + 6}" y="${(toY(NOTCH_Y) + 4).toFixed(2)}" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10">(1, ${NOTCH_Y})</text>
  <text x="${(toX(NOTCH_X) - 6).toFixed(2)}" y="${(toY(NOTCH_Y) + 14).toFixed(2)}" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" text-anchor="end">(${NOTCH_X}, ${NOTCH_Y})</text>
</svg>
`;
}

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
const iterTag = String(process.env.RSI_ITERATION ?? "0").replace(
  /[^a-zA-Z0-9_-]/g,
  "",
);
const svg = renderSvg();
writeFileSync(join(outDir, `iter_${iterTag}_lshape.svg`), svg, "utf8");
writeFileSync(join(outDir, "latest_lshape.svg"), svg, "utf8");

const guardrails = [
  {
    name: "exact_count_26",
    passed: exactCount,
    nonCircular: true,
    value: circles.length,
    threshold: `== ${TARGET_N}`,
    detail: runtimeError
      ? `packCircles threw: ${runtimeError}`
      : `Returned ${circles.length} circles (expected ${TARGET_N}).`,
  },
  {
    name: "finite_positive_radii",
    passed: finitePositiveRadii,
    nonCircular: true,
    value: finitePositiveCount,
    threshold: `== ${circles.length || TARGET_N}`,
    detail: finitePositiveRadii
      ? "All circles have finite x, y, r with r > 0."
      : `${invalidIndices.size} circle(s) have invalid coordinates or non-positive radii.`,
  },
  {
    name: "inside_lshape_domain",
    passed: insideLshapeDomain,
    nonCircular: true,
    value: domainViolationCount,
    threshold: "== 0",
    detail: insideLshapeDomain
      ? `All circles lie inside [0, 1] x [0, 1] \\ ${NOTCH_DESC} (tolerance 1e-9).`
      : `${domainViolationCount} circle(s) violate outer bounds or enter the forbidden notch.`,
  },
  {
    name: "outside_pillar_obstacle",
    passed: outsidePillarObstacle,
    nonCircular: true,
    value: obstacleViolationCount,
    threshold: "== 0",
    detail: outsidePillarObstacle
      ? `All circles clear the forbidden pillar${OBSTACLES.length > 1 ? "s" : ""} at ${OBSTACLES_DESC} (tolerance 1e-9).`
      : `${obstacleViolationCount} circle(s) intersect the forbidden pillar${OBSTACLES.length > 1 ? "s" : ""} at ${OBSTACLES_DESC}.`,
  },
  {
    name: "zero_overlap",
    passed: zeroOverlap,
    nonCircular: true,
    value: overlappingPairs.length,
    threshold: "== 0",
    detail: zeroOverlap
      ? "Zero overlapping pairs (tolerance 1e-9)."
      : `${overlappingPairs.length} overlapping pair(s); worst overlap ${worstOverlap.toExponential(3)}.`,
  },
  {
    name: "runtime_under_5s",
    passed: runtimeOk,
    nonCircular: true,
    value: Number(runtimeMs.toFixed(2)),
    threshold: `<= ${MAX_RUNTIME_MS}`,
    detail: `Completed in ${runtimeMs.toFixed(2)} ms.`,
  },
];

const bottlenecks = [];
if (!zeroOverlap) {
  bottlenecks.push({
    name: "zero_overlap",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: Number(worstOverlap.toFixed(6)),
    faultUnits: ["solution.mjs"],
    diagnosis: `${overlappingPairs.length} circle pair(s) overlap beyond tolerance 1e-9.`,
    prescription:
      "Shrink overlapping radii or add projection/relaxation steps enforcing hypot(dx, dy) >= r1 + r2.",
  });
}
if (!insideLshapeDomain) {
  bottlenecks.push({
    name: "inside_lshape_domain",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: domainViolationCount,
    faultUnits: ["solution.mjs"],
    diagnosis: `${domainViolationCount} circle(s) violate L-shape domain bounds or cut into the notch ${NOTCH_DESC}.`,
    prescription: `Enforce outer bounds [r, 1-r], keep centers out of ${NOTCH_DESC}, and enforce hypot(max(0, ${NOTCH_X}-x), max(0, ${NOTCH_Y}-y)) >= r.`,
  });
}
if (!outsidePillarObstacle) {
  bottlenecks.push({
    name: "outside_pillar_obstacle",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: obstacleViolationCount,
    faultUnits: ["solution.mjs"],
    diagnosis: `${obstacleViolationCount} circle(s) intersect the forbidden pillar${OBSTACLES.length > 1 ? "s" : ""} at ${OBSTACLES_DESC}.`,
    prescription: `Keep centers clear of ${OBSTACLES_DESC} with hypot(x - ox, y - oy) >= r + or.`,
  });
}
if (allPassed && rawSumRadii < AREA_UPPER_BOUND) {
  bottlenecks.push({
    name: "sum_radii",
    loopType: "OUTER_LOOP_GENERATION",
    severity: coverageAreaPct < 65 ? "high" : "medium",
    impact: Number((AREA_UPPER_BOUND - rawSumRadii).toFixed(6)),
    faultUnits: ["solution.mjs"],
    diagnosis: `sum_radii=${rawSumRadii.toFixed(6)} (${coverageAreaPct.toFixed(2)}% of valid L-shape area); theoretical 100%-area Cauchy-Schwarz ceiling is ${AREA_UPPER_BOUND.toFixed(6)}.`,
    prescription:
      "Replace uniform grid with variable-radius packing tailored to the non-convex L-shape and pillar: multi-start simulated annealing, force-directed relaxation, exact LP/SLSQP radius maximization with notch-corner & pillar clearance constraints, and wall-hugging seeding.",
  });
}

const report = {
  compositeScore,
  metrics: {
    sum_radii: rawSumRadii,
    ...(OPTIONS.softPenalty ? { raw_sum_radii: rawSumRadii } : {}),
    coverage_area_pct: coverageAreaPct,
    min_radius: safeMinRadius,
    max_radius: safeMaxRadius,
    overlap_count: overlappingPairs.length,
    domain_violations: domainViolationCount,
    obstacle_violations: obstacleViolationCount,
    runtime_ms: Number(runtimeMs.toFixed(2)),
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `sum_radii=${rawSumRadii.toFixed(6)} coverage=${coverageAreaPct.toFixed(2)}% overlaps=${overlappingPairs.length} dom=${domainViolationCount} obs=${obstacleViolationCount} runtime=${runtimeMs.toFixed(1)}ms.`,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
