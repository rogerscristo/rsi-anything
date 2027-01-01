import type {
  BestConfigFile,
  DefectRegistry,
  ExperimentEntry,
  NextGenPatchesFile,
  RsiConfig,
  WorkspacePaths,
} from "../types.js";
import { loadDefectRegistry } from "./defects.js";
import { listReviews } from "./review.js";
import {
  assertWorkspaceInitialized,
  atomicWriteFile,
  isPlainObject,
  readJson,
  readJsonIfExists,
  readJsonl,
} from "./storage.js";

export interface DistillResult {
  lessonsPath: string;
  rsiLogPath: string;
  lessons: string;
  rsiLog: string;
}

function flattenParams(
  obj: Record<string, unknown>,
  prefix = "",
): Map<string, string> {
  const out = new Map<string, string>();
  for (const key of Object.keys(obj).sort()) {
    const value = obj[key];
    const fullKey = prefix ? `${prefix}.${key}` : key;
    if (isPlainObject(value)) {
      for (const [nestedKey, nestedVal] of flattenParams(value, fullKey)) {
        out.set(nestedKey, nestedVal);
      }
    } else {
      out.set(fullKey, JSON.stringify(value));
    }
  }
  return out;
}

function formatParamDiff(
  previous: Record<string, unknown>,
  current: Record<string, unknown>,
): string[] {
  const prevMap = flattenParams(previous);
  const currMap = flattenParams(current);
  const keys = [...new Set([...prevMap.keys(), ...currMap.keys()])].sort();
  const diffs: string[] = [];
  for (const key of keys) {
    const before = prevMap.get(key);
    const after = currMap.get(key);
    if (before !== after) {
      diffs.push(`${key}: ${before ?? "<unset>"} -> ${after ?? "<unset>"}`);
    }
  }
  return diffs;
}

