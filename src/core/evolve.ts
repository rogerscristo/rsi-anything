import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import type {
  BestConfigFile,
  ExperimentEntry,
  IslandArchiveState,
  IslandState,
  RsiConfig,
} from "../types.js";
import { computeTotalViolationMagnitude } from "./decision.js";
import { IslandArchiveStateSchema } from "./schemas.js";
import {
  assertWorkspaceInitialized,
  atomicWriteJson,
  copyFileAtomic,
  getWorkspacePaths,
  normalizeTrackedFiles,
  nowIso,
  readJson,
  readJsonIfExists,
  resolveTrackedFilePath,
} from "./storage.js";

const DEFAULT_ISLAND_COUNT = 3;
const MAX_ISLAND_COUNT = 32;
const STAGNATION_THRESHOLD = 4;
const FLOAT_EPSILON = 1e-12;
const SAFE_ISLAND_ID_REGEX = /^[a-zA-Z0-9][a-zA-Z0-9_-]*$/;

const DEFAULT_STRATEGIES = [
  "Explore algorithmic and structural variations",
  "Optimize runtime latency and memory efficiency",
  "Simplify logic and improve edge-case robustness",
  "Combine alternative heuristics and parameterization",
  "Push boundary accuracy and tighten invariant checks",
];

export interface InitIslandsOptions {
  count?: number;
  labels?: readonly string[];
  strategies?: readonly string[];
  trackedFiles?: readonly string[];
  force?: boolean;
}

export interface IslandRecordResult {
  state: IslandArchiveState;
  island: IslandState;
  improved: boolean;
  revertedFiles: string[];
  snapshotSaved: boolean;
}

export interface CrossoverParent {
  islandId: string;
  label: string;
  strategyHint: string;
  bestIter: number | null;
  bestScore: number | null;
  bestValid: boolean;
  bestFailedGuardrails: number;
  bestViolationMagnitude: number;
  runtimeMs: number | null;
  codeSizeBytes: number;
  artifactSha256: string | null;
  snapshotDir: string;
  snapshotAbsDir: string;
  snapshotFiles: string[];
  excelsAt: string[];
}

export interface CrossoverSelection {
  generation: number;
  parents: CrossoverParent[];
  distinctArtifacts: boolean;
  diversityScore: number;
  synthesisBrief: string;
}

export interface CheckoutIslandResult {
  islandId: string;
  label: string;
  bestIter: number | null;
  bestScore: number | null;
  restoredFiles: string[];
  source: string;
}

export type EvolveNextAction =
  | "explore_island"
  | "crossover_ready"
  | "polish_global_best";

export interface EvolveStatus {
  initialized: boolean;
  generation: number;
  totalEvals: number;
  islandCount: number;
  evaluatedIslands: number;
  validIslands: number;
  uniqueArtifacts: number;
  leaderboard: IslandState[];
  diversitySpread: {
    scoreSpan: number | null;
    runtimeSpanMs: number | null;
    codeSizeSpanBytes: number;
    uniqueArtifactRatio: number;
  };
  globalBest: {
    iteration: number;
    compositeScore: number;
    islandIds: string[];
  } | null;
  recommendedNextAction: EvolveNextAction;
  recommendedIslandId: string | null;
  recommendationReason: string;
  crossoverHistory: IslandArchiveState["crossoverHistory"];
}

export function getIslandsDir(rootDir?: string): string {
  return path.join(getWorkspacePaths(rootDir).rsiDir, "islands");
}

export function getIslandsStatePath(rootDir?: string): string {
  return path.join(getIslandsDir(rootDir), "state.json");
}

function assertValidIslandId(islandId: string): string {
  const trimmed = islandId.trim();
  if (!SAFE_ISLAND_ID_REGEX.test(trimmed)) {
    throw new Error(
      `Invalid island id "${islandId}". Use alphanumeric characters, dashes, or underscores.`,
    );
  }
  return trimmed;
}

function getIslandSnapshotDir(rootDir: string, islandId: string): string {
  const safeId = assertValidIslandId(islandId);
  return path.join(getIslandsDir(rootDir), safeId, "workspace");
}

function toPosixRelative(rootDir: string, targetPath: string): string {
  return path.relative(rootDir, targetPath).split(path.sep).join("/");
}

