import path from "node:path";
import type {
  ExperimentEntry,
  RsiConfig,
  WorkspacePaths,
} from "../types.js";
import {
  assertWorkspaceInitialized,
  atomicWriteFile,
  readJson,
  readJsonl,
} from "./storage.js";

const DEFAULT_WIDTH = 920;
const DEFAULT_HEIGHT = 460;
const EMPTY_LEDGER_ERROR =
  'No iterations in ledger.jsonl yet. Run "rsi run" first.';

const THEME = {
  bg: "#0B1020",
  surface: "#0F172A",
  grid: "#1E293B",
  axis: "#334155",
  text: "#E2E8F0",
  muted: "#94A3B8",
  subtle: "#64748B",
  emerald: "#10B981",
  amber: "#F59E0B",
  red: "#EF4444",
} as const;

export interface PlotSvgOptions {
  title?: string;
  subtitle?: string;
  metricLabel?: string;
  width?: number;
  height?: number;
}

export interface PlotWorkspaceOptions {
  outPath?: string;
  title?: string;
  metricLabel?: string;
}

export interface PlotWorkspaceResult {
  svgPath: string;
  iterations: number;
  keptCount: number;
  revertedCount: number;
  baselineScore: number | null;
  bestScore: number | null;
  delta: number | null;
}

interface LedgerSummary {
  iterations: number;
  keptCount: number;
  revertedCount: number;
  baselineScore: number | null;
  bestScore: number | null;
  delta: number | null;
}

