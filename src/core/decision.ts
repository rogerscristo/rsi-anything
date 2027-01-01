import type {
  Bottleneck,
  DecisionOutcome,
  DefectSeverity,
  EvaluationReport,
  OuterLoopPatch,
} from "../types.js";
import { nowIso } from "./storage.js";

export interface EvaluateDecisionInput {
  report: EvaluationReport;
  baselineOrBest: { compositeScore: number } | null;
  minImprovementDelta: number;
  isBaseline?: boolean;
}

const SEVERITY_RANK: Record<DefectSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const FLOAT_EPSILON = 1e-12;

function rankBottlenecks(bottlenecks: readonly Bottleneck[]): Bottleneck[] {
  return [...bottlenecks].sort((a, b) => {
    const sevA = SEVERITY_RANK[a.severity ?? "medium"];
    const sevB = SEVERITY_RANK[b.severity ?? "medium"];
    if (sevA !== sevB) {
      return sevB - sevA;
    }
    const impactA = a.impact ?? 0;
    const impactB = b.impact ?? 0;
    return impactB - impactA;
  });
}

function extractOuterLoopPatches(
  bottlenecks: readonly Bottleneck[],
): OuterLoopPatch[] {
  const timestamp = nowIso();
  const patches: OuterLoopPatch[] = [];
  for (const bottleneck of bottlenecks) {
    if (bottleneck.loopType !== "OUTER_LOOP_GENERATION") {
      continue;
    }
    const promptPatch =
      bottleneck.promptPatch?.trim() ||
      `Address ${bottleneck.name}: ${bottleneck.diagnosis}. Action: ${bottleneck.prescription}.`;
    patches.push({
      defectId: bottleneck.id,
      bottleneckName: bottleneck.name,
      severity: bottleneck.severity ?? "medium",
      faultUnits: [...bottleneck.faultUnits],
      diagnosis: bottleneck.diagnosis,
      prescription: bottleneck.prescription,
      promptPatch,
      createdAt: timestamp,
    });
  }
  return patches;
}

export function evaluateDecision(input: EvaluateDecisionInput): DecisionOutcome {
  const { report, baselineOrBest, minImprovementDelta, isBaseline = false } = input;

  if (!Number.isFinite(report.compositeScore)) {
    throw new Error(
      `Evaluation report compositeScore must be a finite number, received: ${String(report.compositeScore)}`,
    );
  }
  if (!Number.isFinite(minImprovementDelta) || minImprovementDelta < 0) {
    throw new Error(
      `minImprovementDelta must be a non-negative finite number, received: ${String(minImprovementDelta)}`,
    );
  }

  const failedGuardrails = report.guardrails.filter((g) => !g.passed);
  const rankedBottlenecks = rankBottlenecks(report.bottlenecks);
  const topBottleneck = rankedBottlenecks[0] ?? null;
  const outerLoopPatches = extractOuterLoopPatches(rankedBottlenecks);

  const bestScore = baselineOrBest?.compositeScore ?? null;
  const scoreDelta =
    bestScore === null
      ? null
      : Number((report.compositeScore - bestScore).toFixed(6));

  // Capture a broken starting baseline without blocking recording; caller skips best_config promotion.
  if (isBaseline && bestScore === null) {
    const reason =
      failedGuardrails.length > 0
        ? `Recorded baseline composite score ${report.compositeScore.toFixed(4)} with failed guardrails (${failedGuardrails.map((g) => g.name).join(", ")}); not promoted to best_config.`
        : `Recorded baseline composite score ${report.compositeScore.toFixed(4)} with all guardrails passing.`;
    return {
      decision: "BASELINE",
      reason,
      scoreDelta,
      failedGuardrails,
      outerLoopPatches,
    };
  }

  // Hard guardrail rule: ANY failing guardrail vetoes KEEP on non-baseline candidates even when compositeScore improves.
  if (failedGuardrails.length > 0) {
    const failedNames = failedGuardrails.map((g) => g.name).join(", ");
    if (topBottleneck?.loopType === "OUTER_LOOP_GENERATION") {
      return {
        decision: "OUTER_ESCALATE",
        reason: `Guardrail veto (${failedNames}); top bottleneck "${topBottleneck.name}" requires OUTER_LOOP_GENERATION.`,
        scoreDelta,
        failedGuardrails,
        outerLoopPatches,
      };
    }
    return {
      decision: "REVERT",
      reason: `Guardrail veto (${failedNames}); score delta ${scoreDelta === null ? "n/a" : scoreDelta.toFixed(4)} cannot override failed guardrails.`,
      scoreDelta,
      failedGuardrails,
      outerLoopPatches,
    };
  }

  if (isBaseline || bestScore === null) {
    return {
      decision: "BASELINE",
      reason: `Recorded baseline composite score ${report.compositeScore.toFixed(4)} with all guardrails passing.`,
      scoreDelta,
      failedGuardrails,
      outerLoopPatches,
    };
  }

  const requiredScore = bestScore + minImprovementDelta;
  if (report.compositeScore + FLOAT_EPSILON >= requiredScore) {
    return {
      decision: "KEEP",
      reason: `Improved composite score from ${bestScore.toFixed(4)} to ${report.compositeScore.toFixed(4)} (delta +${(scoreDelta ?? 0).toFixed(4)} >= min delta ${minImprovementDelta.toFixed(4)}).`,
      scoreDelta,
      failedGuardrails,
      outerLoopPatches,
    };
  }

  if (topBottleneck?.loopType === "OUTER_LOOP_GENERATION") {
    return {
      decision: "OUTER_ESCALATE",
      reason: `Composite score ${report.compositeScore.toFixed(4)} did not beat ${requiredScore.toFixed(4)}; top bottleneck "${topBottleneck.name}" requires OUTER_LOOP_GENERATION.`,
      scoreDelta,
      failedGuardrails,
      outerLoopPatches,
    };
  }

  return {
    decision: "REVERT",
    reason: `Composite score ${report.compositeScore.toFixed(4)} below required ${requiredScore.toFixed(4)} (best ${bestScore.toFixed(4)} + min delta ${minImprovementDelta.toFixed(4)}).`,
    scoreDelta,
    failedGuardrails,
    outerLoopPatches,
  };
}
