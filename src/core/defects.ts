import {
  DEFECT_SEVERITIES,
  DEFECT_STAGES,
  LOOP_TYPES,
  type Defect,
  type DefectRegistry,
  type DefectSeverity,
  type DefectStage,
  type LoopType,
  type WorkspacePaths,
} from "../types.js";
import { assertSafeRegexPattern } from "./guard.js";
import { atomicWriteJson, nowIso, readJsonIfExists } from "./storage.js";

export interface CaptureDefectInput {
  title: string;
  description?: string;
  severity?: DefectSeverity;
  scopes?: string[];
  loopType?: LoopType;
  positiveConstraint?: string;
  negativeConstraint?: string;
  forbiddenPatterns?: string[];
  requiredTokens?: string[];
  contextTriggers?: string[];
  gateName?: string;
  faultUnits?: string[];
  note?: string;
}

export interface AdvanceDefectOptions {
  note?: string;
  evidence?: string;
  sweepScope?: string;
  gateName?: string;
  nonCircular?: boolean;
  verificationEvidence?: string;
  positiveConstraint?: string;
  negativeConstraint?: string;
  forbiddenPatterns?: string[];
  requiredTokens?: string[];
  contextTriggers?: string[];
  faultUnits?: string[];
}

export interface ListDefectsFilter {
  stage?: DefectStage;
  severity?: DefectSeverity;
  scope?: string;
  loopType?: LoopType;
}

export function createEmptyRegistry(): DefectRegistry {
  return {
    version: 1,
    nextId: 1,
    defects: [],
    updatedAt: nowIso(),
  };
}

export function formatDefectId(num: number): string {
  return `DEF-${String(num).padStart(3, "0")}`;
}

function validateRegexPatterns(patterns: readonly string[]): void {
  for (const pattern of patterns) {
    assertSafeRegexPattern(pattern, "forbiddenPattern");
  }
}

function normalizeStringList(items?: readonly string[]): string[] {
  if (!items) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const trimmed = item.trim();
    if (trimmed.length > 0 && !seen.has(trimmed)) {
      seen.add(trimmed);
      out.push(trimmed);
    }
  }
  return out;
}

export function captureDefect(
  registry: DefectRegistry,
  input: CaptureDefectInput,
): { registry: DefectRegistry; defect: Defect } {
  const title = input.title.trim();
  if (title.length === 0) {
    throw new Error("Defect title must be non-empty.");
  }

  const severity: DefectSeverity = input.severity ?? "medium";
  if (!DEFECT_SEVERITIES.includes(severity)) {
    throw new Error(
      `Invalid severity "${severity}". Expected one of: ${DEFECT_SEVERITIES.join(", ")}.`,
    );
  }

  const loopType: LoopType = input.loopType ?? "OUTER_LOOP_GENERATION";
  if (!LOOP_TYPES.includes(loopType)) {
    throw new Error(
      `Invalid loopType "${loopType}". Expected one of: ${LOOP_TYPES.join(", ")}.`,
    );
  }

  const forbiddenPatterns = normalizeStringList(input.forbiddenPatterns);
  validateRegexPatterns(forbiddenPatterns);

  const timestamp = nowIso();
  const id = formatDefectId(registry.nextId);
  const defect: Defect = {
    id,
    title,
    description: input.description?.trim() ?? title,
    severity,
    stage: "open",
    scopes: normalizeStringList(input.scopes).map((s) => s.toLowerCase()),
    loopType,
    positiveConstraint: input.positiveConstraint?.trim() || undefined,
    negativeConstraint: input.negativeConstraint?.trim() || undefined,
    forbiddenPatterns,
    requiredTokens: normalizeStringList(input.requiredTokens),
    contextTriggers: normalizeStringList(input.contextTriggers),
    gateName: input.gateName?.trim() || undefined,
    faultUnits: normalizeStringList(input.faultUnits),
    createdAt: timestamp,
    updatedAt: timestamp,
    history: [
      {
        stage: "open",
        timestamp,
        note: input.note?.trim() || "Defect captured.",
      },
    ],
  };

  const nextRegistry: DefectRegistry = {
    version: 1,
    nextId: registry.nextId + 1,
    defects: [...registry.defects, defect],
    updatedAt: timestamp,
  };

  return { registry: nextRegistry, defect };
}

