import {
  DEFECT_SEVERITIES,
  DEFECT_STAGES,
  type BestConfigFile,
  type BestRepairFile,
  type DefectSeverity,
  type DefectStage,
  type ExperimentEntry,
  type NextGenPatchesFile,
  type RsiConfig,
  type WorkspaceStatus,
} from "../types.js";
import { loadDefectRegistry } from "./defects.js";
import { listReviews } from "./review.js";
import {
  computeSourceFingerprint,
  getWorkspacePaths,
  isWorkspaceInitialized,
  readJson,
  readJsonIfExists,
  readJsonl,
} from "./storage.js";

export function getWorkspaceStatus(rootDir?: string): WorkspaceStatus {
  const paths = getWorkspacePaths(rootDir);
  const byStage = Object.fromEntries(
    DEFECT_STAGES.map((stage) => [stage, 0]),
  ) as Record<DefectStage, number>;
  const bySeverity = Object.fromEntries(
    DEFECT_SEVERITIES.map((severity) => [severity, 0]),
  ) as Record<DefectSeverity, number>;

  if (!isWorkspaceInitialized(paths)) {
    return {
      initialized: false,
      workspaceDir: paths.rsiDir,
      config: null,
      bestConfig: null,
      bestRepair: null,
      iterations: 0,
      currentFingerprint: "",
      defects: {
        total: 0,
        byStage,
        bySeverity,
        unverifiedCritical: 0,
      },
      reviews: {
        total: 0,
        activePass: 0,
        activeFail: 0,
        superseded: 0,
        stale: 0,
      },
      outerLoopPatches: 0,
      stagnationCount: 0,
      lastExperiment: null,
    };
  }

  const config = readJson<RsiConfig>(paths.configPath);
  const bestConfig = readJsonIfExists<BestConfigFile>(paths.bestConfigPath);
  const bestRepair = readJsonIfExists<BestRepairFile>(paths.bestRepairPath);
  const registry = loadDefectRegistry(paths);
  const ledger = readJsonl<ExperimentEntry>(paths.ledgerPath);
  const nextGenPatches = readJsonIfExists<NextGenPatchesFile>(paths.nextGenPatchesPath);
  const reviews = listReviews(paths, { includeSuperseded: true });
  const currentFingerprint = computeSourceFingerprint(
    paths.rootDir,
    config.fingerprintPaths,
  );

  let unverifiedCritical = 0;
  for (const defect of registry.defects) {
    byStage[defect.stage] += 1;
    bySeverity[defect.severity] += 1;
    if (defect.severity === "critical" && defect.stage !== "verified") {
      unverifiedCritical += 1;
    }
  }

  let activePass = 0;
  let activeFail = 0;
  let superseded = 0;
  let stale = 0;
  for (const review of reviews) {
    if (review.verdict === "SUPERSEDED") {
      superseded += 1;
      continue;
    }
    if (review.verdict === "PASS") {
      activePass += 1;
    } else if (review.verdict === "FAIL") {
      activeFail += 1;
    }
    if (review.stale) {
      stale += 1;
    }
  }

  let stagnationCount = 0;
  for (let i = ledger.length - 1; i >= 0; i -= 1) {
    const entry = ledger[i];
    if (!entry) {
      continue;
    }
    if (
      entry.decision === "KEEP" ||
      (entry.decision === "BASELINE" && entry.failedGuardrails.length === 0)
    ) {
      break;
    }
    stagnationCount += 1;
  }

  return {
    initialized: true,
    workspaceDir: paths.rsiDir,
    config,
    bestConfig,
    bestRepair,
    iterations: ledger.length,
    currentFingerprint,
    defects: {
      total: registry.defects.length,
      byStage,
      bySeverity,
      unverifiedCritical,
    },
    reviews: {
      total: reviews.length,
      activePass,
      activeFail,
      superseded,
      stale,
    },
    outerLoopPatches: nextGenPatches?.patches.length ?? 0,
    stagnationCount,
    lastExperiment: ledger[ledger.length - 1] ?? null,
  };
}
