import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const TARGET_N = 11;
const TOL = 1e-9;
const MAX_RUNTIME_MS = 5000;
const SOTA_REF = 0.0365;

// Unit-area equilateral triangle: 0.5 * BASE * HEIGHT = 1.0
const BASE = Math.sqrt(4 / Math.sqrt(3));
const HEIGHT = Math.sqrt(Math.sqrt(3));
const VERTEX_A = { x: 0, y: 0 };
const VERTEX_B = { x: BASE, y: 0 };
const VERTEX_C = { x: BASE / 2, y: HEIGHT };

const solutionPath = join(CHALLENGE_DIR, "solution.mjs");
const { placePoints } = await import(
  `${pathToFileURL(solutionPath).href}?t=${Date.now()}`
);

function triangleArea(p1, p2, p3) {
  return (
    Math.abs(
      (p2.x - p1.x) * (p3.y - p1.y) - (p3.x - p1.x) * (p2.y - p1.y),
    ) * 0.5
  );
}

/**
 * Signed inward distance to the three unit-area equilateral triangle edges.
 * Every edge has length BASE, so dividing the 2D cross product by BASE yields
 * the exact perpendicular distance (positive inside, negative outside).
 */
function minSignedEdgeDistance(p) {
  const dBottom = p.y;
  const dRight = (HEIGHT * (BASE - p.x) - (BASE / 2) * p.y) / BASE;
  const dLeft = (HEIGHT * p.x - (BASE / 2) * p.y) / BASE;
  return Math.min(dBottom, dRight, dLeft);
}

const t0 = performance.now();
let rawPoints;
let runtimeError = null;
try {
  rawPoints = placePoints(TARGET_N);
} catch (err) {
  runtimeError = err instanceof Error ? err.message : String(err);
  rawPoints = [];
}
const runtimeMs = performance.now() - t0;

const points = Array.isArray(rawPoints) ? rawPoints : [];
const exactCount = points.length === TARGET_N && runtimeError === null;

let finiteCount = 0;
let boundsViolationCount = 0;
let worstOutsideDist = 0;
const invalidIndices = new Set();
const outsideIndices = new Set();

for (let i = 0; i < points.length; i += 1) {
  const p = points[i];
  const valid =
    p !== null &&
    typeof p === "object" &&
    Number.isFinite(p.x) &&
    Number.isFinite(p.y);
  if (!valid) {
    invalidIndices.add(i);
    continue;
  }
  finiteCount += 1;

  const d = minSignedEdgeDistance(p);
  if (d < -TOL) {
    boundsViolationCount += 1;
    outsideIndices.add(i);
    if (-d > worstOutsideDist) worstOutsideDist = -d;
  }
}

const finiteCoords =
  runtimeError === null &&
  points.length > 0 &&
  finiteCount === points.length;
const insideUnitTriangle = finiteCoords && boundsViolationCount === 0;
const runtimeOk = runtimeMs <= MAX_RUNTIME_MS && runtimeError === null;

let minArea = Number.POSITIVE_INFINITY;
let maxArea = 0;
let sumArea = 0;
let triangleCount = 0;
let worstTri = null;

if (finiteCoords && points.length >= 3) {
  for (let i = 0; i < points.length; i += 1) {
    for (let j = i + 1; j < points.length; j += 1) {
      for (let k = j + 1; k < points.length; k += 1) {
        const area = triangleArea(points[i], points[j], points[k]);
        sumArea += area;
        triangleCount += 1;
        if (area < minArea) {
          minArea = area;
          worstTri = [i, j, k];
        }
        if (area > maxArea) maxArea = area;
      }
    }
  }
}

const safeMinArea = Number.isFinite(minArea) ? minArea : 0;
const safeMeanArea = triangleCount > 0 ? sumArea / triangleCount : 0;
const compositeScore = Number(safeMinArea.toFixed(6));
const allPassed = exactCount && finiteCoords && insideUnitTriangle && runtimeOk;