export function advanceDefect(
  registry: DefectRegistry,
  id: string,
  targetStage: DefectStage,
  options: AdvanceDefectOptions = {},
): { registry: DefectRegistry; defect: Defect } {
  if (!DEFECT_STAGES.includes(targetStage)) {
    throw new Error(
      `Invalid stage "${targetStage}". Expected one of: ${DEFECT_STAGES.join(", ")}.`,
    );
  }

  const normalizedId = id.trim().toUpperCase();
  const index = registry.defects.findIndex((d) => d.id.toUpperCase() === normalizedId);
  if (index === -1) {
    throw new Error(`Defect "${id}" not found.`);
  }

  const existing = registry.defects[index];
  if (!existing) {
    throw new Error(`Defect "${id}" not found.`);
  }

  const currentIdx = DEFECT_STAGES.indexOf(existing.stage);
  const targetIdx = DEFECT_STAGES.indexOf(targetStage);

  if (targetIdx !== currentIdx + 1) {
    const expectedNext = DEFECT_STAGES[currentIdx + 1];
    if (expectedNext) {
      throw new Error(
        `Illegal stage transition for ${existing.id}: "${existing.stage}" -> "${targetStage}". Next legal stage is "${expectedNext}".`,
      );
    }
    throw new Error(
      `Illegal stage transition for ${existing.id}: defect is already at terminal stage "${existing.stage}".`,
    );
  }

  const forbiddenPatterns = options.forbiddenPatterns
    ? normalizeStringList([...existing.forbiddenPatterns, ...options.forbiddenPatterns])
    : existing.forbiddenPatterns;
  if (options.forbiddenPatterns) {
    validateRegexPatterns(forbiddenPatterns);
  }

  const timestamp = nowIso();
  const updated: Defect = {
    ...existing,
    stage: targetStage,
    sweepScope: options.sweepScope?.trim() || existing.sweepScope,
    gateName: options.gateName?.trim() || existing.gateName,
    nonCircular:
      options.nonCircular !== undefined ? options.nonCircular : existing.nonCircular,
    verificationEvidence:
      options.verificationEvidence?.trim() ||
      (targetStage === "verified" ? options.evidence?.trim() : undefined) ||
      existing.verificationEvidence,
    positiveConstraint:
      options.positiveConstraint?.trim() || existing.positiveConstraint,
    negativeConstraint:
      options.negativeConstraint?.trim() || existing.negativeConstraint,
    forbiddenPatterns,
    requiredTokens: options.requiredTokens
      ? normalizeStringList([...existing.requiredTokens, ...options.requiredTokens])
      : existing.requiredTokens,
    contextTriggers: options.contextTriggers
      ? normalizeStringList([...existing.contextTriggers, ...options.contextTriggers])
      : existing.contextTriggers,
    faultUnits: options.faultUnits
      ? normalizeStringList([...existing.faultUnits, ...options.faultUnits])
      : existing.faultUnits,
    updatedAt: timestamp,
    history: [
      ...existing.history,
      {
        stage: targetStage,
        timestamp,
        note: options.note?.trim() || undefined,
        evidence: options.evidence?.trim() || undefined,
      },
    ],
  };

  const nextDefects = [...registry.defects];
  nextDefects[index] = updated;

  const nextRegistry: DefectRegistry = {
    ...registry,
    defects: nextDefects,
    updatedAt: timestamp,
  };

  return { registry: nextRegistry, defect: updated };
}

export type VerifyDefectOptions = AdvanceDefectOptions;

export interface VerifyDefectResult {
  registry: DefectRegistry;
  defect: Defect;
  alreadyVerified: boolean;
}

