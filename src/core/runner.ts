import { spawnSync } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type {
  BestConfigFile,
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
  saveDefectRegistry,
} from "./defects.js";
import { evaluateDecision } from "./decision.js";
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
  minImprovementDelta?: number;
  tieBreak?: TieBreakRule | null;
  trackedFiles?: string[];
  noAutoRevert?: boolean;
  autoDefect?: boolean;
}

export interface RunIterationResult {
  entry: ExperimentEntry;
  outcome: DecisionOutcome;
  bestConfig: BestConfigFile | null;
  nextGenPatchesPath: string | null;
  snapshotSaved: boolean;
  revertedFiles: string[];
  autoCapturedDefects: string[];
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
  let parentEntry: ExperimentEntry | undefined;
  if (options.parentIteration !== undefined) {
    if (!Number.isInteger(options.parentIteration) || options.parentIteration < 1) {
      throw new Error(
        `Invalid parentIteration: ${String(options.parentIteration)}. Expected an integer >= 1.`,
      );
    }
    parentEntry = ledger.find((e) => e.iteration === options.parentIteration);
    if (!parentEntry) {
      throw new Error(
        `Parent iteration ${options.parentIteration} not found in ledger.`,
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
  const baselineOrBest =
    resettingBaseline || !existingBest
      ? null
      : {
          compositeScore: existingBest.compositeScore,
          metrics:
            existingBest.metrics ??
            ledger.find((e) => e.iteration === existingBest.iteration)?.metrics,
        };

  const outcome = evaluateDecision({
    report,
    baselineOrBest,
    minImprovementDelta,
    isBaseline,
    tieBreak,
  });

  const timestamp = nowIso();
  let updatedBest = existingBest;
  let snapshotSaved = false;
  const revertedFiles: string[] = [];
  const autoCapturedDefects: string[] = [];

  if (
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
  } else if (resettingBaseline && outcome.failedGuardrails.length > 0) {
    updatedBest = null;
    fs.rmSync(paths.bestConfigPath, { force: true });
    fs.rmSync(path.join(paths.rsiDir, "snapshots", "best"), {
      recursive: true,
      force: true,
    });
  } else if (
    (outcome.decision === "REVERT" || outcome.decision === "OUTER_ESCALATE") &&
    options.noAutoRevert !== true
  ) {
    for (const tracked of trackedEntries) {
      const bestSnapshot = getSnapshotPath(paths, "best", tracked.rel);
      if (fs.existsSync(bestSnapshot) && fs.statSync(bestSnapshot).isFile()) {
        copyFileAtomic(bestSnapshot, tracked.abs);
        revertedFiles.push(tracked.rel);
      }
    }
  }

  if (autoDefect && outcome.failedGuardrails.length > 0) {
    let registry = loadDefectRegistry(paths);
    let registryChanged = false;
    const loopType =
      outcome.decision === "OUTER_ESCALATE"
        ? "OUTER_LOOP_GENERATION"
        : "INNER_LOOP_TUNABLE";
    for (const g of outcome.failedGuardrails) {
      const gateKey = g.name.toLowerCase();
      const exists = registry.defects.some(
        (d) => d.gateName?.toLowerCase() === gateKey,
      );
      if (exists) {
        continue;
      }
      const captured = captureDefect(registry, {
        title: `Guardrail veto: ${g.name}`,
        description:
          g.detail?.trim() ||
          `${g.name} failed threshold ${String(g.threshold ?? "")}`.trim(),
        severity: "high",
        gateName: g.name,
        loopType,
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
    bestScoreAfter: updatedBest?.compositeScore ?? report.compositeScore,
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
    nextGenPatchesPath,
    snapshotSaved,
    revertedFiles,
    autoCapturedDefects,
  };
}