interface NiceScale {
  min: number;
  max: number;
  step: number;
  ticks: number[];
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function roundCoord(value: number): string {
  return Number(value.toFixed(1)).toString();
}

function formatWithCommas(intStr: string): string {
  return intStr.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
}

function isPassingBaseline(entry: ExperimentEntry): boolean {
  return entry.decision === "BASELINE" && entry.failedGuardrails.length === 0;
}

function isValidScoreEntry(entry: ExperimentEntry): boolean {
  return entry.decision === "KEEP" || isPassingBaseline(entry);
}

function isRejectedEntry(entry: ExperimentEntry): boolean {
  return entry.decision === "REVERT" || entry.decision === "OUTER_ESCALATE";
}

function summarizeLedger(entries: readonly ExperimentEntry[]): LedgerSummary {
  let keptCount = 0;
  let revertedCount = 0;
  let baselineScore: number | null = null;
  let bestScore: number | null = null;

  for (const entry of entries) {
    if (entry.decision === "BASELINE" && baselineScore === null) {
      baselineScore = entry.compositeScore;
    }
    if (entry.decision === "KEEP") {
      keptCount += 1;
    } else if (isRejectedEntry(entry)) {
      revertedCount += 1;
    }
    if (isValidScoreEntry(entry)) {
      if (bestScore === null || entry.compositeScore > bestScore) {
        bestScore = entry.compositeScore;
      }
    }
  }

  const delta =
    baselineScore !== null && bestScore !== null
      ? bestScore - baselineScore
      : null;

  return {
    iterations: entries.length,
    keptCount,
    revertedCount,
    baselineScore,
    bestScore,
    delta,
  };
}

function computeNiceStep(rawStep: number): number {
  const safeStep = rawStep > 0 && Number.isFinite(rawStep) ? rawStep : 1;
  const exponent = Math.floor(Math.log10(safeStep));
  const power = Math.pow(10, exponent);
  const fraction = safeStep / power;

  let niceFraction: number;
  if (fraction <= 1) {
    niceFraction = 1;
  } else if (fraction <= 2) {
    niceFraction = 2;
  } else if (fraction <= 2.5) {
    niceFraction = 2.5;
  } else if (fraction <= 5) {
    niceFraction = 5;
  } else {
    niceFraction = 10;
  }
  return niceFraction * power;
}

function decimalPlacesForStep(step: number): number {
  if (!Number.isFinite(step) || step <= 0 || step >= 1) {
    return 0;
  }
  const exponent = Math.floor(Math.log10(step));
  const power = Math.pow(10, exponent);
  const fraction = step / power;
  const baseDecimals = Math.max(0, -exponent);
  const extra = Math.abs(fraction - 2.5) < 1e-9 ? 1 : 0;
  return Math.min(6, baseDecimals + extra);
}

function cleanFloat(value: number, decimals: number): number {
  const factor = Math.pow(10, Math.min(10, Math.max(decimals + 2, 6)));
  const rounded = Math.round(value * factor) / factor;
  return Object.is(rounded, -0) ? 0 : rounded;
}

function buildNiceScale(values: readonly number[]): NiceScale {
  let rawMin = Infinity;
  let rawMax = -Infinity;
  for (const v of values) {
    if (!Number.isFinite(v)) {
      continue;
    }
    if (v < rawMin) {
      rawMin = v;
    }
    if (v > rawMax) {
      rawMax = v;
    }
  }

  if (!Number.isFinite(rawMin) || !Number.isFinite(rawMax)) {
    return { min: 0, max: 100, step: 20, ticks: [0, 20, 40, 60, 80, 100] };
  }

  let rawSpan = rawMax - rawMin;
  if (rawSpan === 0) {
    rawSpan = rawMin === 0 ? 1 : Math.abs(rawMin) * 0.25;
  }

  let paddedMin = rawMin - rawSpan * 0.12;
  if (rawMin >= 0 && paddedMin < 0) {
    paddedMin = 0;
  }
  const paddedMax = rawMax + rawSpan * 0.18;

  const step = computeNiceStep((paddedMax - paddedMin) / 5);
  const decimals = decimalPlacesForStep(step);
  const min = cleanFloat(Math.floor(paddedMin / step + 1e-9) * step, decimals);
  const max = cleanFloat(Math.ceil(paddedMax / step - 1e-9) * step, decimals);

  const ticks: number[] = [];
  const count = Math.round((max - min) / step);
  for (let i = 0; i <= count; i += 1) {
    ticks.push(cleanFloat(min + i * step, decimals));
  }

  return { min, max: max > min ? max : min + step, step, ticks };
}

function formatTickValue(value: number, step: number): string {
  if (!Number.isFinite(value)) {
    return "n/a";
  }
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1000 && step >= 1) {
    return `${sign}${formatWithCommas(Math.round(abs).toString())}`;
  }
  const decimals = decimalPlacesForStep(step);
  if (decimals === 0) {
    if (abs >= 1000) {
      return `${sign}${formatWithCommas(Math.round(abs).toString())}`;
    }
    return `${sign}${Math.round(abs).toString()}`;
  }
  const fixed = abs.toFixed(decimals);
  return `${sign}${fixed}`;
}

function formatScoreValue(value: number, span: number): string {
  if (!Number.isFinite(value)) {
    return "n/a";
  }
  const sign = value < 0 ? "-" : "";
  const abs = Math.abs(value);
  if (abs >= 1000 || span >= 1000) {
    return `${sign}${formatWithCommas(Math.round(abs).toString())}`;
  }
  if (span > 0 && span < 0.05) {
    return `${sign}${abs.toFixed(4)}`;
  }
  if (span < 1.5) {
    return `${sign}${abs.toFixed(3)}`;
  }
  if (span < 10) {
    return `${sign}${abs.toFixed(2).replace(/\.00$/, "")}`;
  }
  if (abs >= 100 || Number.isInteger(value)) {
    return `${sign}${Math.round(abs).toString()}`;
  }
  return `${sign}${abs.toFixed(1).replace(/\.0$/, "")}`;
}

function formatDeltaValue(delta: number, span: number): string {
  const prefix = delta >= 0 ? "+" : "";
  return `${prefix}${formatScoreValue(delta, span)}`;
}

