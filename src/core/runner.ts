import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  BestConfigFile,
  BestRepairFile,
  DecisionOutcome,
  EvaluationReport,
  ExperimentEntry,
  NextGenPatchesFile,
  RsiConfig,
  TieBreakRule,
} from "../types.js";
import {
  captureDefect,
  loadDefectRegistry,
  reopenDefect,
  saveDefectRegistry,
} from "./defects.js";
import {
  computeTotalViolationMagnitude,
  evaluateDecision,
} from "./decision.js";
import { computeFrontier } from "./frontier.js";
import {
  loadIslandState,
  recordIslandIteration,
  type IslandRecordResult,
} from "./evolve.js";
import { EvaluationReportSchema } from "./schemas.js";
import {
  appendJsonl,
  assertWorkspaceInitialized,
  atomicWriteJson,
  computeSourceFingerprint,
  copyFileAtomic,
  deepMerge,
  getSnapshotPath,
  getWorkspacePaths,
  nowIso,
  readJson,
  readJsonIfExists,
  readJsonl,
  resolveTrackedFilePath,
} from "./storage.js";

export const DEFAULT_EVAL_TIMEOUT_MS = 60_000;

export interface RunIterationOptions {
  dir?: string;
  exec?: string;
  scoreFile?: string;
  paramPatch?: Record<string, unknown>;
  label?: string;
  isBaseline?: boolean;
  force?: boolean;
  timeoutMs?: number;
  parentIteration?: number;
  fromIter?: number | "best" | "repair";
  minImprovementDelta?: number;
  tieBreak?: TieBreakRule | null;
  trackedFiles?: string[];
  noAutoRevert?: boolean;
  autoDefect?: boolean;
  island?: string;
}

export interface RunIterationResult {
  entry: ExperimentEntry;
  outcome: DecisionOutcome;
  bestConfig: BestConfigFile | null;
  bestRepair: BestRepairFile | null;
  repairProgress: boolean;
  nextGenPatchesPath: string | null;
  snapshotSaved: boolean;
  paretoSnapshotSaved: boolean;
  revertedFiles: string[];
  autoCapturedDefects: string[];
  reopenedDefects: string[];
  island?: IslandRecordResult;
}

export interface CheckoutIterationOptions {
  dir?: string;
  iteration: number | "best" | "repair";
}

export interface CheckoutIterationResult {
  restoredFiles: string[];
  source: string;
}

function collectSnapshotFilesRecursive(
  baseDir: string,
  currentDir: string,
  out: string[],
): void {
  const entries = fs.readdirSync(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    if (entry.isSymbolicLink()) {
      continue;
    }
    const absPath = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      collectSnapshotFilesRecursive(baseDir, absPath, out);
      continue;
    }
    if (entry.isFile()) {
      const rel = path.relative(baseDir, absPath).split(path.sep).join("/");
      out.push(rel);
    }
  }
}

export function checkoutIteration(
  options: CheckoutIterationOptions,
): CheckoutIterationResult {
  const paths = getWorkspacePaths(options.dir);
  assertWorkspaceInitialized(paths);

  let slot: string;
  if (options.iteration === "best" || options.iteration === "repair") {
    slot = options.iteration;
  } else {
    if (!Number.isInteger(options.iteration) || options.iteration < 1) {
      throw new Error(
        `Invalid iteration "${String(options.iteration)}". Expected a positive integer, "best", or "repair".`,
      );
    }
    slot = `iter_${options.iteration}`;
  }

  const snapshotDir = path.join(paths.rsiDir, "snapshots", slot);
  if (!fs.existsSync(snapshotDir) || !fs.statSync(snapshotDir).isDirectory()) {
    throw new Error(`Snapshot "${slot}" not found at ${snapshotDir}.`);
  }

  const relFiles: string[] = [];
  collectSnapshotFilesRecursive(snapshotDir, snapshotDir, relFiles);
  relFiles.sort();

  const restoredFiles: string[] = [];
  for (const rel of relFiles) {
    const resolved = resolveTrackedFilePath(paths.rootDir, rel);
    const srcAbs = path.join(snapshotDir, ...rel.split("/"));
    copyFileAtomic(srcAbs, resolved.abs);
    restoredFiles.push(resolved.rel);
  }

  return {
    restoredFiles,
    source: path.posix.join(".rsi", "snapshots", slot),
  };
}