function collectFilesRecursive(
  baseDir: string,
  currentDir: string,
  out: string[],
): void {
  if (!fs.existsSync(currentDir) || !fs.statSync(currentDir).isDirectory()) {
    return;
  }
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    const absPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectFilesRecursive(baseDir, absPath, out);
    } else if (entry.isFile()) {
      out.push(path.relative(baseDir, absPath).split(path.sep).join("/"));
    }
  }
}

function resolveTrackedList(
  rootDir: string,
  overrideFiles?: readonly string[],
): string[] {
  if (overrideFiles !== undefined) {
    return normalizeTrackedFiles(rootDir, overrideFiles);
  }
  const paths = getWorkspacePaths(rootDir);
  const config = readJsonIfExists<RsiConfig>(paths.configPath);
  if (config?.trackedFiles && config.trackedFiles.length > 0) {
    return normalizeTrackedFiles(rootDir, config.trackedFiles);
  }
  return [];
}

function computeTrackedArtifactStats(
  rootDir: string,
  trackedFiles: readonly string[],
): { codeSizeBytes: number; artifactSha256: string | null } {
  const sorted = [...trackedFiles].sort();
  let codeSizeBytes = 0;
  let hasAnyFile = false;
  const hash = crypto.createHash("sha256");

  for (const rel of sorted) {
    const resolved = resolveTrackedFilePath(rootDir, rel);
    if (!fs.existsSync(resolved.abs) || !fs.statSync(resolved.abs).isFile()) {
      continue;
    }
    const buf = fs.readFileSync(resolved.abs);
    codeSizeBytes += buf.byteLength;
    hash.update(`FILE:${resolved.rel}\0`, "utf8");
    hash.update(buf);
    hash.update("\n", "utf8");
    hasAnyFile = true;
  }

  return {
    codeSizeBytes,
    artifactSha256: hasAnyFile ? hash.digest("hex") : null,
  };
}

function snapshotTrackedFiles(
  rootDir: string,
  snapshotAbsDir: string,
  trackedFiles: readonly string[],
): boolean {
  let savedAny = false;
  fs.mkdirSync(snapshotAbsDir, { recursive: true });
  for (const rel of trackedFiles) {
    const resolved = resolveTrackedFilePath(rootDir, rel);
    if (!fs.existsSync(resolved.abs) || !fs.statSync(resolved.abs).isFile()) {
      continue;
    }
    const dest = path.join(snapshotAbsDir, ...resolved.rel.split("/"));
    copyFileAtomic(resolved.abs, dest);
    savedAny = true;
  }
  return savedAny;
}

function restoreSnapshotDir(
  rootDir: string,
  snapshotAbsDir: string,
): string[] {
  if (!fs.existsSync(snapshotAbsDir) || !fs.statSync(snapshotAbsDir).isDirectory()) {
    return [];
  }
  const relFiles: string[] = [];
  collectFilesRecursive(snapshotAbsDir, snapshotAbsDir, relFiles);
  relFiles.sort();

  const restored: string[] = [];
  for (const rel of relFiles) {
    const resolved = resolveTrackedFilePath(rootDir, rel);
    const src = path.join(snapshotAbsDir, ...rel.split("/"));
    copyFileAtomic(src, resolved.abs);
    restored.push(resolved.rel);
  }
  return restored;
}

function extractRuntimeMs(metrics: Record<string, number>): number | null {
  const candidates = [
    metrics.runtime_ms,
    metrics.latency_ms,
    metrics.duration_ms,
    metrics.eval_ms,
  ];
  for (const val of candidates) {
    if (typeof val === "number" && Number.isFinite(val)) {
      return val;
    }
  }
  return null;
}

export function loadIslandState(rootDir?: string): IslandArchiveState {
  const paths = getWorkspacePaths(rootDir);
  assertWorkspaceInitialized(paths);
  const statePath = getIslandsStatePath(paths.rootDir);
  if (!fs.existsSync(statePath)) {
    throw new Error(
      `Islands not initialized at ${statePath}. Run "rsi evolve init" first.`,
    );
  }
  const raw = readJson<unknown>(statePath);
  const parsed = IslandArchiveStateSchema.safeParse(raw);
  if (!parsed.success) {
    throw new Error(
      `Invalid island state schema at ${statePath}: ${parsed.error.issues
        .map((i) => `${i.path.join(".") || "(root)"}: ${i.message}`)
        .join("; ")}`,
    );
  }
  return parsed.data;
}

