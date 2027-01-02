import fs from "node:fs";
import type {
  DoctorFinding,
  DoctorReport,
  ExperimentEntry,
  RsiConfig,
  WorkspacePaths,
} from "../types.js";
import { listReviews } from "./review.js";
import {
  BestConfigFileSchema,
  BestRepairFileSchema,
  DefectRegistrySchema,
  ExperimentEntrySchema,
  NextGenPatchesFileSchema,
  ReviewLedgerSchema,
  RsiConfigSchema,
} from "./schemas.js";
import {
  computeSourceFingerprint,
  isWorkspaceInitialized,
  readJson,
  readJsonl,
} from "./storage.js";

export function runDoctor(paths: WorkspacePaths): DoctorReport {
  const findings: DoctorFinding[] = [];

  if (!isWorkspaceInitialized(paths)) {
    findings.push({
      level: "error",
      code: "NOT_INITIALIZED",
      message: `RSI workspace not initialized at ${paths.rsiDir}. Run "rsi init" first.`,
    });
    return {
      ok: false,
      errors: 1,
      warnings: 0,
      findings,
      workspaceDir: paths.rsiDir,
      currentFingerprint: "",
    };
  }

  let config: RsiConfig | null = null;
  try {
    const raw = readJson<unknown>(paths.configPath);
    const parsed = RsiConfigSchema.safeParse(raw);
    if (!parsed.success) {
      findings.push({
        level: "error",
        code: "INVALID_SCHEMA",
        ref: paths.configPath,
        message: `Invalid config.json schema: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
      });
    } else {
      config = parsed.data;
    }
  } catch (err) {
    findings.push({
      level: "error",
      code: "INVALID_SCHEMA",
      ref: paths.configPath,
      message: err instanceof Error ? err.message : String(err),
    });
  }

  const currentFingerprint = config
    ? computeSourceFingerprint(paths.rootDir, config.fingerprintPaths)
    : "";

  let bestRepairInfo: { failedGuardrailCount: number; iteration: number } | null = null;
  const bestRepairExists = fs.existsSync(paths.bestRepairPath);
  if (bestRepairExists) {
    try {
      const raw = readJson<unknown>(paths.bestRepairPath);
      const parsed = BestRepairFileSchema.safeParse(raw);
      if (!parsed.success) {
        findings.push({
          level: "error",
          code: "INVALID_SCHEMA",
          ref: paths.bestRepairPath,
          message: `Invalid best_repair.json schema: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
        });
      } else {
        bestRepairInfo = {
          failedGuardrailCount: parsed.data.failedGuardrailCount,
          iteration: parsed.data.iteration,
        };
      }
    } catch (err) {
      findings.push({
        level: "error",
        code: "INVALID_SCHEMA",
        ref: paths.bestRepairPath,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (fs.existsSync(paths.bestConfigPath)) {
    try {
      const raw = readJson<unknown>(paths.bestConfigPath);
      const parsed = BestConfigFileSchema.safeParse(raw);
      if (!parsed.success) {
        findings.push({
          level: "error",
          code: "INVALID_SCHEMA",
          ref: paths.bestConfigPath,
          message: `Invalid best_config.json schema: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
        });
      }
    } catch (err) {
      findings.push({
        level: "error",
        code: "INVALID_SCHEMA",
        ref: paths.bestConfigPath,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  } else if (bestRepairInfo) {
    findings.push({
      level: "info",
      code: "PHASE_I_REPAIR",
      ref: paths.bestRepairPath,
      message: `Phase-I feasibility repair in progress (${bestRepairInfo.failedGuardrailCount} failed guardrail(s), iter ${bestRepairInfo.iteration}). No all-guardrails-passing baseline yet.`,
    });
  } else if (!bestRepairExists) {
    findings.push({
      level: "info",
      code: "NO_BASELINE",
      message: "No baseline recorded yet. Run \"rsi run --baseline ...\" to establish one.",
    });
  }

  if (fs.existsSync(paths.defectsPath)) {
    try {
      const raw = readJson<unknown>(paths.defectsPath);
      const parsed = DefectRegistrySchema.safeParse(raw);
      if (!parsed.success) {
        findings.push({
          level: "error",
          code: "INVALID_SCHEMA",
          ref: paths.defectsPath,
          message: `Invalid defects.json schema: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
        });
      } else {
        for (const defect of parsed.data.defects) {
          if (defect.nonCircular === false) {
            findings.push({
              level: "error",
              code: "CIRCULAR_GATE",
              ref: defect.id,
              message: `Defect ${defect.id} (${defect.title}) has a circular gate (nonCircular === false).`,
            });
          }
          if (defect.severity === "critical" && defect.stage !== "verified") {
            findings.push({
              level: "warn",
              code: "UNVERIFIED_CRITICAL_DEFECT",
              ref: defect.id,
              message: `Critical defect ${defect.id} (${defect.title}) is at stage "${defect.stage}", not "verified".`,
            });
          }
        }
      }
    } catch (err) {
      findings.push({
        level: "error",
        code: "INVALID_SCHEMA",
        ref: paths.defectsPath,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (fs.existsSync(paths.ledgerPath)) {
    try {
      const rawEntries = readJsonl<unknown>(paths.ledgerPath);
      const validEntries: ExperimentEntry[] = [];
      for (let i = 0; i < rawEntries.length; i += 1) {
        const parsed = ExperimentEntrySchema.safeParse(rawEntries[i]);
        if (!parsed.success) {
          findings.push({
            level: "error",
            code: "INVALID_SCHEMA",
            ref: `${paths.ledgerPath}:${i + 1}`,
            message: `Invalid ledger.jsonl entry at line ${i + 1}: ${parsed.error.issues.map((issue) => issue.message).join("; ")}`,
          });
        } else {
          validEntries.push(parsed.data);
          for (const guardrail of parsed.data.guardrails) {
            if (guardrail.nonCircular === false) {
              findings.push({
                level: "error",
                code: "CIRCULAR_GATE",
                ref: `iter:${parsed.data.iteration}:${guardrail.name}`,
                message: `Iteration ${parsed.data.iteration} guardrail "${guardrail.name}" is marked circular (nonCircular === false).`,
              });
            }
          }
        }
      }

      if (currentFingerprint && validEntries.length > 0) {
        const latest = validEntries[validEntries.length - 1];
        if (latest && latest.sourceFingerprint !== currentFingerprint) {
          findings.push({
            level: "warn",
            code: "STALE_LEDGER_FINGERPRINT",
            ref: `iter:${latest.iteration}`,
            message: `Latest ledger fingerprint (${latest.sourceFingerprint.slice(0, 12)}) does not match current source fingerprint (${currentFingerprint.slice(0, 12)}).`,
          });
        }
      }
    } catch (err) {
      findings.push({
        level: "error",
        code: "INVALID_SCHEMA",
        ref: paths.ledgerPath,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (fs.existsSync(paths.reviewsPath)) {
    try {
      const raw = readJson<unknown>(paths.reviewsPath);
      const parsed = ReviewLedgerSchema.safeParse(raw);
      if (!parsed.success) {
        findings.push({
          level: "error",
          code: "INVALID_SCHEMA",
          ref: paths.reviewsPath,
          message: `Invalid reviews.json schema: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
        });
      } else {
        for (const review of parsed.data.reviews) {
          if (
            review.reviewer.trim().toLowerCase() ===
            review.generator.trim().toLowerCase()
          ) {
            findings.push({
              level: "error",
              code: "SELF_CERTIFIED_REVIEW",
              ref: review.id,
              message: `Review ${review.id} for unit "${review.unit}" has identical reviewer and generator ("${review.reviewer}").`,
            });
          }
        }
        const activeReviews = listReviews(paths, { includeSuperseded: false });
        for (const review of activeReviews) {
          if (review.missingArtifact) {
            findings.push({
              level: "error",
              code: "MISSING_REVIEW_ARTIFACT",
              ref: review.id,
              message: `Review ${review.id} for unit "${review.unit}" references missing artifact "${review.artifactPath}".`,
            });
          } else if (review.stale) {
            findings.push({
              level: "error",
              code: "STALE_REVIEW_SHA",
              ref: review.id,
              message: `Review ${review.id} for unit "${review.unit}" is stale (reviewed ${review.artifactSha256.slice(0, 12)}, current ${review.currentSha256?.slice(0, 12)}).`,
            });
          }
        }
      }
    } catch (err) {
      findings.push({
        level: "error",
        code: "INVALID_SCHEMA",
        ref: paths.reviewsPath,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (fs.existsSync(paths.nextGenPatchesPath)) {
    try {
      const raw = readJson<unknown>(paths.nextGenPatchesPath);
      const parsed = NextGenPatchesFileSchema.safeParse(raw);
      if (!parsed.success) {
        findings.push({
          level: "error",
          code: "INVALID_SCHEMA",
          ref: paths.nextGenPatchesPath,
          message: `Invalid next_gen_patches.json schema: ${parsed.error.issues.map((i) => i.message).join("; ")}`,
        });
      } else if (parsed.data.patches.length > 0) {
        findings.push({
          level: "info",
          code: "ACTIVE_OUTER_PATCHES",
          ref: paths.nextGenPatchesPath,
          message: `${parsed.data.patches.length} outer-loop generation patch(es) awaiting action.`,
        });
      }
    } catch (err) {
      findings.push({
        level: "error",
        code: "INVALID_SCHEMA",
        ref: paths.nextGenPatchesPath,
        message: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const errors = findings.filter((f) => f.level === "error").length;
  const warnings = findings.filter((f) => f.level === "warn").length;

  return {
    ok: errors === 0,
    errors,
    warnings,
    findings,
    workspaceDir: paths.rsiDir,
    currentFingerprint,
  };
}
