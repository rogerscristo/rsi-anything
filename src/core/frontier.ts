import fs from "node:fs";
import path from "node:path";
import type {
  BestConfigFile,
  Decision,
  ExperimentEntry,
  TieBreakDirection,
} from "../types.js";
import {
  assertWorkspaceInitialized,
  getWorkspacePaths,
  readJsonIfExists,
  readJsonl,
} from "./storage.js";

const FLOAT_EPSILON = 1e-12;

export interface ComputeFrontierOptions {
  xMetric?: string;
  xDirection?: TieBreakDirection;
  yMetric?: string;
  yDirection?: TieBreakDirection;
  topK?: number;
  includeInvalid?: boolean;
}

export interface WorkspaceFrontierOptions extends ComputeFrontierOptions {
  dir?: string;
}

export interface FrontierEntry {
  iteration: number;
  label?: string;
  decision: Decision;
  parentIteration?: number;
  compositeScore: number;
  xValue: number | null;
  yValue: number | null;
  metrics: Record<string, number>;
  failedGuardrails: string[];
  snapshotAvailable?: boolean;
}

export interface FrontierResult {
  xMetric: string;
  xDirection: TieBreakDirection;
  yMetric: string;
  yDirection: TieBreakDirection;
  totalEntries: number;
  eligibleEntries: number;
  paretoFront: FrontierEntry[];
  topCandidates: FrontierEntry[];
  diverseCandidates?: FrontierEntry[];
}

function readMetricValue(entry: ExperimentEntry, metricName: string): number | null {
  const raw =
    metricName === "compositeScore"
      ? entry.compositeScore
      : entry.metrics[metricName];
  return typeof raw === "number" && Number.isFinite(raw) ? raw : null;
}

function isBetterOrEqual(
  a: number,
  b: number,
  direction: TieBreakDirection,
): boolean {
  return direction === "min"
    ? a <= b + FLOAT_EPSILON
    : a + FLOAT_EPSILON >= b;
}

function isStrictlyBetter(
  a: number,
  b: number,
  direction: TieBreakDirection,
): boolean {
  return direction === "min"
    ? a < b - FLOAT_EPSILON
    : a > b + FLOAT_EPSILON;
}

function compareMetricBestFirst(
  a: number | null,
  b: number | null,
  direction: TieBreakDirection,
): number {
  if (a === null && b === null) {
    return 0;
  }
  if (a === null) {
    return 1;
  }
  if (b === null) {
    return -1;
  }
  if (Math.abs(a - b) <= FLOAT_EPSILON) {
    return 0;
  }
  return direction === "min" ? a - b : b - a;
}

function compareByObjectives(
  a: FrontierEntry,
  b: FrontierEntry,
  yDirection: TieBreakDirection,
  xDirection: TieBreakDirection,
): number {
  const yCmp = compareMetricBestFirst(a.yValue, b.yValue, yDirection);
  if (yCmp !== 0) {
    return yCmp;
  }
  const xCmp = compareMetricBestFirst(a.xValue, b.xValue, xDirection);
  if (xCmp !== 0) {
    return xCmp;
  }
  return a.iteration - b.iteration;
}

function dominates(
  a: FrontierEntry & { xValue: number; yValue: number },
  b: FrontierEntry & { xValue: number; yValue: number },
  xDirection: TieBreakDirection,
  yDirection: TieBreakDirection,
): boolean {
  return (
    isBetterOrEqual(a.xValue, b.xValue, xDirection) &&
    isBetterOrEqual(a.yValue, b.yValue, yDirection) &&
    (isStrictlyBetter(a.xValue, b.xValue, xDirection) ||
      isStrictlyBetter(a.yValue, b.yValue, yDirection))
  );
}