export function saveIslandState(
  rootDir: string | undefined,
  state: IslandArchiveState,
): void {
  const paths = getWorkspacePaths(rootDir);
  state.updatedAt = nowIso();
  atomicWriteJson(getIslandsStatePath(paths.rootDir), state);
}

export function initIslands(
  rootDir: string | undefined,
  options: InitIslandsOptions = {},
): IslandArchiveState {
  const paths = getWorkspacePaths(rootDir);
  assertWorkspaceInitialized(paths);

  const count = options.count ?? DEFAULT_ISLAND_COUNT;
  if (!Number.isInteger(count) || count < 1 || count > MAX_ISLAND_COUNT) {
    throw new Error(
      `Invalid island count: ${String(count)}. Expected an integer between 1 and ${MAX_ISLAND_COUNT}.`,
    );
  }

  const statePath = getIslandsStatePath(paths.rootDir);
  if (fs.existsSync(statePath) && !options.force) {
    throw new Error(
      `Islands already initialized at ${statePath}. Pass --force (or force: true) to reinitialize.`,
    );
  }

  const trackedFiles = resolveTrackedList(paths.rootDir, options.trackedFiles);
  const stats = computeTrackedArtifactStats(paths.rootDir, trackedFiles);
  const timestamp = nowIso();

  const islands: IslandState[] = [];
  for (let i = 0; i < count; i += 1) {
    const idx = i + 1;
    const id = `island-${idx}`;
    const label = options.labels?.[i]?.trim() || `Island ${idx}`;
    const strategyHint =
      options.strategies?.[i]?.trim() ||
      DEFAULT_STRATEGIES[i % DEFAULT_STRATEGIES.length]!;
    const snapshotAbsDir = getIslandSnapshotDir(paths.rootDir, id);
    if (options.force && fs.existsSync(snapshotAbsDir)) {
      fs.rmSync(snapshotAbsDir, { recursive: true, force: true });
    }
    fs.mkdirSync(snapshotAbsDir, { recursive: true });
    snapshotTrackedFiles(paths.rootDir, snapshotAbsDir, trackedFiles);

    islands.push({
      id,
      label,
      strategyHint,
      parentIter: null,
      bestIter: null,
      bestScore: null,
      bestValid: false,
      bestFailedGuardrails: 0,
      bestViolationMagnitude: 0,
      runtimeMs: null,
      evalCount: 0,
      codeSizeBytes: stats.codeSizeBytes,
      artifactSha256: stats.artifactSha256,
      snapshotDir: toPosixRelative(paths.rootDir, snapshotAbsDir),
      stagnationCount: 0,
      status: "active",
      updatedAt: timestamp,
    });
  }

  const state: IslandArchiveState = {
    version: 1,
    generation: 0,
    totalEvals: 0,
    islands,
    crossoverHistory: [],
    updatedAt: timestamp,
  };

  saveIslandState(paths.rootDir, state);
  return state;
}

function isCandidateBetterThanIsland(
  island: IslandState,
  candidate: {
    valid: boolean;
    failedGuardrails: number;
    violationMagnitude: number;
    score: number;
    runtimeMs: number | null;
    codeSizeBytes: number;
  },
  minImprovementDelta: number,
): boolean {
  if (island.bestIter === null) {
    return true;
  }
  if (candidate.valid && !island.bestValid) {
    return true;
  }
  if (!candidate.valid && island.bestValid) {
    return false;
  }

  if (candidate.valid && island.bestValid) {
    const bestScore = island.bestScore ?? -Infinity;
    if (candidate.score > bestScore + minImprovementDelta + FLOAT_EPSILON) {
      return true;
    }
    if (
      Math.abs(candidate.score - bestScore) <= FLOAT_EPSILON &&
      candidate.runtimeMs !== null &&
      island.runtimeMs !== null &&
      candidate.runtimeMs < island.runtimeMs - FLOAT_EPSILON
    ) {
      return true;
    }
    if (
      Math.abs(candidate.score - bestScore) <= FLOAT_EPSILON &&
      (candidate.runtimeMs === null ||
        island.runtimeMs === null ||
        Math.abs(candidate.runtimeMs - island.runtimeMs) <= FLOAT_EPSILON) &&
      candidate.codeSizeBytes < island.codeSizeBytes
    ) {
      return true;
    }
    return false;
  }

  // Both invalid: Deb's feasibility rule with continuous violationMagnitude.
  if (candidate.failedGuardrails < island.bestFailedGuardrails) {
    return true;
  }
  if (candidate.failedGuardrails > island.bestFailedGuardrails) {
    return false;
  }
  if (candidate.violationMagnitude < island.bestViolationMagnitude - FLOAT_EPSILON) {
    return true;
  }
  if (candidate.violationMagnitude > island.bestViolationMagnitude + FLOAT_EPSILON) {
    return false;
  }
  const bestScore = island.bestScore ?? -Infinity;
  return candidate.score > bestScore + minImprovementDelta + FLOAT_EPSILON;
}