function parseReportJson(raw: string, sourceDescription: string): EvaluationReport {
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    throw new Error(`Empty evaluation report from ${sourceDescription}.`);
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    // Allow eval commands to print diagnostic lines before the final JSON object.
    const lines = trimmed.split(/\r?\n/);
    let found: unknown = undefined;
    for (let i = lines.length - 1; i >= 0; i -= 1) {
      const candidate = lines.slice(i).join("\n").trim();
      if (!candidate.startsWith("{")) {
        continue;
      }
      try {
        found = JSON.parse(candidate);
        break;
      } catch {
        continue;
      }
    }
    if (found === undefined) {
      throw new Error(
        `Could not parse EvaluationReport JSON from ${sourceDescription}.`,
      );
    }
    parsed = found;
  }

  const result = EvaluationReportSchema.safeParse(parsed);
  if (!result.success) {
    throw new Error(
      `Invalid EvaluationReport schema from ${sourceDescription}: ${result.error.issues
        .map((issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`)
        .join("; ")}`,
    );
  }
  return result.data;
}

export function runIteration(options: RunIterationOptions): RunIterationResult {
  const paths = getWorkspacePaths(options.dir);
  assertWorkspaceInitialized(paths);

  const config = readJson<RsiConfig>(paths.configPath);
  const existingBest = readJsonIfExists<BestConfigFile>(paths.bestConfigPath);
  const ledger = readJsonl<ExperimentEntry>(paths.ledgerPath);

  const iteration = ledger.length + 1;
  const isBaseline = options.isBaseline ?? (existingBest === null && ledger.length === 0);
  if (options.isBaseline === true && existingBest !== null && !options.force) {
    throw new Error(
      `Baseline already exists (best score ${existingBest.compositeScore}). Pass --force (or force: true) to overwrite the recorded best_config.`,
    );
  }
  const timeoutMs = options.timeoutMs ?? DEFAULT_EVAL_TIMEOUT_MS;
  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(
      `Invalid timeoutMs: ${timeoutMs}. Expected a positive number of milliseconds.`,
    );
  }
  let effectiveParentIteration = options.parentIteration;
  if (options.fromIter !== undefined) {
    checkoutIteration({ dir: options.dir, iteration: options.fromIter });
    if (
      typeof options.fromIter === "number" &&
      effectiveParentIteration === undefined
    ) {
      effectiveParentIteration = options.fromIter;
    }
  }
  let parentEntry: ExperimentEntry | undefined;
  if (effectiveParentIteration !== undefined) {
    if (!Number.isInteger(effectiveParentIteration) || effectiveParentIteration < 1) {
      throw new Error(
        `Invalid parentIteration: ${String(effectiveParentIteration)}. Expected an integer >= 1.`,
      );
    }
    parentEntry = ledger.find((e) => e.iteration === effectiveParentIteration);
    if (!parentEntry) {
      throw new Error(
        `Parent iteration ${effectiveParentIteration} not found in ledger.`,
      );
    }
  }
  const minImprovementDelta =
    options.minImprovementDelta ?? config.minImprovementDelta;
  if (!Number.isFinite(minImprovementDelta) || minImprovementDelta < 0) {
    throw new Error(
      `minImprovementDelta must be a non-negative finite number, received: ${String(minImprovementDelta)}`,
    );
  }
  const tieBreak: TieBreakRule | null =
    options.tieBreak !== undefined
      ? options.tieBreak
      : config.tieBreakMetric
        ? {
            metric: config.tieBreakMetric,
            direction: config.tieBreakDirection ?? "min",
            minDelta: config.tieBreakMinDelta,
          }
        : null;
  if (
    tieBreak?.minDelta !== undefined &&
    (!Number.isFinite(tieBreak.minDelta) || tieBreak.minDelta < 0)
  ) {
    throw new Error(
      `tieBreak.minDelta must be a non-negative finite number, received: ${String(tieBreak.minDelta)}`,
    );
  }
  const rawTrackedFiles = options.trackedFiles ?? config.trackedFiles ?? [];
  const trackedEntries: Array<{ rel: string; abs: string }> = [];
  const seenTracked = new Set<string>();
  for (const rawPath of rawTrackedFiles) {
    if (rawPath.trim().length === 0) {
      continue;
    }
    const resolved = resolveTrackedFilePath(paths.rootDir, rawPath);
    if (!seenTracked.has(resolved.rel)) {
      seenTracked.add(resolved.rel);
      trackedEntries.push(resolved);
    }
  }
  const autoDefect = options.autoDefect ?? config.autoCaptureDefects ?? false;
  const islandId = options.island?.trim() || undefined;
  if (islandId) {
    const islandState = loadIslandState(paths.rootDir);
    if (!islandState.islands.some((item) => item.id === islandId)) {
      throw new Error(
        `Island "${islandId}" not found. Available islands: ${islandState.islands.map((i) => i.id).join(", ")}.`,
      );
    }
  }
  const allowGlobalAutoRevert = options.noAutoRevert !== true && !islandId;

  const paramPatch = options.paramPatch ?? {};
  const baseParams = parentEntry
    ? parentEntry.paramsSnapshot
    : (existingBest?.params ?? config.defaultParams);
  const candidateParams = deepMerge(baseParams, paramPatch);

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsi-candidate-"));
  const candidateConfigPath = path.join(
    tmpDir,
    `candidate-${iteration}-${crypto.randomUUID()}.json`,
  );
  let report: EvaluationReport;

  try {
    fs.writeFileSync(
      candidateConfigPath,
      `${JSON.stringify({ iteration, params: candidateParams, paramPatch }, null, 2)}\n`,
      "utf8",
    );

    const execCommand = options.exec?.trim() || config.evalCommand?.trim();
    const scoreFileOption = options.scoreFile?.trim() || config.scoreFile?.trim();
    const resolvedScoreFile = scoreFileOption
      ? path.isAbsolute(scoreFileOption)
        ? scoreFileOption
        : path.resolve(paths.rootDir, scoreFileOption)
      : undefined;

    if (execCommand) {
      const proc = spawnSync(execCommand, {
        shell: true,
        cwd: paths.rootDir,
        encoding: "utf8",
        timeout: timeoutMs,
        env: {
          ...process.env,
          RSI_CANDIDATE_CONFIG: candidateConfigPath,
          RSI_WORKSPACE: paths.rsiDir,
          RSI_ITERATION: String(iteration),
        },
        maxBuffer: 10 * 1024 * 1024,
      });

      if (proc.error) {
        const errWithCode = proc.error as NodeJS.ErrnoException;
        if (errWithCode.code === "ETIMEDOUT" || proc.signal === "SIGTERM") {
          throw new Error(
            `Evaluation command timed out after ${timeoutMs}ms: "${execCommand}"`,
          );
        }
        throw new Error(`Failed to execute evaluation command: ${proc.error.message}`);
      }
      if (proc.status !== 0) {
        const stderr = (proc.stderr ?? "").trim();
        throw new Error(
          `Evaluation command exited with status ${proc.status ?? "unknown"}${stderr ? `: ${stderr}` : ""}`,
        );
      }

      if (options.scoreFile && resolvedScoreFile) {
        const raw = fs.readFileSync(resolvedScoreFile, "utf8");
        report = parseReportJson(raw, resolvedScoreFile);
      } else {
        report = parseReportJson(proc.stdout ?? "", `command "${execCommand}"`);
      }
    } else if (resolvedScoreFile) {
      if (!fs.existsSync(resolvedScoreFile)) {
        throw new Error(`Score file not found: ${resolvedScoreFile}`);
      }
      const raw = fs.readFileSync(resolvedScoreFile, "utf8");
      report = parseReportJson(raw, resolvedScoreFile);
    } else {
      throw new Error(
        "No evaluation source provided. Pass --exec <cmd> or --score-file <path>, or configure evalCommand/scoreFile in .rsi/config.json.",
      );
    }
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const sourceFingerprint = computeSourceFingerprint(
    paths.rootDir,
    config.fingerprintPaths,
  );

  const resettingBaseline = options.isBaseline === true && options.force === true;
  const effectiveBest = resettingBaseline ? null : existingBest;
  const baselineOrBest =
    effectiveBest === null
      ? null
      : {
          compositeScore: effectiveBest.compositeScore,
          metrics:
            effectiveBest.metrics ??
            ledger.find((e) => e.iteration === effectiveBest.iteration)?.metrics,
        };

  const outcome = evaluateDecision({
    report,
    baselineOrBest,
    minImprovementDelta,
    isBaseline,
    tieBreak,
  });

  const timestamp = nowIso();
  const repairSnapshotDir = path.join(paths.rsiDir, "snapshots", "repair");
  let updatedBest = effectiveBest;
  if (resettingBaseline && outcome.failedGuardrails.length > 0) {
    fs.rmSync(paths.bestConfigPath, { force: true });
    fs.rmSync(path.join(paths.rsiDir, "snapshots", "best"), {
      recursive: true,
      force: true,
    });
  }
  let updatedRepair: BestRepairFile | null =
    effectiveBest === null
      ? resettingBaseline
        ? null
        : readJsonIfExists<BestRepairFile>(paths.bestRepairPath)
      : null;
  let repairProgress = false;
  let snapshotSaved = false;
  let paretoSnapshotSaved = false;
  const revertedFiles: string[] = [];
  const autoCapturedDefects: string[] = [];
  const reopenedDefects: string[] = [];
  const candidateViolationMagnitude =
    outcome.violationMagnitude ??
    computeTotalViolationMagnitude(outcome.failedGuardrails);
  const MAGNITUDE_EPSILON = 1e-12;

  if (effectiveBest === null) {
    // Phase-I feasibility restoration (Deb's feasibility rule with continuous margin):
    // before any all-guardrails-passing solution exists, track least-infeasible progress in
    // best_repair.json by (1) fewer failedGuardrailCount, (2) smaller violationMagnitude,
    // then (3) higher compositeScore, without ever promoting to best_config.json.
    if (outcome.failedGuardrails.length > 0) {
      const prevCount = updatedRepair?.failedGuardrailCount ?? null;
      const prevMagnitude =
        updatedRepair !== null
          ? (updatedRepair.violationMagnitude ?? updatedRepair.failedGuardrailCount)
          : null;
      const prevScore = updatedRepair?.compositeScore ?? null;
      const reducedCount =
        prevCount !== null && outcome.failedGuardrails.length < prevCount;
      const sameCount =
        prevCount !== null && outcome.failedGuardrails.length === prevCount;
      const reducedMagnitude =
        sameCount &&
        prevMagnitude !== null &&
        candidateViolationMagnitude < prevMagnitude - MAGNITUDE_EPSILON;
      const sameMagnitude =
        sameCount &&
        prevMagnitude !== null &&
        Math.abs(candidateViolationMagnitude - prevMagnitude) <= MAGNITUDE_EPSILON;
      const improvedScoreAtTie =
        sameMagnitude &&
        prevScore !== null &&
        report.compositeScore > prevScore + minImprovementDelta;
      const improvedRepair =
        !updatedRepair || reducedCount || reducedMagnitude || improvedScoreAtTie;

      if (improvedRepair) {
        updatedRepair = {
          version: 1,
          iteration,
          compositeScore: report.compositeScore,
          failedGuardrailCount: outcome.failedGuardrails.length,
          violationMagnitude: candidateViolationMagnitude,
          failedGuardrails: outcome.failedGuardrails.map((g) => g.name),
          params: candidateParams,
          metrics: report.metrics,
          sourceFingerprint,
          updatedAt: timestamp,
        };
        atomicWriteJson(paths.bestRepairPath, updatedRepair);
        repairProgress = true;

        if (!isBaseline) {
          outcome.decision = "REPAIR_KEEP";
          if (reducedCount && prevCount !== null && prevMagnitude !== null) {
            outcome.reason = `Phase-I repair progress: failed guardrails ${prevCount} -> ${outcome.failedGuardrails.length} (violation magnitude ${prevMagnitude.toFixed(4)} -> ${candidateViolationMagnitude.toFixed(4)}); saved to best_repair.json.`;
          } else if (reducedMagnitude && prevMagnitude !== null) {
            outcome.reason = `Phase-I repair progress: violation magnitude ${prevMagnitude.toFixed(4)} -> ${candidateViolationMagnitude.toFixed(4)} at ${outcome.failedGuardrails.length} failed guardrail(s); saved to best_repair.json.`;
          } else if (prevScore !== null) {
            outcome.reason = `Phase-I repair progress: score ${prevScore.toFixed(4)} -> ${report.compositeScore.toFixed(4)} at ${outcome.failedGuardrails.length} failed guardrail(s) (violation magnitude ${candidateViolationMagnitude.toFixed(4)}); saved to best_repair.json.`;
          } else {
            outcome.reason = `Phase-I repair baseline: ${outcome.failedGuardrails.length} failed guardrail(s), violation magnitude ${candidateViolationMagnitude.toFixed(4)}; saved to best_repair.json.`;
          }
        }

        for (const tracked of trackedEntries) {
          if (fs.existsSync(tracked.abs) && fs.statSync(tracked.abs).isFile()) {
            copyFileAtomic(tracked.abs, getSnapshotPath(paths, "repair", tracked.rel));
            copyFileAtomic(
              tracked.abs,
              getSnapshotPath(paths, `iter_${iteration}`, tracked.rel),
            );
            snapshotSaved = true;
          }
        }
      } else if (allowGlobalAutoRevert) {
        for (const tracked of trackedEntries) {
          const repairSnapshot = getSnapshotPath(paths, "repair", tracked.rel);
          if (fs.existsSync(repairSnapshot) && fs.statSync(repairSnapshot).isFile()) {
            copyFileAtomic(repairSnapshot, tracked.abs);
            revertedFiles.push(tracked.rel);
          }
        }
      }
    } else {
      updatedBest = {
        version: 1,
        iteration,
        compositeScore: report.compositeScore,
        params: candidateParams,
        metrics: report.metrics,
        sourceFingerprint,
        updatedAt: timestamp,
      };
      atomicWriteJson(paths.bestConfigPath, updatedBest);
      fs.rmSync(paths.bestRepairPath, { force: true });
      fs.rmSync(repairSnapshotDir, { recursive: true, force: true });
      updatedRepair = null;

      for (const tracked of trackedEntries) {
        if (fs.existsSync(tracked.abs) && fs.statSync(tracked.abs).isFile()) {
          copyFileAtomic(tracked.abs, getSnapshotPath(paths, "best", tracked.rel));
          copyFileAtomic(
            tracked.abs,
            getSnapshotPath(paths, `iter_${iteration}`, tracked.rel),
          );
          snapshotSaved = true;
        }
      }
    }
  } else if (
    outcome.decision === "KEEP" ||
    (outcome.decision === "BASELINE" && outcome.failedGuardrails.length === 0)
  ) {
    updatedBest = {
      version: 1,
      iteration,
      compositeScore: report.compositeScore,
      params: candidateParams,
      metrics: report.metrics,
      sourceFingerprint,
      updatedAt: timestamp,
    };
    atomicWriteJson(paths.bestConfigPath, updatedBest);
    fs.rmSync(paths.bestRepairPath, { force: true });
    fs.rmSync(repairSnapshotDir, { recursive: true, force: true });

    for (const tracked of trackedEntries) {
      if (fs.existsSync(tracked.abs) && fs.statSync(tracked.abs).isFile()) {
        copyFileAtomic(tracked.abs, getSnapshotPath(paths, "best", tracked.rel));
        copyFileAtomic(
          tracked.abs,
          getSnapshotPath(paths, `iter_${iteration}`, tracked.rel),
        );
        snapshotSaved = true;
      }
    }
  } else {
    // Preserve valid Pareto-nondominated elites (e.g. faster trade-off solutions) before reverting.
    const tentativeEntry: ExperimentEntry = {
      iteration,
      parentIteration: parentEntry?.iteration,
      timestamp,
      label: options.label?.trim() || undefined,
      decision: outcome.decision,
      reason: outcome.reason,
      compositeScore: report.compositeScore,
      bestScoreBefore: existingBest?.compositeScore ?? null,
      bestScoreAfter:
        updatedBest?.compositeScore ??
        updatedRepair?.compositeScore ??
        report.compositeScore,
      scoreDelta: outcome.scoreDelta,
      paramPatch,
      paramsSnapshot: candidateParams,
      metrics: report.metrics,
      guardrails: report.guardrails,
      failedGuardrails: outcome.failedGuardrails.map((g) => g.name),
      outerLoopPatches: outcome.outerLoopPatches,
      sourceFingerprint,
    };
    if (outcome.failedGuardrails.length === 0 && trackedEntries.length > 0) {
      const frontier = computeFrontier([...ledger, tentativeEntry], {
        xMetric: tieBreak?.metric ?? config.tieBreakMetric ?? "runtime_ms",
        xDirection: tieBreak?.direction ?? config.tieBreakDirection ?? "min",
        yMetric: "compositeScore",
        yDirection: "max",
      });
      if (frontier.paretoFront.some((p) => p.iteration === iteration)) {
        for (const tracked of trackedEntries) {
          if (fs.existsSync(tracked.abs) && fs.statSync(tracked.abs).isFile()) {
            copyFileAtomic(
              tracked.abs,
              getSnapshotPath(paths, `iter_${iteration}`, tracked.rel),
            );
            paretoSnapshotSaved = true;
            snapshotSaved = true;
          }
        }
      }
    }
    if (
      (outcome.decision === "REVERT" || outcome.decision === "OUTER_ESCALATE") &&
      allowGlobalAutoRevert
    ) {
      for (const tracked of trackedEntries) {
        const bestSnapshot = getSnapshotPath(paths, "best", tracked.rel);
        if (fs.existsSync(bestSnapshot) && fs.statSync(bestSnapshot).isFile()) {
          copyFileAtomic(bestSnapshot, tracked.abs);
          revertedFiles.push(tracked.rel);
        }
      }
    }
  }

  if (autoDefect && outcome.failedGuardrails.length > 0) {
    let registry = loadDefectRegistry(paths);
    let registryChanged = false;
    const hasOuterLoopBottleneck = report.bottlenecks.some(
      (b) => b.loopType === "OUTER_LOOP_GENERATION",
    );
    for (const g of outcome.failedGuardrails) {
      const gateKey = g.name.toLowerCase();
      const thresholdText =
        g.threshold !== undefined && String(g.threshold).trim().length > 0
          ? String(g.threshold).trim()
          : "";
      const detailText = g.detail?.trim() || "";
      const existing = registry.defects.find(
        (d) => d.gateName?.toLowerCase() === gateKey,
      );
      if (existing) {
        if (existing.stage === "verified") {
          const reopened = reopenDefect(registry, existing.id, {
            note: `Reopened on iter ${iteration}: guardrail ${g.name} regressed`,
            evidence: detailText || thresholdText || undefined,
          });
          registry = reopened.registry;
          reopenedDefects.push(reopened.defect.id);
          registryChanged = true;
        }
        continue;
      }
      const matchingBottleneck = report.bottlenecks.find(
        (b) => b.name.toLowerCase() === gateKey,
      );
      const loopType = matchingBottleneck
        ? matchingBottleneck.loopType
        : outcome.decision === "OUTER_ESCALATE" || hasOuterLoopBottleneck
          ? "OUTER_LOOP_GENERATION"
          : "INNER_LOOP_TUNABLE";
      const negativeConstraint = `Avoid violating guardrail ${g.name}: ${
        detailText || thresholdText || "must pass"
      }`;
      const positiveConstraint =
        matchingBottleneck?.prescription?.trim() ||
        `Satisfy guardrail ${g.name}${thresholdText ? ` (${thresholdText})` : ""}`;
      const captured = captureDefect(registry, {
        title: `Guardrail veto: ${g.name}`,
        description:
          detailText ||
          `${g.name} failed threshold ${thresholdText}`.trim(),
        severity: "high",
        gateName: g.name,
        loopType,
        positiveConstraint,
        negativeConstraint,
        faultUnits: matchingBottleneck?.faultUnits,
        note: `Auto-captured on iter ${iteration}`,
      });
      registry = captured.registry;
      autoCapturedDefects.push(captured.defect.id);
      registryChanged = true;
    }
    if (registryChanged) {
      saveDefectRegistry(paths, registry);
    }
  }

  const entry: ExperimentEntry = {
    iteration,
    parentIteration: parentEntry?.iteration,
    timestamp,
    label: options.label?.trim() || undefined,
    decision: outcome.decision,
    reason: outcome.reason,
    compositeScore: report.compositeScore,
    bestScoreBefore: existingBest?.compositeScore ?? null,
    bestScoreAfter:
      updatedBest?.compositeScore ??
      updatedRepair?.compositeScore ??
      report.compositeScore,
    scoreDelta: outcome.scoreDelta,
    paramPatch,
    paramsSnapshot: candidateParams,
    metrics: report.metrics,
    guardrails: report.guardrails,
    failedGuardrails: outcome.failedGuardrails.map((g) => g.name),
    outerLoopPatches: outcome.outerLoopPatches,
    sourceFingerprint,
  };

  appendJsonl(paths.ledgerPath, entry);

  let islandResult: IslandRecordResult | undefined;
  if (islandId) {
    islandResult = recordIslandIteration(
      paths.rootDir,
      islandId,
      entry,
      trackedEntries.length > 0 ? trackedEntries.map((t) => t.rel) : undefined,
      {
        revertOnNonImprove: options.noAutoRevert !== true,
        minImprovementDelta,
      },
    );
    if (islandResult.revertedFiles.length > 0) {
      revertedFiles.push(...islandResult.revertedFiles);
    }
  }

  let nextGenPatchesPath: string | null = null;
  if (outcome.outerLoopPatches.length > 0) {
    const patchesFile: NextGenPatchesFile = {
      version: 1,
      iteration,
      sourceFingerprint,
      updatedAt: timestamp,
      patches: outcome.outerLoopPatches,
    };
    atomicWriteJson(paths.nextGenPatchesPath, patchesFile);
    nextGenPatchesPath = paths.nextGenPatchesPath;
  }

  return {
    entry,
    outcome,
    bestConfig: updatedBest,
    bestRepair: updatedRepair,
    repairProgress,
    nextGenPatchesPath,
    snapshotSaved,
    paretoSnapshotSaved,
    revertedFiles,
    autoCapturedDefects,
    reopenedDefects,
    ...(islandResult ? { island: islandResult } : {}),
  };
}