function escapeCell(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

function renderLessons(
  config: RsiConfig,
  bestConfig: BestConfigFile | null,
  ledger: readonly ExperimentEntry[],
  nextGenPatches: NextGenPatchesFile | null,
  activePass: number,
  activeFail: number,
  staleCount: number,
): string {
  const lines: string[] = [
    `# LESSONS — ${config.name}`,
    "",
    `- Template: \`${config.template}\``,
    `- Iterations: ${ledger.length}`,
    `- Best Score: ${bestConfig ? bestConfig.compositeScore.toFixed(4) : "n/a"}${bestConfig ? ` (iter ${bestConfig.iteration})` : ""}`,
    `- Min Improvement Delta: ${config.minImprovementDelta}`,
    `- Active Reviews: ${activePass} PASS, ${activeFail} FAIL, ${staleCount} stale`,
    "",
    "## Score Progression",
    "",
  ];

  if (ledger.length === 0) {
    lines.push("No iterations recorded yet.");
  } else {
    lines.push("| Iter | Decision | Score | Delta | Label | Failed Guardrails |");
    lines.push("| --- | --- | --- | --- | --- | --- |");
    for (const entry of ledger) {
      const delta =
        entry.scoreDelta === null
          ? "baseline"
          : `${entry.scoreDelta >= 0 ? "+" : ""}${entry.scoreDelta.toFixed(4)}`;
      const label = escapeCell(entry.label ?? "-");
      const failed =
        entry.failedGuardrails.length > 0
          ? escapeCell(entry.failedGuardrails.join(", "))
          : "-";
      lines.push(
        `| ${entry.iteration} | ${entry.decision} | ${entry.compositeScore.toFixed(4)} | ${delta} | ${label} | ${failed} |`,
      );
    }
  }

  lines.push("", "## Kept Mutations", "");
  const kept = ledger.filter((e) => e.decision === "BASELINE" || e.decision === "KEEP");
  if (kept.length === 0) {
    lines.push("No baseline or kept iterations yet.");
  } else {
    let prevParams: Record<string, unknown> = config.defaultParams;
    for (const entry of kept) {
      const diffs = formatParamDiff(prevParams, entry.paramsSnapshot);
      const heading = `### Iter ${entry.iteration} (${entry.decision}, score ${entry.compositeScore.toFixed(4)})${entry.label ? ` — ${entry.label}` : ""}`;
      lines.push(heading);
      if (diffs.length === 0) {
        lines.push("- Parameter diff: (no changes from baseline/previous params)");
      } else {
        for (const diff of diffs) {
          lines.push(`- \`${diff}\``);
        }
      }
      lines.push(`- Reason: ${entry.reason}`, "");
      prevParams = entry.paramsSnapshot;
    }
  }

  lines.push("## Reverted & Escalated Experiments", "");
  const rejected = ledger.filter(
    (e) => e.decision === "REVERT" || e.decision === "OUTER_ESCALATE",
  );
  if (rejected.length === 0) {
    lines.push("None.");
  } else {
    for (const entry of rejected) {
      lines.push(
        `- **Iter ${entry.iteration} (${entry.decision})** score ${entry.compositeScore.toFixed(4)}${entry.label ? ` [${entry.label}]` : ""}: ${entry.reason}`,
      );
    }
  }

  lines.push("", "## Active Outer-Loop Patches", "");
  const patches = nextGenPatches?.patches ?? [];
  if (patches.length === 0) {
    lines.push("None.");
  } else {
    for (const patch of patches) {
      const units = patch.faultUnits.length > 0 ? patch.faultUnits.join(", ") : "unspecified";
      lines.push(
        `### ${patch.bottleneckName} (${patch.severity})`,
        `- Fault Units: ${units}`,
        `- Diagnosis: ${patch.diagnosis}`,
        `- Prescription: ${patch.prescription}`,
        `- Prompt Patch: ${patch.promptPatch}`,
        "",
      );
    }
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

function renderRsiLog(config: RsiConfig, registry: DefectRegistry): string {
  const lines: string[] = [
    `# RSI_LOG — ${config.name}`,
    "",
    `Total Defects: ${registry.defects.length}`,
    "",
    "## Defect Summary",
    "",
  ];

  if (registry.defects.length === 0) {
    lines.push("No defects recorded yet.");
    return `${lines.join("\n")}\n`;
  }

  lines.push("| ID | Severity | Stage | Loop Type | Scopes | Title |");
  lines.push("| --- | --- | --- | --- | --- | --- |");
  for (const defect of registry.defects) {
    const scopes = defect.scopes.length > 0 ? defect.scopes.join(", ") : "global";
    lines.push(
      `| ${defect.id} | ${defect.severity} | ${defect.stage} | ${defect.loopType} | ${escapeCell(scopes)} | ${escapeCell(defect.title)} |`,
    );
  }

  lines.push("", "## 5-Step Post-Mortems", "");
  for (const defect of registry.defects) {
    lines.push(
      `### ${defect.id}: ${defect.title}`,
      "",
      `- Severity: \`${defect.severity}\``,
      `- Stage: \`${defect.stage}\``,
      `- Loop Type: \`${defect.loopType}\``,
      `- Scopes: ${defect.scopes.length > 0 ? defect.scopes.join(", ") : "global"}`,
      `- Description: ${defect.description}`,
    );
    if (defect.positiveConstraint) {
      lines.push(`- Positive Constraint: ${defect.positiveConstraint}`);
    }
    if (defect.negativeConstraint) {
      lines.push(`- Negative Constraint: ${defect.negativeConstraint}`);
    }
    if (defect.forbiddenPatterns.length > 0) {
      lines.push(
        `- Forbidden Patterns: ${defect.forbiddenPatterns.map((p) => `\`${p}\``).join(", ")}`,
      );
    }
    if (defect.requiredTokens.length > 0) {
      lines.push(
        `- Required Tokens: ${defect.requiredTokens.map((t) => `\`${t}\``).join(", ")}`,
      );
    }
    if (defect.gateName) {
      lines.push(
        `- Gate: \`${defect.gateName}\` (nonCircular: ${defect.nonCircular === undefined ? "unset" : String(defect.nonCircular)})`,
      );
    }
    if (defect.verificationEvidence) {
      lines.push(`- Verification Evidence: ${defect.verificationEvidence}`);
    }

    lines.push("", "#### Stage History", "");
    for (const entry of defect.history) {
      const extras = [
        entry.note ? entry.note : "",
        entry.evidence ? `evidence: ${entry.evidence}` : "",
      ]
        .filter(Boolean)
        .join(" | ");
      lines.push(
        `- **${entry.stage}** (${entry.timestamp})${extras ? ` — ${extras}` : ""}`,
      );
    }
    lines.push("");
  }

  return `${lines.join("\n").trimEnd()}\n`;
}

export function distillWorkspace(paths: WorkspacePaths): DistillResult {
  assertWorkspaceInitialized(paths);

  const config = readJson<RsiConfig>(paths.configPath);
  const bestConfig = readJsonIfExists<BestConfigFile>(paths.bestConfigPath);
  const registry = loadDefectRegistry(paths);
  const ledger = readJsonl<ExperimentEntry>(paths.ledgerPath);
  const nextGenPatches = readJsonIfExists<NextGenPatchesFile>(paths.nextGenPatchesPath);
  const reviews = listReviews(paths, { includeSuperseded: false });

  const activePass = reviews.filter((r) => r.verdict === "PASS").length;
  const activeFail = reviews.filter((r) => r.verdict === "FAIL").length;
  const staleCount = reviews.filter((r) => r.stale).length;

  const lessons = renderLessons(
    config,
    bestConfig,
    ledger,
    nextGenPatches,
    activePass,
    activeFail,
    staleCount,
  );
  const rsiLog = renderRsiLog(config, registry);

  atomicWriteFile(paths.lessonsPath, lessons);
  atomicWriteFile(paths.rsiLogPath, rsiLog);

  return {
    lessonsPath: paths.lessonsPath,
    rsiLogPath: paths.rsiLogPath,
    lessons,
    rsiLog,
  };
}