export function recordIslandIteration(
  rootDir: string | undefined,
  islandId: string,
  iterRecord: ExperimentEntry,
  trackedFiles?: readonly string[],
  options: { revertOnNonImprove?: boolean; minImprovementDelta?: number } = {},
): IslandRecordResult {
  const paths = getWorkspacePaths(rootDir);
  assertWorkspaceInitialized(paths);

  const safeId = assertValidIslandId(islandId);
  const state = loadIslandState(paths.rootDir);
  const island = state.islands.find((item) => item.id === safeId);
  if (!island) {
    throw new Error(
      `Island "${safeId}" not found. Available islands: ${state.islands.map((i) => i.id).join(", ")}.`,
    );
  }

  const config = readJsonIfExists<RsiConfig>(paths.configPath);
  const minDelta = options.minImprovementDelta ?? config?.minImprovementDelta ?? 0;
  const resolvedTracked = resolveTrackedList(paths.rootDir, trackedFiles);
  const stats = computeTrackedArtifactStats(paths.rootDir, resolvedTracked);
  const failedGuardrailCount = iterRecord.failedGuardrails.length;
  const valid = failedGuardrailCount === 0;
  const failedObjects = iterRecord.guardrails.filter((g) => !g.passed);
  const violationMagnitude = computeTotalViolationMagnitude(failedObjects);
  const runtimeMs = extractRuntimeMs(iterRecord.metrics);
  const snapshotAbsDir = path.resolve(paths.rootDir, island.snapshotDir);

  const improved = isCandidateBetterThanIsland(
    island,
    {
      valid,
      failedGuardrails: failedGuardrailCount,
      violationMagnitude,
      score: iterRecord.compositeScore,
      runtimeMs,
      codeSizeBytes: stats.codeSizeBytes,
    },
    minDelta,
  );

  island.evalCount += 1;
  state.totalEvals += 1;
  island.updatedAt = nowIso();

  let snapshotSaved = false;
  let revertedFiles: string[] = [];

  if (improved) {
    island.parentIter = iterRecord.parentIteration ?? island.bestIter;
    island.bestIter = iterRecord.iteration;
    island.bestScore = iterRecord.compositeScore;
    island.bestValid = valid;
    island.bestFailedGuardrails = failedGuardrailCount;
    island.bestViolationMagnitude = violationMagnitude;
    island.runtimeMs = runtimeMs;
    island.codeSizeBytes = stats.codeSizeBytes;
    island.artifactSha256 = stats.artifactSha256;
    island.stagnationCount = 0;
    island.status = "active";
    snapshotSaved = snapshotTrackedFiles(paths.rootDir, snapshotAbsDir, resolvedTracked);
  } else {
    island.stagnationCount += 1;
    if (island.status !== "converged" && island.stagnationCount >= STAGNATION_THRESHOLD) {
      island.status = "stagnated";
    }
    if (options.revertOnNonImprove === true && resolvedTracked.length > 0) {
      revertedFiles = restoreSnapshotDir(paths.rootDir, snapshotAbsDir);
    }
  }

  saveIslandState(paths.rootDir, state);
  return {
    state,
    island,
    improved,
    revertedFiles,
    snapshotSaved,
  };
}