export function verifyDefect(
  registry: DefectRegistry,
  id: string,
  options: VerifyDefectOptions = {},
): VerifyDefectResult {
  const normalizedId = id.trim().toUpperCase();
  const existing = registry.defects.find((d) => d.id.toUpperCase() === normalizedId);
  if (!existing) {
    throw new Error(`Defect "${id}" not found.`);
  }

  if (existing.stage === "verified") {
    return {
      registry,
      defect: existing,
      alreadyVerified: true,
    };
  }

  const currentIdx = DEFECT_STAGES.indexOf(existing.stage);
  let nextRegistry = registry;
  let updatedDefect = existing;

  for (let i = currentIdx + 1; i < DEFECT_STAGES.length; i += 1) {
    const nextStage = DEFECT_STAGES[i];
    if (!nextStage) {
      continue;
    }
    const isFinal = nextStage === "verified";
    const isFirstStep = i === currentIdx + 1;
    const step = advanceDefect(nextRegistry, existing.id, nextStage, {
      ...(isFirstStep
        ? {
            sweepScope: options.sweepScope,
            gateName: options.gateName,
            nonCircular: options.nonCircular,
            verificationEvidence: options.verificationEvidence,
            positiveConstraint: options.positiveConstraint,
            negativeConstraint: options.negativeConstraint,
            forbiddenPatterns: options.forbiddenPatterns,
            requiredTokens: options.requiredTokens,
            contextTriggers: options.contextTriggers,
            faultUnits: options.faultUnits,
          }
        : {}),
      note: isFinal
        ? options.note ?? "Verified via atomic verify."
        : `Auto-advanced to "${nextStage}" during verify.`,
      evidence: isFinal ? options.evidence : undefined,
    });
    nextRegistry = step.registry;
    updatedDefect = step.defect;
  }

  return {
    registry: nextRegistry,
    defect: updatedDefect,
    alreadyVerified: false,
  };
}

export interface ReopenDefectOptions {
  note?: string;
  evidence?: string;
}

export function reopenDefect(
  registry: DefectRegistry,
  id: string,
  options: ReopenDefectOptions = {},
): { registry: DefectRegistry; defect: Defect } {
  const normalizedId = id.trim().toUpperCase();
  const index = registry.defects.findIndex((d) => d.id.toUpperCase() === normalizedId);
  if (index === -1) {
    throw new Error(`Defect "${id}" not found.`);
  }

  const existing = registry.defects[index];
  if (!existing) {
    throw new Error(`Defect "${id}" not found.`);
  }

  if (existing.stage !== "verified") {
    throw new Error(
      `Illegal reopen for ${existing.id}: defect is at stage "${existing.stage}", expected "verified".`,
    );
  }

  const timestamp = nowIso();
  const updated: Defect = {
    ...existing,
    stage: "open",
    recurrenceCount: (existing.recurrenceCount ?? 0) + 1,
    updatedAt: timestamp,
    history: [
      ...existing.history,
      {
        stage: "open",
        timestamp,
        note: options.note?.trim() || "Defect reopened due to recurrence.",
        evidence: options.evidence?.trim() || undefined,
      },
    ],
  };

  const nextDefects = [...registry.defects];
  nextDefects[index] = updated;

  const nextRegistry: DefectRegistry = {
    ...registry,
    defects: nextDefects,
    updatedAt: timestamp,
  };

  return { registry: nextRegistry, defect: updated };
}

export function listDefects(
  registry: DefectRegistry,
  filter: ListDefectsFilter = {},
): Defect[] {
  const scopeFilter = filter.scope?.trim().toLowerCase();
  return registry.defects.filter((defect) => {
    if (filter.stage && defect.stage !== filter.stage) {
      return false;
    }
    if (filter.severity && defect.severity !== filter.severity) {
      return false;
    }
    if (filter.loopType && defect.loopType !== filter.loopType) {
      return false;
    }
    if (scopeFilter) {
      if (
        defect.scopes.length > 0 &&
        !defect.scopes.some((s) => s.toLowerCase() === scopeFilter)
      ) {
        return false;
      }
    }
    return true;
  });
}

export function loadDefectRegistry(paths: WorkspacePaths): DefectRegistry {
  return readJsonIfExists<DefectRegistry>(paths.defectsPath) ?? createEmptyRegistry();
}

export function saveDefectRegistry(
  paths: WorkspacePaths,
  registry: DefectRegistry,
): void {
  atomicWriteJson(paths.defectsPath, registry);
}