export function computeFrontier(
  entries: readonly ExperimentEntry[],
  options: ComputeFrontierOptions = {},
): FrontierResult {
  const xMetric = options.xMetric?.trim() || "runtime_ms";
  const xDirection: TieBreakDirection = options.xDirection ?? "min";
  const yMetric = options.yMetric?.trim() || "compositeScore";
  const yDirection: TieBreakDirection = options.yDirection ?? "max";
  const topK = options.topK ?? 5;
  const includeInvalid = options.includeInvalid ?? false;

  if (xDirection !== "min" && xDirection !== "max") {
    throw new Error(
      `Invalid xDirection "${String(xDirection)}". Expected "min" or "max".`,
    );
  }
  if (yDirection !== "min" && yDirection !== "max") {
    throw new Error(
      `Invalid yDirection "${String(yDirection)}". Expected "min" or "max".`,
    );
  }
  if (!Number.isInteger(topK) || topK < 0) {
    throw new Error(
      `Invalid topK "${String(topK)}". Expected a non-negative integer.`,
    );
  }

  const eligible: FrontierEntry[] = [];
  for (const entry of entries) {
    if (!includeInvalid && entry.failedGuardrails.length > 0) {
      continue;
    }
    eligible.push({
      iteration: entry.iteration,
      label: entry.label,
      decision: entry.decision,
      parentIteration: entry.parentIteration,
      compositeScore: entry.compositeScore,
      xValue: readMetricValue(entry, xMetric),
      yValue: readMetricValue(entry, yMetric),
      metrics: entry.metrics,
      failedGuardrails: [...entry.failedGuardrails],
    });
  }

  const withBothAxes = eligible.filter(
    (item): item is FrontierEntry & { xValue: number; yValue: number } =>
      item.xValue !== null && item.yValue !== null,
  );

  const paretoFront = withBothAxes
    .filter(
      (candidate, idx) =>
        !withBothAxes.some(
          (other, otherIdx) =>
            otherIdx !== idx && dominates(other, candidate, xDirection, yDirection),
        ),
    )
    .sort((a, b) => compareByObjectives(a, b, yDirection, xDirection));

  const topCandidates = [...eligible]
    .sort((a, b) => compareByObjectives(a, b, yDirection, xDirection))
    .slice(0, topK);

  return {
    xMetric,
    xDirection,
    yMetric,
    yDirection,
    totalEntries: entries.length,
    eligibleEntries: eligible.length,
    paretoFront,
    topCandidates,
  };
}

function selectDiverseCandidates(
  paretoFront: readonly FrontierEntry[],
  bestIteration: number | null,
  rsiDir: string,
): FrontierEntry[] {
  const nonBest = paretoFront
    .filter((entry) => entry.iteration !== bestIteration)
    .map((entry) => ({
      ...entry,
      snapshotAvailable: fs.existsSync(
        path.join(rsiDir, "snapshots", `iter_${entry.iteration}`),
      ),
    }));
  if (nonBest.length <= 1) {
    return nonBest;
  }

  const allWithCoords = paretoFront.filter(
    (e): e is FrontierEntry & { xValue: number; yValue: number } =>
      e.xValue !== null && e.yValue !== null,
  );
  const xs = allWithCoords.map((e) => e.xValue);
  const ys = allWithCoords.map((e) => e.yValue);
  const xSpan = xs.length > 0 ? Math.max(...xs) - Math.min(...xs) : 0;
  const ySpan = ys.length > 0 ? Math.max(...ys) - Math.min(...ys) : 0;
  const xMin = xs.length > 0 ? Math.min(...xs) : 0;
  const yMin = ys.length > 0 ? Math.min(...ys) : 0;

  const normDist = (a: FrontierEntry, b: FrontierEntry): number => {
    const ax = a.xValue !== null && xSpan > 0 ? (a.xValue - xMin) / xSpan : 0;
    const ay = a.yValue !== null && ySpan > 0 ? (a.yValue - yMin) / ySpan : 0;
    const bx = b.xValue !== null && xSpan > 0 ? (b.xValue - xMin) / xSpan : 0;
    const by = b.yValue !== null && ySpan > 0 ? (b.yValue - yMin) / ySpan : 0;
    return Math.hypot(ax - bx, ay - by);
  };

  const selected: FrontierEntry[] = [];
  const anchors: FrontierEntry[] = [];
  const bestEntry = paretoFront.find((e) => e.iteration === bestIteration);
  if (bestEntry) {
    anchors.push(bestEntry);
  }
  const remaining = [...nonBest];
  while (remaining.length > 0) {
    let bestIdx = 0;
    let bestScore = -1;
    let bestHasSnap = remaining[0]?.snapshotAvailable ? 1 : 0;
    for (let i = 0; i < remaining.length; i += 1) {
      const candidate = remaining[i];
      if (!candidate) {
        continue;
      }
      const hasSnap = candidate.snapshotAvailable ? 1 : 0;
      const dist =
        anchors.length === 0
          ? 0
          : Math.min(...anchors.map((anchor) => normDist(candidate, anchor)));
      if (hasSnap > bestHasSnap || (hasSnap === bestHasSnap && dist > bestScore)) {
        bestHasSnap = hasSnap;
        bestScore = dist;
        bestIdx = i;
      }
    }
    const [picked] = remaining.splice(bestIdx, 1);
    if (picked) {
      selected.push(picked);
      anchors.push(picked);
    }
  }
  return selected;
}

export function getWorkspaceFrontier(
  options: WorkspaceFrontierOptions = {},
): FrontierResult {
  const paths = getWorkspacePaths(options.dir);
  assertWorkspaceInitialized(paths);
  const ledger = readJsonl<ExperimentEntry>(paths.ledgerPath);
  const bestConfig = readJsonIfExists<BestConfigFile>(paths.bestConfigPath);
  const result = computeFrontier(ledger, options);
  const diverseCandidates = selectDiverseCandidates(
    result.paretoFront,
    bestConfig?.iteration ?? null,
    paths.rsiDir,
  );
  return {
    ...result,
    diverseCandidates,
  };
}