function compareIslandRank(a: IslandState, b: IslandState): number {
  const aEval = a.bestIter !== null;
  const bEval = b.bestIter !== null;
  if (aEval !== bEval) {
    return aEval ? -1 : 1;
  }
  if (!aEval && !bEval) {
    return a.id.localeCompare(b.id);
  }
  if (a.bestValid !== b.bestValid) {
    return a.bestValid ? -1 : 1;
  }
  if (a.bestValid && b.bestValid) {
    const scoreDiff = (b.bestScore ?? -Infinity) - (a.bestScore ?? -Infinity);
    if (Math.abs(scoreDiff) > FLOAT_EPSILON) {
      return scoreDiff;
    }
    if (a.runtimeMs !== null && b.runtimeMs !== null) {
      const rtDiff = a.runtimeMs - b.runtimeMs;
      if (Math.abs(rtDiff) > FLOAT_EPSILON) {
        return rtDiff;
      }
    }
    if (a.codeSizeBytes !== b.codeSizeBytes) {
      return a.codeSizeBytes - b.codeSizeBytes;
    }
    return (a.bestIter ?? 0) - (b.bestIter ?? 0);
  }

  // Both invalid: Phase-I repair order.
  if (a.bestFailedGuardrails !== b.bestFailedGuardrails) {
    return a.bestFailedGuardrails - b.bestFailedGuardrails;
  }
  if (Math.abs(a.bestViolationMagnitude - b.bestViolationMagnitude) > FLOAT_EPSILON) {
    return a.bestViolationMagnitude - b.bestViolationMagnitude;
  }
  const scoreDiff = (b.bestScore ?? -Infinity) - (a.bestScore ?? -Infinity);
  if (Math.abs(scoreDiff) > FLOAT_EPSILON) {
    return scoreDiff;
  }
  return (a.bestIter ?? 0) - (b.bestIter ?? 0);
}

function computeBehavioralDistance(
  a: IslandState,
  b: IslandState,
  spans: {
    scoreMin: number;
    scoreSpan: number;
    rtMin: number;
    rtSpan: number;
    sizeMin: number;
    sizeSpan: number;
  },
): number {
  let sumSq = 0;
  let dims = 0;
  if (a.bestScore !== null && b.bestScore !== null && spans.scoreSpan > FLOAT_EPSILON) {
    const da = (a.bestScore - spans.scoreMin) / spans.scoreSpan;
    const db = (b.bestScore - spans.scoreMin) / spans.scoreSpan;
    sumSq += (da - db) ** 2;
    dims += 1;
  }
  if (a.runtimeMs !== null && b.runtimeMs !== null && spans.rtSpan > FLOAT_EPSILON) {
    const da = (a.runtimeMs - spans.rtMin) / spans.rtSpan;
    const db = (b.runtimeMs - spans.rtMin) / spans.rtSpan;
    sumSq += (da - db) ** 2;
    dims += 1;
  }
  if (spans.sizeSpan > 0) {
    const da = (a.codeSizeBytes - spans.sizeMin) / spans.sizeSpan;
    const db = (b.codeSizeBytes - spans.sizeMin) / spans.sizeSpan;
    sumSq += (da - db) ** 2;
    dims += 1;
  }
  return dims > 0 ? Math.sqrt(sumSq / dims) : 0;
}

function buildExcelsAt(target: IslandState, peers: readonly IslandState[]): string[] {
  const excels: string[] = [];
  if (peers.length === 0) {
    return excels;
  }
  if (target.bestValid && peers.some((p) => !p.bestValid)) {
    excels.push("valid (all guardrails passing)");
  }
  const targetScore = target.bestScore;
  const peerScores = peers.map((p) => p.bestScore).filter((s): s is number => s !== null);
  if (targetScore !== null && peerScores.length > 0 && targetScore > Math.max(...peerScores) + FLOAT_EPSILON) {
    excels.push(`highest score (${targetScore.toFixed(2)} vs ${Math.max(...peerScores).toFixed(2)})`);
  }
  const peerRts = peers.map((p) => p.runtimeMs).filter((r): r is number => r !== null);
  if (
    target.runtimeMs !== null &&
    peerRts.length > 0 &&
    target.runtimeMs < Math.min(...peerRts) - FLOAT_EPSILON
  ) {
    excels.push(`fastest runtime (${target.runtimeMs.toFixed(2)}ms vs ${Math.min(...peerRts).toFixed(2)}ms)`);
  }
  const peerSizes = peers.map((p) => p.codeSizeBytes);
  if (peerSizes.length > 0 && target.codeSizeBytes < Math.min(...peerSizes)) {
    excels.push(`smallest code size (${target.codeSizeBytes}B vs ${Math.min(...peerSizes)}B)`);
  }
  if (!target.bestValid) {
    const minFailed = Math.min(...peers.map((p) => p.bestFailedGuardrails));
    if (target.bestFailedGuardrails < minFailed) {
      excels.push(`fewest failed guardrails (${target.bestFailedGuardrails} vs ${minFailed})`);
    } else if (
      target.bestFailedGuardrails === minFailed &&
      target.bestViolationMagnitude < Math.min(...peers.map((p) => p.bestViolationMagnitude)) - FLOAT_EPSILON
    ) {
      const peerMinMag = Math.min(...peers.map((p) => p.bestViolationMagnitude));
      excels.push(
        `lowest violation magnitude (${target.bestViolationMagnitude.toFixed(4)} vs ${peerMinMag.toFixed(4)})`,
      );
    }
  }
  return excels;
}

