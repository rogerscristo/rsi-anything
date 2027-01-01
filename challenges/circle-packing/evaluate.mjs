import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;
const TARGET_N = 26;
const TOL = 1e-9;
const MAX_RUNTIME_MS = 5000;
const SOTA_REF = 2.635;

const solutionPath = join(CHALLENGE_DIR, "solution.mjs");
const { packCircles } = await import(
  `${pathToFileURL(solutionPath).href}?t=${Date.now()}`
);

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
let boundsViolationCount = 0;
const invalidIndices = new Set();
const boundsViolationIndices = new Set();
let sumRadii = 0;
let sumArea = 0;
let minRadius = Number.POSITIVE_INFINITY;
let maxRadius = 0;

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

  const inBounds =
    c.x - c.r >= -TOL &&
    c.x + c.r <= 1 + TOL &&
    c.y - c.r >= -TOL &&
    c.y + c.r <= 1 + TOL;
  if (!inBounds) {
    boundsViolationCount += 1;
    boundsViolationIndices.add(i);
  }
}

const finitePositiveRadii =
  runtimeError === null &&
  circles.length > 0 &&
  finitePositiveCount === circles.length;

const overlappingPairs = [];
const overlapIndices = new Set();
let worstOverlap = 0;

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
      if (overlap > worstOverlap) worstOverlap = overlap;
    }
  }
}

const insideUnitSquare = finitePositiveRadii && boundsViolationCount === 0;
const zeroOverlap = finitePositiveRadii && overlappingPairs.length === 0;
const runtimeOk = runtimeMs <= MAX_RUNTIME_MS && runtimeError === null;

const compositeScore = Number(sumRadii.toFixed(6));
const coverageAreaPct = Number((sumArea * 100).toFixed(2));
const safeMinRadius = Number.isFinite(minRadius) ? Number(minRadius.toFixed(6)) : 0;
const safeMaxRadius = Number(maxRadius.toFixed(6));
const allPassed =
  exactCount && finitePositiveRadii && insideUnitSquare && zeroOverlap && runtimeOk;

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
    const isOob = boundsViolationIndices.has(i);
    const fill = isOverlap
      ? "rgba(239, 68, 68, 0.28)"
      : isOob
        ? "rgba(245, 158, 11, 0.28)"
        : "url(#cleanGrad)";
    const stroke = isOverlap ? "#f87171" : isOob ? "#fbbf24" : "#22d3ee";
    const dotFill = isOverlap ? "#fecaca" : "#a7f3d0";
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
    : `INVALID (${overlappingPairs.length} overlaps, ${boundsViolationCount} oob)`;
  const gapPct = (((compositeScore / SOTA_REF) * 100)).toFixed(1);
  const iter = process.env.RSI_ITERATION ?? "0";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <defs>
    <radialGradient id="cleanGrad" cx="35%" cy="35%" r="70%">
      <stop offset="0%" stop-color="#22d3ee" stop-opacity="0.30"/>
      <stop offset="100%" stop-color="#10b981" stop-opacity="0.16"/>
    </radialGradient>
  </defs>
  <rect width="${width}" height="${height}" fill="#0b1120"/>
  <text x="${pad}" y="42" fill="#f8fafc" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="22" font-weight="700">Circle Packing (n = ${TARGET_N})</text>
  <text x="${width - pad}" y="42" fill="${statusColor}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" font-weight="700" text-anchor="end">${escapeXml(statusText)}</text>
  <text x="${pad}" y="70" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14">sum_radii = <tspan fill="#22d3ee" font-weight="700">${compositeScore.toFixed(6)}</tspan>  |  coverage = <tspan fill="#34d399" font-weight="700">${coverageAreaPct.toFixed(2)}%</tspan>  |  iter ${escapeXml(iter)}</text>
  <text x="${pad}" y="94" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12">runtime = ${runtimeMs.toFixed(1)} ms  |  r_min = ${safeMinRadius.toFixed(4)}  r_max = ${safeMaxRadius.toFixed(4)}  |  ${gapPct}% of ref SOTA (~${SOTA_REF})</text>
  <rect x="${pad}" y="${topOffset}" width="${boxSize}" height="${boxSize}" fill="#0f172a" stroke="#475569" stroke-width="2"/>
  ${gridLines.join("\n  ")}
  ${circleMarkup.join("\n  ")}
  ${overlapLines.join("\n  ")}
  <text x="${pad}" y="${topOffset + boxSize + 24}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">(0, 0)</text>
  <text x="${pad + boxSize}" y="${topOffset + boxSize + 24}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" text-anchor="end">(1, 0)</text>
  <text x="${pad}" y="${topOffset - 10}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">(0, 1)</text>
  <text x="${pad + boxSize}" y="${topOffset - 10}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" text-anchor="end">(1, 1)</text>
</svg>
`;
}

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
const iterTag = String(process.env.RSI_ITERATION ?? "0").replace(/[^a-zA-Z0-9_-]/g, "");
const svg = renderSvg();
writeFileSync(join(outDir, `iter_${iterTag}_packing.svg`), svg, "utf8");
writeFileSync(join(outDir, "latest_packing.svg"), svg, "utf8");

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
    name: "inside_unit_square",
    passed: insideUnitSquare,
    nonCircular: true,
    value: boundsViolationCount,
    threshold: "== 0",
    detail: insideUnitSquare
      ? "All circles lie within [0, 1] x [0, 1] (tolerance 1e-9)."
      : `${boundsViolationCount} circle(s) extend outside [0, 1] x [0, 1].`,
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
    prescription: "Shrink overlapping radii or add projection/relaxation steps enforcing hypot(dx, dy) >= r1 + r2.",
  });
}
if (!insideUnitSquare) {
  bottlenecks.push({
    name: "inside_unit_square",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: boundsViolationCount,
    faultUnits: ["solution.mjs"],
    diagnosis: `${boundsViolationCount} circle(s) violate unit square bounds.`,
    prescription: "Clamp circle centers to [r, 1 - r] and cap r <= min(x, 1-x, y, 1-y).",
  });
}
if (allPassed && compositeScore < SOTA_REF) {
  bottlenecks.push({
    name: "sum_radii",
    loopType: "OUTER_LOOP_GENERATION",
    severity: compositeScore < 2.4 ? "high" : "medium",
    impact: Number((SOTA_REF - compositeScore).toFixed(6)),
    faultUnits: ["solution.mjs"],
    diagnosis: `sum_radii=${compositeScore.toFixed(6)} trails reference SOTA (~${SOTA_REF}) by ${(SOTA_REF - compositeScore).toFixed(6)}.`,
    prescription: "Replace uniform grid with variable-radius packing, hexagonal seeding, force-directed relaxation, SLSQP/gradient ascent, or simulated annealing with exact feasibility projection.",
  });
}

const report = {
  compositeScore,
  metrics: {
    sum_radii: compositeScore,
    coverage_area_pct: coverageAreaPct,
    min_radius: safeMinRadius,
    max_radius: safeMaxRadius,
    overlap_count: overlappingPairs.length,
    bounds_violations: boundsViolationCount,
    runtime_ms: Number(runtimeMs.toFixed(2)),
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `sum_radii=${compositeScore.toFixed(6)} coverage=${coverageAreaPct.toFixed(2)}% overlaps=${overlappingPairs.length} oob=${boundsViolationCount} runtime=${runtimeMs.toFixed(1)}ms.`,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
