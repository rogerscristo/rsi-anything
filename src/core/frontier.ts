import type { Decision, ExperimentEntry, TieBreakDirection } from "../types.js";
import {
  assertWorkspaceInitialized,
  getWorkspacePaths,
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

export function getWorkspaceFrontier(
  options: WorkspaceFrontierOptions = {},
): FrontierResult {
  const paths = getWorkspacePaths(options.dir);
  assertWorkspaceInitialized(paths);
  const ledger = readJsonl<ExperimentEntry>(paths.ledgerPath);
  return computeFrontier(ledger, options);
}