export function selectCrossoverParents(
  rootDir?: string,
  options: { count?: number } = {},
): CrossoverSelection {
  const paths = getWorkspacePaths(rootDir);
  const state = loadIslandState(paths.rootDir);
  const desiredCount = options.count ?? 2;
  if (!Number.isInteger(desiredCount) || desiredCount < 1) {
    throw new Error(
      `Invalid parent count: ${String(desiredCount)}. Expected an integer >= 1.`,
    );
  }

  const evaluated = state.islands.filter((i) => i.bestIter !== null);
  if (evaluated.length === 0) {
    throw new Error(
      'No evaluated islands available for crossover. Run "rsi run --island <id>" first.',
    );
  }

  const ranked = [...evaluated].sort(compareIslandRank);
  const chosen: IslandState[] = [ranked[0]!];
  const remaining = ranked.slice(1);

  const scores = evaluated.map((i) => i.bestScore).filter((s): s is number => s !== null);
  const rts = evaluated.map((i) => i.runtimeMs).filter((r): r is number => r !== null);
  const sizes = evaluated.map((i) => i.codeSizeBytes);
  const spans = {
    scoreMin: scores.length > 0 ? Math.min(...scores) : 0,
    scoreSpan: scores.length > 0 ? Math.max(...scores) - Math.min(...scores) : 0,
    rtMin: rts.length > 0 ? Math.min(...rts) : 0,
    rtSpan: rts.length > 0 ? Math.max(...rts) - Math.min(...rts) : 0,
    sizeMin: sizes.length > 0 ? Math.min(...sizes) : 0,
    sizeSpan: sizes.length > 0 ? Math.max(...sizes) - Math.min(...sizes) : 0,
  };

  let totalDiversity = 0;
  while (chosen.length < desiredCount && remaining.length > 0) {
    const selectedShas = new Set(chosen.map((c) => c.artifactSha256).filter(Boolean));
    const selectedStrategies = new Set(chosen.map((c) => c.strategyHint.toLowerCase()));

    let bestIdx = 0;
    let bestComposite = -Infinity;
    let bestDist = 0;

    for (let i = 0; i < remaining.length; i += 1) {
      const candidate = remaining[i]!;
      const minDist = Math.min(
        ...chosen.map((c) => computeBehavioralDistance(candidate, c, spans)),
      );
      const distinctShaBonus =
        candidate.artifactSha256 && !selectedShas.has(candidate.artifactSha256) ? 2.0 : 0;
      const distinctStrategyBonus = !selectedStrategies.has(
        candidate.strategyHint.toLowerCase(),
      )
        ? 0.25
        : 0;
      // Tie-break gently toward higher-ranked elites (ranked index is i).
      const qualityTieBreak = (remaining.length - i) * 0.01;
      const composite = distinctShaBonus + minDist + distinctStrategyBonus + qualityTieBreak;

      if (composite > bestComposite) {
        bestComposite = composite;
        bestDist = minDist;
        bestIdx = i;
      }
    }

    const [picked] = remaining.splice(bestIdx, 1);
    if (picked) {
      chosen.push(picked);
      totalDiversity += bestDist;
    }
  }

  const parents: CrossoverParent[] = chosen.map((island) => {
    const peers = chosen.filter((c) => c.id !== island.id);
    const snapshotAbsDir = path.resolve(paths.rootDir, island.snapshotDir);
    const snapshotFiles: string[] = [];
    collectFilesRecursive(snapshotAbsDir, snapshotAbsDir, snapshotFiles);
    snapshotFiles.sort();

    return {
      islandId: island.id,
      label: island.label,
      strategyHint: island.strategyHint,
      bestIter: island.bestIter,
      bestScore: island.bestScore,
      bestValid: island.bestValid,
      bestFailedGuardrails: island.bestFailedGuardrails,
      bestViolationMagnitude: island.bestViolationMagnitude,
      runtimeMs: island.runtimeMs,
      codeSizeBytes: island.codeSizeBytes,
      artifactSha256: island.artifactSha256,
      snapshotDir: island.snapshotDir,
      snapshotAbsDir,
      snapshotFiles: snapshotFiles.map((f) => path.posix.join(island.snapshotDir, f)),
      excelsAt: buildExcelsAt(island, peers),
    };
  });

  const shaSet = new Set(parents.map((p) => p.artifactSha256).filter(Boolean));
  const distinctArtifacts = parents.length > 1 && shaSet.size === parents.length;
  const diversityScore = Number(
    (parents.length > 1 ? totalDiversity / (parents.length - 1) : 0).toFixed(4),
  );

  const briefLines: string[] = [
    `## Crossover Synthesis Brief (gen ${state.generation} -> ${state.generation + 1})`,
    "",
  ];
  parents.forEach((p, idx) => {
    const status = p.bestValid
      ? "VALID"
      : `INVALID (${p.bestFailedGuardrails} failed, mag ${p.bestViolationMagnitude.toFixed(4)})`;
    const rt = p.runtimeMs !== null ? `${p.runtimeMs.toFixed(2)}ms` : "n/a";
    const score = p.bestScore !== null ? p.bestScore.toFixed(4) : "n/a";
    briefLines.push(
      `### Parent ${idx + 1}: ${p.islandId} (${p.label})`,
      `- Strategy: ${p.strategyHint}`,
      `- Metrics: score=${score}, runtime=${rt}, codeSize=${p.codeSizeBytes}B, status=${status}, iter=${p.bestIter ?? "n/a"}`,
      `- Strengths: ${p.excelsAt.length > 0 ? p.excelsAt.join("; ") : "baseline elite"}`,
      `- Snapshot: ${p.snapshotFiles.length > 0 ? p.snapshotFiles.join(", ") : p.snapshotDir}`,
      "",
    );
  });
  briefLines.push(
    "### Synthesis Goal",
    "Inspect both parent snapshots above and combine their strongest mechanisms into a single candidate that preserves all passing guardrails while improving composite score and/or runtime.",
    `Evaluate the synthesized child via: rsi run --island ${parents[0]!.islandId} --exec "<eval>" --label "crossover-gen${state.generation + 1}"`,
  );

  return {
    generation: state.generation,
    parents,
    distinctArtifacts,
    diversityScore,
    synthesisBrief: briefLines.join("\n"),
  };
}

