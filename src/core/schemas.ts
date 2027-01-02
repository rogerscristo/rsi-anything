import { z } from "zod";
import {
  DECISIONS,
  DEFECT_SEVERITIES,
  DEFECT_STAGES,
  ISLAND_STATUSES,
  LOOP_TYPES,
  REVIEW_VERDICTS,
  TEMPLATE_NAMES,
} from "../types.js";

export const RsiConfigSchema = z.object({
  version: z.literal(1),
  name: z.string().min(1),
  template: z.enum(TEMPLATE_NAMES),
  description: z.string().optional(),
  minImprovementDelta: z.number().finite().min(0),
  tieBreakMetric: z.string().min(1).optional(),
  tieBreakDirection: z.enum(["min", "max"]).optional(),
  tieBreakMinDelta: z.number().finite().min(0).optional(),
  defaultGenerator: z.string().optional(),
  fingerprintPaths: z.array(z.string()),
  evalCommand: z.string().optional(),
  scoreFile: z.string().optional(),
  trackedFiles: z.array(z.string()).optional(),
  autoCaptureDefects: z.boolean().optional(),
  scopes: z.array(z.string()).optional(),
  defaultParams: z.record(z.string(), z.unknown()),
  weights: z.record(z.string(), z.number().finite()).optional(),
  updatedAt: z.string(),
});

export const BestConfigFileSchema = z.object({
  version: z.literal(1),
  iteration: z.number().int().min(1),
  compositeScore: z.number().finite(),
  params: z.record(z.string(), z.unknown()),
  metrics: z.record(z.string(), z.number().finite()).optional(),
  sourceFingerprint: z.string(),
  updatedAt: z.string(),
});

export const BestRepairFileSchema = z.object({
  version: z.literal(1),
  iteration: z.number().int().min(1),
  compositeScore: z.number().finite(),
  failedGuardrailCount: z.number().int().min(1),
  violationMagnitude: z.number().finite().min(0).optional(),
  failedGuardrails: z.array(z.string()),
  params: z.record(z.string(), z.unknown()),
  metrics: z.record(z.string(), z.number().finite()).optional(),
  sourceFingerprint: z.string(),
  updatedAt: z.string(),
});

export const DefectHistoryEntrySchema = z.object({
  stage: z.enum(DEFECT_STAGES),
  timestamp: z.string(),
  note: z.string().optional(),
  evidence: z.string().optional(),
});

export const DefectSchema = z.object({
  id: z.string().min(1),
  title: z.string().min(1),
  description: z.string(),
  severity: z.enum(DEFECT_SEVERITIES),
  stage: z.enum(DEFECT_STAGES),
  scopes: z.array(z.string()),
  loopType: z.enum(LOOP_TYPES),
  positiveConstraint: z.string().optional(),
  negativeConstraint: z.string().optional(),
  forbiddenPatterns: z.array(z.string()),
  requiredTokens: z.array(z.string()),
  contextTriggers: z.array(z.string()),
  sweepScope: z.string().optional(),
  gateName: z.string().optional(),
  nonCircular: z.boolean().optional(),
  verificationEvidence: z.string().optional(),
  recurrenceCount: z.number().int().min(0).optional(),
  faultUnits: z.array(z.string()),
  createdAt: z.string(),
  updatedAt: z.string(),
  history: z.array(DefectHistoryEntrySchema),
});