function escapeXml(str) {
  return String(str)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function renderSvg() {
  const width = 680;
  const height = 680;
  const padX = 70;
  const topOffset = 140;
  const drawW = width - padX * 2;
  const scale = drawW / BASE;
  const drawH = HEIGHT * scale;
  const baseLineY = topOffset + drawH;

  const toX = (x) => padX + x * scale;
  const toY = (y) => baseLineY - y * scale;

  const triPointsAttr = [VERTEX_A, VERTEX_B, VERTEX_C]
    .map((v) => `${toX(v.x).toFixed(2)},${toY(v.y).toFixed(2)}`)
    .join(" ");

  const subtleEdges = [];
  if (finiteCoords && points.length <= 20) {
    for (let i = 0; i < points.length; i += 1) {
      for (let j = i + 1; j < points.length; j += 1) {
        subtleEdges.push(
          `<line x1="${toX(points[i].x).toFixed(2)}" y1="${toY(points[i].y).toFixed(2)}" x2="${toX(points[j].x).toFixed(2)}" y2="${toY(points[j].y).toFixed(2)}" stroke="#1e293b" stroke-width="0.7" opacity="0.65"/>`,
        );
      }
    }
  }

  let worstTriMarkup = "";
  const worstSet = new Set(worstTri ?? []);
  if (worstTri !== null) {
    const [i, j, k] = worstTri;
    const pts = [points[i], points[j], points[k]]
      .map((p) => `${toX(p.x).toFixed(2)},${toY(p.y).toFixed(2)}`)
      .join(" ");
    worstTriMarkup = `<polygon points="${pts}" fill="rgba(239, 68, 68, 0.32)" stroke="#f87171" stroke-width="2.4"/>`;
  }

  const pointMarkup = [];
  for (let i = 0; i < points.length; i += 1) {
    if (invalidIndices.has(i)) continue;
    const p = points[i];
    const cx = toX(p.x);
    const cy = toY(p.y);
    const isOob = outsideIndices.has(i);
    const isWorst = worstSet.has(i);
    const fill = isOob ? "#ef4444" : isWorst ? "#fbbf24" : "#22d3ee";
    const stroke = isOob ? "#fecaca" : isWorst ? "#ef4444" : "#0f172a";
    const r = isWorst || isOob ? 6.5 : 5;
    pointMarkup.push(
      `<g>
        <circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${r}" fill="${fill}" stroke="${stroke}" stroke-width="1.8"/>
        <text x="${(cx + 9).toFixed(2)}" y="${(cy - 7).toFixed(2)}" fill="${isWorst ? "#fde68a" : "#e2e8f0"}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="${isWorst ? "700" : "400"}">${i}</text>
      </g>`,
    );
  }

  const statusColor = allPassed ? "#34d399" : "#f87171";
  const statusText = allPassed
    ? "VALID"
    : `INVALID (${boundsViolationCount} oob)`;
  const gapPct = ((compositeScore / SOTA_REF) * 100).toFixed(1);
  const iter = process.env.RSI_ITERATION ?? "0";
  const worstLabel = worstTri ? `(${worstTri.join(", ")})` : "n/a";

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}">
  <rect width="${width}" height="${height}" fill="#0b1120"/>
  <text x="${padX}" y="42" fill="#f8fafc" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="22" font-weight="700">Heilbronn Triangle (n = ${TARGET_N})</text>
  <text x="${width - padX}" y="42" fill="${statusColor}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" font-weight="700" text-anchor="end">${escapeXml(statusText)}</text>
  <text x="${padX}" y="70" fill="#94a3b8" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="14">min_area = <tspan fill="#22d3ee" font-weight="700">${compositeScore.toFixed(6)}</tspan>  |  worst = <tspan fill="#fbbf24" font-weight="700">${escapeXml(worstLabel)}</tspan>  |  iter ${escapeXml(iter)}</text>
  <text x="${padX}" y="94" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12">runtime = ${runtimeMs.toFixed(1)} ms  |  mean = ${safeMeanArea.toFixed(5)}  max = ${maxArea.toFixed(4)}  |  ${gapPct}% of ref SOTA (~${SOTA_REF})</text>
  <polygon points="${triPointsAttr}" fill="#0f172a" stroke="#475569" stroke-width="2.2"/>
  ${subtleEdges.join("\n  ")}
  ${worstTriMarkup}
  ${pointMarkup.join("\n  ")}
  <text x="${toX(VERTEX_A.x).toFixed(1)}" y="${(baseLineY + 22).toFixed(1)}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11">(0, 0)</text>
  <text x="${toX(VERTEX_B.x).toFixed(1)}" y="${(baseLineY + 22).toFixed(1)}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" text-anchor="end">(${BASE.toFixed(3)}, 0)</text>
  <text x="${toX(VERTEX_C.x).toFixed(1)}" y="${(toY(VERTEX_C.y) - 12).toFixed(1)}" fill="#64748b" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" text-anchor="middle">(${(BASE / 2).toFixed(3)}, ${HEIGHT.toFixed(3)})</text>
</svg>
`;
}

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
const iterTag = String(process.env.RSI_ITERATION ?? "0").replace(/[^a-zA-Z0-9_-]/g, "");
const svg = renderSvg();
writeFileSync(join(outDir, `iter_${iterTag}_heilbronn.svg`), svg, "utf8");
writeFileSync(join(outDir, "latest_heilbronn.svg"), svg, "utf8");

const guardrails = [
  {
    name: "exact_count_11",
    passed: exactCount,
    nonCircular: true,
    value: points.length,
    threshold: `== ${TARGET_N}`,
    detail: runtimeError
      ? `placePoints threw: ${runtimeError}`
      : `Returned ${points.length} points (expected ${TARGET_N}).`,
  },
  {
    name: "finite_coords",
    passed: finiteCoords,
    nonCircular: true,
    value: finiteCount,
    threshold: `== ${points.length || TARGET_N}`,
    detail: finiteCoords
      ? "All points have finite x, y coordinates."
      : `${invalidIndices.size} point(s) have non-finite or malformed coordinates.`,
  },
  {
    name: "inside_unit_triangle",
    passed: insideUnitTriangle,
    nonCircular: true,
    value: boundsViolationCount,
    threshold: "== 0",
    detail: insideUnitTriangle
      ? "All points lie inside the unit-area equilateral triangle (tolerance 1e-9)."
      : `${boundsViolationCount} point(s) lie outside the triangle; worst distance ${worstOutsideDist.toExponential(3)}.`,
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
if (!insideUnitTriangle) {
  bottlenecks.push({
    name: "inside_unit_triangle",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: boundsViolationCount,
    faultUnits: ["solution.mjs"],
    diagnosis: `${boundsViolationCount} point(s) lie outside the unit-area equilateral triangle beyond tolerance 1e-9.`,
    prescription: "Project points onto the triangle via barycentric clamping (u, v, w >= 0 with u + v + w = 1).",
  });
}
if (allPassed && compositeScore < SOTA_REF) {
  bottlenecks.push({
    name: "min_triangle_area",
    loopType: "OUTER_LOOP_GENERATION",
    severity: compositeScore < 0.028 ? "high" : "medium",
    impact: Number((SOTA_REF - compositeScore).toFixed(6)),
    faultUnits: ["solution.mjs"],
    diagnosis: `min_triangle_area=${compositeScore.toFixed(6)} (worst triple ${worstTri ? worstTri.join(",") : "n/a"}) trails reference SOTA (~${SOTA_REF}) by ${(SOTA_REF - compositeScore).toFixed(6)}.`,
    prescription: "Use multi-start simulated annealing, smooth log-sum-exp/soft-min gradient ascent, or boundary-aware perturbation focusing on vertices of the smallest triangle(s).",
  });
}

const report = {
  compositeScore,
  metrics: {
    min_triangle_area: compositeScore,
    mean_triangle_area: Number(safeMeanArea.toFixed(6)),
    max_triangle_area: Number(maxArea.toFixed(6)),
    triangle_count: triangleCount,
    bounds_violations: boundsViolationCount,
    runtime_ms: Number(runtimeMs.toFixed(2)),
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `min_area=${compositeScore.toFixed(6)} mean=${safeMeanArea.toFixed(5)} worst=${worstTri ? `(${worstTri.join(",")})` : "n/a"} oob=${boundsViolationCount} runtime=${runtimeMs.toFixed(1)}ms.`,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