export function checkoutIsland(
  rootDir: string | undefined,
  islandId: string,
): CheckoutIslandResult {
  const paths = getWorkspacePaths(rootDir);
  assertWorkspaceInitialized(paths);

  const safeId = assertValidIslandId(islandId);
  const state = loadIslandState(paths.rootDir);
  const island = state.islands.find((item) => item.id === safeId);
  if (!island) {
    throw new Error(
      `Island "${safeId}" not found. Available islands: ${state.islands.map((i) => i.id).join(", ")}.`,
    );
  }

  const snapshotAbsDir = path.resolve(paths.rootDir, island.snapshotDir);
  if (!fs.existsSync(snapshotAbsDir) || !fs.statSync(snapshotAbsDir).isDirectory()) {
    throw new Error(`Snapshot directory missing for island "${safeId}" at ${snapshotAbsDir}.`);
  }

  const restoredFiles = restoreSnapshotDir(paths.rootDir, snapshotAbsDir);
  return {
    islandId: island.id,
    label: island.label,
    bestIter: island.bestIter,
    bestScore: island.bestScore,
    restoredFiles,
    source: island.snapshotDir,
  };
}

export function evolveStatus(rootDir?: string): EvolveStatus {
  const paths = getWorkspacePaths(rootDir);
  assertWorkspaceInitialized(paths);
  const statePath = getIslandsStatePath(paths.rootDir);
  if (!fs.existsSync(statePath)) {
    return {
      initialized: false,
      generation: 0,
      totalEvals: 0,
      islandCount: 0,
      evaluatedIslands: 0,
      validIslands: 0,
      uniqueArtifacts: 0,
      leaderboard: [],
      diversitySpread: {
        scoreSpan: null,
        runtimeSpanMs: null,
        codeSizeSpanBytes: 0,
        uniqueArtifactRatio: 0,
      },
      globalBest: null,
      recommendedNextAction: "explore_island",
      recommendedIslandId: null,
      recommendationReason: 'Islands not initialized. Run "rsi evolve init" first.',
      crossoverHistory: [],
    };
  }

  const state = loadIslandState(paths.rootDir);
  const leaderboard = [...state.islands].sort(compareIslandRank);
  const evaluated = state.islands.filter((i) => i.bestIter !== null);
  const valid = evaluated.filter((i) => i.bestValid);
  const uniqueShaSet = new Set(
    evaluated.map((i) => i.artifactSha256).filter((s): s is string => Boolean(s)),
  );

  const scores = evaluated.map((i) => i.bestScore).filter((s): s is number => s !== null);
  const rts = evaluated.map((i) => i.runtimeMs).filter((r): r is number => r !== null);
  const sizes = evaluated.map((i) => i.codeSizeBytes);

  const bestConfig = readJsonIfExists<BestConfigFile>(paths.bestConfigPath);
  const globalBest = bestConfig
    ? {
        iteration: bestConfig.iteration,
        compositeScore: bestConfig.compositeScore,
        islandIds: state.islands
          .filter((i) => i.bestIter === bestConfig.iteration)
          .map((i) => i.id),
      }
    : null;

  const unevaluated = state.islands.find((i) => i.evalCount === 0);
  const anyStagnated = state.islands.some((i) => i.status === "stagnated");
  const allStagnatedOrConverged =
    state.islands.length > 0 &&
    state.islands.every((i) => i.status === "stagnated" || i.status === "converged");

  let recommendedNextAction: EvolveNextAction;
  let recommendedIslandId: string | null = null;
  let recommendationReason: string;

  if (unevaluated) {
    recommendedNextAction = "explore_island";
    recommendedIslandId = unevaluated.id;
    recommendationReason = `Island "${unevaluated.id}" has not been evaluated yet.`;
  } else if (
    evaluated.length >= 2 &&
    uniqueShaSet.size >= 2 &&
    (anyStagnated || (valid.length >= 2 && state.totalEvals >= state.islands.length * 2))
  ) {
    recommendedNextAction = "crossover_ready";
    recommendedIslandId = leaderboard[0]?.id ?? null;
    recommendationReason = `${uniqueShaSet.size} distinct island elites available for synthesis via "rsi evolve select".`;
  } else if (valid.length >= 1 && (allStagnatedOrConverged || uniqueShaSet.size <= 1)) {
    recommendedNextAction = "polish_global_best";
    recommendedIslandId = leaderboard[0]?.id ?? null;
    recommendationReason = allStagnatedOrConverged
      ? "All islands stagnated or converged; polish the global best elite."
      : "Islands share a single artifact; focus on targeted polishing or mutate another island strategy.";
  } else {
    const leastEvaluated = [...state.islands].sort(
      (a, b) => a.evalCount - b.evalCount || compareIslandRank(a, b),
    )[0];
    recommendedNextAction = "explore_island";
    recommendedIslandId = leastEvaluated?.id ?? null;
    recommendationReason = leastEvaluated
      ? `Continue exploring "${leastEvaluated.id}" (${leastEvaluated.evalCount} eval(s)).`
      : "Continue exploring active islands.";
  }

  return {
    initialized: true,
    generation: state.generation,
    totalEvals: state.totalEvals,
    islandCount: state.islands.length,
    evaluatedIslands: evaluated.length,
    validIslands: valid.length,
    uniqueArtifacts: uniqueShaSet.size,
    leaderboard,
    diversitySpread: {
      scoreSpan:
        scores.length >= 2 ? Number((Math.max(...scores) - Math.min(...scores)).toFixed(6)) : null,
      runtimeSpanMs:
        rts.length >= 2 ? Number((Math.max(...rts) - Math.min(...rts)).toFixed(6)) : null,
      codeSizeSpanBytes: sizes.length >= 2 ? Math.max(...sizes) - Math.min(...sizes) : 0,
      uniqueArtifactRatio:
        evaluated.length > 0 ? Number((uniqueShaSet.size / evaluated.length).toFixed(4)) : 0,
    },
    globalBest,
    recommendedNextAction,
    recommendedIslandId,
    recommendationReason,
    crossoverHistory: state.crossoverHistory,
  };
}