export const DefectRegistrySchema = z.object({
  version: z.literal(1),
  nextId: z.number().int().min(1),
  defects: z.array(DefectSchema),
  updatedAt: z.string(),
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export const GuardrailResultSchema = z.preprocess(
  (raw) => {
    if (!isRecord(raw)) {
      return raw;
    }
    const next: Record<string, unknown> = { ...raw };
    if (next.value === undefined && next.measured !== undefined) {
      const measured = next.measured;
      next.value =
        typeof measured === "number" ||
        typeof measured === "string" ||
        typeof measured === "boolean"
          ? measured
          : JSON.stringify(measured);
    }
    return next;
  },
  z.object({
    name: z.string().min(1),
    passed: z.boolean(),
    nonCircular: z.boolean().optional(),
    value: z.union([z.number(), z.string(), z.boolean()]).optional(),
    threshold: z.union([z.number(), z.string(), z.boolean()]).optional(),
    violationMagnitude: z.number().finite().min(0).optional(),
    detail: z.string().optional(),
  }),
);

export const BottleneckSchema = z.preprocess(
  (raw) => {
    if (!isRecord(raw)) {
      return raw;
    }
    const next: Record<string, unknown> = { ...raw };
    if (next.name === undefined && next.metric !== undefined) {
      next.name = next.metric;
    }
    if (next.impact === undefined && next.headroom !== undefined) {
      next.impact = next.headroom;
    }
    return next;
  },
  z.object({
    id: z.string().optional(),
    name: z.string().min(1),
    loopType: z.enum(LOOP_TYPES),
    severity: z.enum(DEFECT_SEVERITIES).optional(),
    score: z.number().finite().optional(),
    impact: z.number().finite().optional(),
    faultUnits: z.array(z.string()).default([]),
    diagnosis: z.string(),
    prescription: z.string(),
    promptPatch: z.string().optional(),
    suggestedParams: z.record(z.string(), z.unknown()).optional(),
  }),
);

export const EvaluationReportSchema = z.preprocess(
  (raw) => {
    if (!isRecord(raw)) {
      return raw;
    }
    const next: Record<string, unknown> = { ...raw };
    if (isRecord(raw.axes)) {
      next.metrics = isRecord(raw.metrics)
        ? { ...raw.axes, ...raw.metrics }
        : { ...raw.axes };
    }
    return next;
  },
  z.object({
    compositeScore: z.number().finite(),
    metrics: z.record(z.string(), z.number().finite()).default({}),
    guardrails: z.array(GuardrailResultSchema).default([]),
    bottlenecks: z.array(BottleneckSchema).default([]),
    graderVersion: z.string().optional(),
    summary: z.string().optional(),
    timestamp: z.string().optional(),
  }),
);

export const OuterLoopPatchSchema = z.object({
  defectId: z.string().optional(),
  bottleneckName: z.string().min(1),
  severity: z.enum(DEFECT_SEVERITIES),
  faultUnits: z.array(z.string()),
  diagnosis: z.string(),
  prescription: z.string(),
  promptPatch: z.string(),
  createdAt: z.string(),
});

export const NextGenPatchesFileSchema = z.object({
  version: z.literal(1),
  iteration: z.number().int().min(1),
  sourceFingerprint: z.string(),
  updatedAt: z.string(),
  patches: z.array(OuterLoopPatchSchema),
});

export const ExperimentEntrySchema = z.object({
  iteration: z.number().int().min(1),
  parentIteration: z.number().int().min(1).optional(),
  timestamp: z.string(),
  label: z.string().optional(),
  decision: z.enum(DECISIONS),
  reason: z.string(),
  compositeScore: z.number().finite(),
  bestScoreBefore: z.number().finite().nullable(),
  bestScoreAfter: z.number().finite(),
  scoreDelta: z.number().finite().nullable(),
  paramPatch: z.record(z.string(), z.unknown()),
  paramsSnapshot: z.record(z.string(), z.unknown()),
  metrics: z.record(z.string(), z.number().finite()),
  guardrails: z.array(GuardrailResultSchema),
  failedGuardrails: z.array(z.string()),
  outerLoopPatches: z.array(OuterLoopPatchSchema),
  sourceFingerprint: z.string(),
});

export const ReviewRecordSchema = z.object({
  id: z.string().min(1),
  unit: z.string().min(1),
  artifactPath: z.string().min(1),
  artifactSha256: z.string().regex(/^[a-f0-9]{64}$/i),
  generator: z.string().min(1),
  reviewer: z.string().min(1),
  verdict: z.enum(REVIEW_VERDICTS),
  notes: z.string(),
  defectsFound: z.array(z.string()),
  createdAt: z.string(),
  supersededAt: z.string().optional(),
  supersededBy: z.string().optional(),
});

export const ReviewLedgerSchema = z.object({
  version: z.literal(1),
  reviews: z.array(ReviewRecordSchema),
  updatedAt: z.string(),
});

export const IslandStateSchema = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  strategyHint: z.string(),
  parentIter: z.number().int().min(1).nullable(),
  bestIter: z.number().int().min(1).nullable(),
  bestScore: z.number().finite().nullable(),
  bestValid: z.boolean(),
  bestFailedGuardrails: z.number().int().min(0),
  bestViolationMagnitude: z.number().finite().min(0),
  runtimeMs: z.number().finite().nullable(),
  evalCount: z.number().int().min(0),
  codeSizeBytes: z.number().int().min(0),
  artifactSha256: z.string().nullable(),
  snapshotDir: z.string().min(1),
  stagnationCount: z.number().int().min(0),
  status: z.enum(ISLAND_STATUSES),
  updatedAt: z.string(),
});

export const CrossoverRecordSchema = z.object({
  generation: z.number().int().min(0),
  timestamp: z.string(),
  parentIslandIds: z.array(z.string().min(1)),
  parentIters: z.array(z.number().int().min(1).nullable()),
  childIslandId: z.string().min(1).optional(),
  childIter: z.number().int().min(1).optional(),
});

export const IslandArchiveStateSchema = z.object({
  version: z.literal(1),
  generation: z.number().int().min(0),
  totalEvals: z.number().int().min(0),
  islands: z.array(IslandStateSchema),
  crossoverHistory: z.array(CrossoverRecordSchema),
  updatedAt: z.string(),
});