function computeXAxisTickIndices(count: number, maxTicks = 12): number[] {
  if (count <= 0) {
    return [];
  }
  if (count <= maxTicks) {
    return Array.from({ length: count }, (_, idx) => idx);
  }
  const step = Math.ceil((count - 1) / (maxTicks - 1));
  const indices: number[] = [];
  for (let i = 0; i < count; i += step) {
    indices.push(i);
  }
  if (indices[indices.length - 1] !== count - 1) {
    indices.push(count - 1);
  }
  return indices;
}

function buildDefaultSubtitle(
  summary: LedgerSummary,
  span: number,
): string {
  const parts: string[] = [];
  if (summary.baselineScore !== null && summary.bestScore !== null) {
    const baseStr = formatScoreValue(summary.baselineScore, span);
    const bestStr = formatScoreValue(summary.bestScore, span);
    const deltaStr =
      summary.delta !== null ? ` (${formatDeltaValue(summary.delta, span)})` : "";
    parts.push(`Baseline ${baseStr} -> Best ${bestStr}${deltaStr}`);
  } else if (summary.bestScore !== null) {
    parts.push(`Best ${formatScoreValue(summary.bestScore, span)}`);
  } else if (summary.baselineScore !== null) {
    parts.push(`Baseline ${formatScoreValue(summary.baselineScore, span)} (no passing run yet)`);
  } else {
    parts.push(`${summary.iterations} iteration${summary.iterations === 1 ? "" : "s"}`);
  }
  parts.push(`${summary.keptCount} kept`);
  parts.push(`${summary.revertedCount} reverted/vetoed`);
  return parts.join(" · ");
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

export function generateStaircaseSvg(
  entries: readonly ExperimentEntry[],
  options: PlotSvgOptions = {},
): string {
  if (entries.length === 0) {
    throw new Error(EMPTY_LEDGER_ERROR);
  }

  const width = options.width ?? DEFAULT_WIDTH;
  const height = options.height ?? DEFAULT_HEIGHT;
  const title = options.title ?? "RSI Progression";
  const metricLabel = options.metricLabel?.trim();

  const finiteScores = entries
    .map((e) => e.compositeScore)
    .filter((v) => Number.isFinite(v));
  const rawMin = finiteScores.length > 0 ? Math.min(...finiteScores) : 0;
  const rawMax = finiteScores.length > 0 ? Math.max(...finiteScores) : 100;
  const rawSpan = rawMax - rawMin;

  const summary = summarizeLedger(entries);
  const subtitle = options.subtitle ?? buildDefaultSubtitle(summary, rawSpan);
  const scale = buildNiceScale(finiteScores);

  const plotLeft = metricLabel ? 88 : 72;
  const plotRight = width - 36;
  const plotTop = 116;
  const plotBottom = height - 56;
  const plotWidth = Math.max(120, plotRight - plotLeft);
  const plotHeight = Math.max(120, plotBottom - plotTop);
  const padX =
    entries.length === 1
      ? plotWidth / 2
      : Math.min(40, Math.max(22, plotWidth * 0.045));
  const innerWidth = Math.max(1, plotWidth - padX * 2);

  const xAt = (idx: number): number => {
    if (entries.length === 1) {
      return plotLeft + plotWidth / 2;
    }
    return plotLeft + padX + (idx / (entries.length - 1)) * innerWidth;
  };

  const yAt = (score: number): number => {
    const ratio = (score - scale.min) / (scale.max - scale.min);
    return plotBottom - ratio * plotHeight;
  };

  interface PointMeta {
    index: number;
    entry: ExperimentEntry;
    x: number;
    y: number;
    runningBestBefore: number | null;
    runningBestAfter: number | null;
    improvedBest: boolean;
  }

  const points: PointMeta[] = [];
  let runningBest: number | null = null;
  let firstValidIndex = -1;

  for (let i = 0; i < entries.length; i += 1) {
    const entry = entries[i]!;
    const before = runningBest;
    let improvedBest = false;
    if (isValidScoreEntry(entry) && Number.isFinite(entry.compositeScore)) {
      if (firstValidIndex === -1) {
        firstValidIndex = i;
      }
      if (runningBest === null || entry.compositeScore > runningBest) {
        runningBest = entry.compositeScore;
        improvedBest = true;
      }
    }
    points.push({
      index: i,
      entry,
      x: xAt(i),
      y: yAt(Number.isFinite(entry.compositeScore) ? entry.compositeScore : scale.min),
      runningBestBefore: before,
      runningBestAfter: runningBest,
      improvedBest,
    });
  }

  // Build stepped staircase SVG path (H x_i V y_i) over valid running-best scores.
  let linePathD = "";
  let areaPathD = "";
  if (firstValidIndex !== -1) {
    const startPt = points[firstValidIndex]!;
    const startBestY = yAt(startPt.runningBestAfter!);
    const lineSegments: string[] = [
      `M ${roundCoord(startPt.x)} ${roundCoord(startBestY)}`,
    ];
    let lastX = startPt.x;
    let lastBestY = startBestY;

    for (let i = firstValidIndex + 1; i < points.length; i += 1) {
      const pt = points[i]!;
      const nextBestY = yAt(pt.runningBestAfter!);
      if (nextBestY !== lastBestY) {
        lineSegments.push(`H ${roundCoord(pt.x)} V ${roundCoord(nextBestY)}`);
        lastBestY = nextBestY;
      } else {
        lineSegments.push(`H ${roundCoord(pt.x)}`);
      }
      lastX = pt.x;
    }

    linePathD = lineSegments.join(" ");
    areaPathD = `${linePathD} V ${roundCoord(plotBottom)} H ${roundCoord(startPt.x)} Z`;
  }

  const lines: string[] = [];
  lines.push(
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${escapeXml(title)}">`,
  );
  lines.push(`  <defs>`);
  lines.push(
    `    <linearGradient id="rsi-area-grad" x1="0" y1="0" x2="0" y2="1">`,
  );
  lines.push(
    `      <stop offset="0%" stop-color="${THEME.emerald}" stop-opacity="0.22" />`,
  );
  lines.push(
    `      <stop offset="100%" stop-color="${THEME.emerald}" stop-opacity="0.01" />`,
  );
  lines.push(`    </linearGradient>`);
  lines.push(
    `    <filter id="rsi-glow" x="-60%" y="-60%" width="220%" height="220%">`,
  );
  lines.push(
    `      <feGaussianBlur stdDeviation="2.5" result="blur" />`,
  );
  lines.push(`      <feMerge>`);
  lines.push(`        <feMergeNode in="blur" />`);
  lines.push(`        <feMergeNode in="SourceGraphic" />`);
  lines.push(`      </feMerge>`);
  lines.push(`    </filter>`);
  lines.push(`    <clipPath id="rsi-plot-clip">`);
  lines.push(
    `      <rect x="${plotLeft}" y="${plotTop - 2}" width="${plotWidth}" height="${plotHeight + 4}" />`,
  );
  lines.push(`    </clipPath>`);
  lines.push(`  </defs>`);

  // Card background and subtle border.
  lines.push(
    `  <rect x="0.5" y="0.5" width="${width - 1}" height="${height - 1}" rx="12" fill="${THEME.bg}" stroke="${THEME.grid}" stroke-width="1" />`,
  );

  const fontStack =
    "-apple-system, BlinkMacSystemFont, &apos;Segoe UI&apos;, Inter, Helvetica, Arial, sans-serif";

  // Header: title, subtitle, and compact legend row.
  lines.push(`  <g font-family="${fontStack}">`);
  lines.push(
    `    <text x="32" y="39" fill="${THEME.text}" font-size="18" font-weight="700" letter-spacing="-0.01em">${escapeXml(title)}</text>`,
  );
  lines.push(
    `    <text x="32" y="61" fill="${THEME.muted}" font-size="12.5" font-weight="500">${escapeXml(subtitle)}</text>`,
  );

  // Legend row (left-aligned to avoid colliding with long titles).
  const legendY = 85;
  lines.push(`    <g font-size="11.5" fill="${THEME.muted}">`);
  lines.push(
    `      <line x1="32" y1="${legendY}" x2="52" y2="${legendY}" stroke="${THEME.emerald}" stroke-width="2.5" stroke-linecap="round" />`,
  );
  lines.push(
    `      <text x="58" y="${legendY + 4}">Best staircase</text>`,
  );
  lines.push(
    `      <circle cx="164" cy="${legendY}" r="4.5" fill="${THEME.emerald}" stroke="${THEME.bg}" stroke-width="1.2" />`,
  );
  lines.push(`      <text x="175" y="${legendY + 4}">Kept</text>`);
  lines.push(
    `      <circle cx="228" cy="${legendY}" r="4.5" fill="${THEME.emerald}" stroke="${THEME.bg}" stroke-width="1.2" />`,
  );
  lines.push(
    `      <circle cx="228" cy="${legendY}" r="7" fill="none" stroke="${THEME.emerald}" stroke-opacity="0.45" stroke-width="1.2" />`,
  );
  lines.push(`      <text x="241" y="${legendY + 4}">Baseline</text>`);
  lines.push(`      <g stroke="${THEME.red}" stroke-width="2.1" stroke-linecap="round">`);
  lines.push(
    `        <line x1="312" y1="${legendY - 4}" x2="320" y2="${legendY + 4}" />`,
  );
  lines.push(
    `        <line x1="320" y1="${legendY - 4}" x2="312" y2="${legendY + 4}" />`,
  );
  lines.push(`      </g>`);
  lines.push(
    `      <text x="328" y="${legendY + 4}">Reverted / Vetoed</text>`,
  );
  lines.push(`    </g>`);
  lines.push(
    `    <line x1="32" y1="100" x2="${width - 32}" y2="100" stroke="${THEME.grid}" stroke-width="1" />`,
  );

  // Horizontal gridlines and Y-axis tick labels.
  for (const tick of scale.ticks) {
    const y = yAt(tick);
    if (y < plotTop - 1 || y > plotBottom + 1) {
      continue;
    }
    const isZeroOrBottom = Math.abs(y - plotBottom) < 0.5;
    lines.push(
      `    <line x1="${plotLeft}" y1="${roundCoord(y)}" x2="${plotRight}" y2="${roundCoord(y)}" stroke="${isZeroOrBottom ? THEME.axis : THEME.grid}" stroke-width="1" />`,
    );
    lines.push(
      `    <text x="${plotLeft - 10}" y="${roundCoord(y + 4)}" fill="${THEME.muted}" font-size="11" text-anchor="end">${escapeXml(formatTickValue(tick, scale.step))}</text>`,
    );
  }

  // Optional Y-axis metric label.
  if (metricLabel) {
    const midY = (plotTop + plotBottom) / 2;
    lines.push(
      `    <text x="24" y="${roundCoord(midY)}" fill="${THEME.muted}" font-size="11.5" font-weight="500" text-anchor="middle" transform="rotate(-90 24 ${roundCoord(midY)})">${escapeXml(metricLabel)}</text>`,
    );
  }

  // Plot border baseline (X-axis) and subtle left guide.
  lines.push(
    `    <line x1="${plotLeft}" y1="${plotTop}" x2="${plotLeft}" y2="${plotBottom}" stroke="${THEME.grid}" stroke-width="1" />`,
  );
  lines.push(
    `    <line x1="${plotLeft}" y1="${plotBottom}" x2="${plotRight}" y2="${plotBottom}" stroke="${THEME.axis}" stroke-width="1.2" />`,
  );

  // X-axis tick marks and iteration labels.
  const xTickIndices = computeXAxisTickIndices(entries.length);
  for (const idx of xTickIndices) {
    const entry = entries[idx]!;
    const x = xAt(idx);
    lines.push(
      `    <line x1="${roundCoord(x)}" y1="${plotBottom}" x2="${roundCoord(x)}" y2="${plotBottom + 5}" stroke="${THEME.axis}" stroke-width="1" />`,
    );
    lines.push(
      `    <text x="${roundCoord(x)}" y="${plotBottom + 20}" fill="${THEME.muted}" font-size="11" text-anchor="middle">${escapeXml(String(entry.iteration))}</text>`,
    );
  }
  lines.push(
    `    <text x="${roundCoord((plotLeft + plotRight) / 2)}" y="${height - 16}" fill="${THEME.subtle}" font-size="11.5" font-weight="500" text-anchor="middle">Iteration</text>`,
  );

  // Staircase gradient area fill and line.
  if (linePathD) {
    lines.push(`    <g clip-path="url(#rsi-plot-clip)">`);
    lines.push(`      <path d="${areaPathD}" fill="url(#rsi-area-grad)" />`);
    lines.push(
      `      <path d="${linePathD}" fill="none" stroke="${THEME.emerald}" stroke-width="2.6" stroke-linejoin="round" stroke-linecap="round" />`,
    );
    lines.push(`    </g>`);
  }

  // Dashed stems for REVERT / OUTER_ESCALATE markers connecting to the running staircase.
  for (const pt of points) {
    if (!isRejectedEntry(pt.entry)) {
      continue;
    }
    const refBest = pt.runningBestBefore ?? pt.runningBestAfter;
    if (refBest === null) {
      continue;
    }
    const refY = yAt(refBest);
    if (Math.abs(pt.y - refY) > 4) {
      lines.push(
        `    <line x1="${roundCoord(pt.x)}" y1="${roundCoord(pt.y)}" x2="${roundCoord(pt.x)}" y2="${roundCoord(refY)}" stroke="${THEME.red}" stroke-opacity="0.5" stroke-width="1.3" stroke-dasharray="3 3" />`,
      );
    }
  }

  // Markers and value labels.
  const showAllPassLabels = entries.length <= 18;
  for (const pt of points) {
    const { entry, x, y } = pt;
    const scoreText = formatScoreValue(entry.compositeScore, rawSpan);

    if (entry.decision === "BASELINE" && isPassingBaseline(entry)) {
      lines.push(
        `    <circle cx="${roundCoord(x)}" cy="${roundCoord(y)}" r="8" fill="${THEME.emerald}" fill-opacity="0.2" stroke="${THEME.emerald}" stroke-opacity="0.55" stroke-width="1.3" />`,
      );
      lines.push(
        `    <circle cx="${roundCoord(x)}" cy="${roundCoord(y)}" r="4.6" fill="${THEME.emerald}" stroke="${THEME.bg}" stroke-width="1.4" filter="url(#rsi-glow)" />`,
      );
      const labelY = clamp(y - 13, plotTop + 10, plotBottom - 8);
      lines.push(
        `    <text x="${roundCoord(x)}" y="${roundCoord(labelY)}" fill="${THEME.emerald}" font-size="10.5" font-weight="600" text-anchor="middle">${escapeXml(scoreText)}</text>`,
      );
      continue;
    }

    if (entry.decision === "BASELINE") {
      // Failing baseline: amber dot labeled "baseline".
      lines.push(
        `    <circle cx="${roundCoord(x)}" cy="${roundCoord(y)}" r="8.5" fill="${THEME.amber}" fill-opacity="0.22" />`,
      );
      lines.push(
        `    <circle cx="${roundCoord(x)}" cy="${roundCoord(y)}" r="5" fill="${THEME.amber}" stroke="${THEME.bg}" stroke-width="1.4" />`,
      );
      const labelAbove = y - 13 >= plotTop + 10;
      const labelY = labelAbove ? y - 12 : y + 18;
      lines.push(
        `    <text x="${roundCoord(x)}" y="${roundCoord(labelY)}" fill="${THEME.amber}" font-size="10.5" font-weight="600" text-anchor="middle">baseline</text>`,
      );
      continue;
    }

    if (entry.decision === "KEEP") {
      lines.push(
        `    <circle cx="${roundCoord(x)}" cy="${roundCoord(y)}" r="7.5" fill="${THEME.emerald}" fill-opacity="0.18" />`,
      );
      lines.push(
        `    <circle cx="${roundCoord(x)}" cy="${roundCoord(y)}" r="4.5" fill="${THEME.emerald}" stroke="${THEME.bg}" stroke-width="1.4" filter="url(#rsi-glow)" />`,
      );
      if (showAllPassLabels || pt.improvedBest || pt.index === entries.length - 1) {
        const labelY = clamp(y - 12, plotTop + 10, plotBottom - 8);
        lines.push(
          `    <text x="${roundCoord(x)}" y="${roundCoord(labelY)}" fill="${THEME.text}" font-size="10.5" font-weight="600" text-anchor="middle">${escapeXml(scoreText)}</text>`,
        );
      }
      continue;
    }

    // REVERT or OUTER_ESCALATE: red × marker with "veto" / "revert" tag.
    const r = 5;
    lines.push(
      `    <g class="rsi-marker-reject">`,
    );
    lines.push(
      `      <circle cx="${roundCoord(x)}" cy="${roundCoord(y)}" r="8" fill="${THEME.red}" fill-opacity="0.14" />`,
    );
    lines.push(
      `      <line x1="${roundCoord(x - r)}" y1="${roundCoord(y - r)}" x2="${roundCoord(x + r)}" y2="${roundCoord(y + r)}" stroke="${THEME.red}" stroke-width="2.4" stroke-linecap="round" />`,
    );
    lines.push(
      `      <line x1="${roundCoord(x + r)}" y1="${roundCoord(y - r)}" x2="${roundCoord(x - r)}" y2="${roundCoord(y + r)}" stroke="${THEME.red}" stroke-width="2.4" stroke-linecap="round" />`,
    );
    const tag = entry.failedGuardrails.length > 0 ? "veto" : "revert";
    const refBest = pt.runningBestBefore ?? pt.runningBestAfter;
    const isAboveBest = refBest === null || entry.compositeScore >= refBest;
    const preferAbove = isAboveBest;
    let tagY: number;
    if (preferAbove && y - 12 >= plotTop + 10) {
      tagY = y - 12;
    } else if (y + 18 <= plotBottom - 4) {
      tagY = y + 18;
    } else {
      tagY = clamp(y - 12, plotTop + 10, plotBottom - 4);
    }
    lines.push(
      `      <text x="${roundCoord(x)}" y="${roundCoord(tagY)}" fill="${THEME.red}" font-size="10" font-weight="600" text-anchor="middle">${tag}</text>`,
    );
    lines.push(`    </g>`);
  }

  // Subtle corner attribution.
  lines.push(
    `    <text x="${width - 32}" y="${height - 16}" fill="${THEME.subtle}" font-size="10.5" text-anchor="end">rsi-anything</text>`,
  );
  lines.push(`  </g>`);
  lines.push(`</svg>`);
  return `${lines.join("\n")}\n`;
}

export function plotWorkspace(
  paths: WorkspacePaths,
  options: PlotWorkspaceOptions = {},
): PlotWorkspaceResult {
  assertWorkspaceInitialized(paths);
  const config = readJson<RsiConfig>(paths.configPath);
  const entries = readJsonl<ExperimentEntry>(paths.ledgerPath);
  if (entries.length === 0) {
    throw new Error(EMPTY_LEDGER_ERROR);
  }

  const outPath = options.outPath?.trim();
  const svgPath = outPath
    ? path.isAbsolute(outPath)
      ? outPath
      : path.resolve(paths.rootDir, outPath)
    : path.join(paths.rsiDir, "progression.svg");

  const title = options.title ?? `${config.name} — RSI Progression`;
  const svg = generateStaircaseSvg(entries, {
    title,
    metricLabel: options.metricLabel,
  });
  atomicWriteFile(svgPath, svg);

  const summary = summarizeLedger(entries);
  return {
    svgPath,
    iterations: summary.iterations,
    keptCount: summary.keptCount,
    revertedCount: summary.revertedCount,
    baselineScore: summary.baselineScore,
    bestScore: summary.bestScore,
    delta: summary.delta,
  };
}
