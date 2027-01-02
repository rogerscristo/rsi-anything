import type {
  Bottleneck,
  DecisionOutcome,
  DefectSeverity,
  EvaluationReport,
  GuardrailResult,
  OuterLoopPatch,
  TieBreakRule,
} from "../types.js";
import { nowIso } from "./storage.js";

export interface EvaluateDecisionInput {
  report: EvaluationReport;
  baselineOrBest: { compositeScore: number; metrics?: Record<string, number> } | null;
  minImprovementDelta: number;
  isBaseline?: boolean;
  tieBreak?: TieBreakRule | null;
}

const SEVERITY_RANK: Record<DefectSeverity, number> = {
  critical: 4,
  high: 3,
  medium: 2,
  low: 1,
};

const FLOAT_EPSILON = 1e-12;

export function computeGuardrailViolationMagnitude(
  guardrail: GuardrailResult,
): number {
  if (guardrail.passed) {
    return 0;
  }
  if (
    typeof guardrail.violationMagnitude === "number" &&
    Number.isFinite(guardrail.violationMagnitude) &&
    guardrail.violationMagnitude >= 0
  ) {
    return guardrail.violationMagnitude;
  }
  if (
    typeof guardrail.value === "number" &&
    Number.isFinite(guardrail.value) &&
    typeof guardrail.threshold === "number" &&
    Number.isFinite(guardrail.threshold)
  ) {
    return Math.abs(guardrail.value - guardrail.threshold);
  }
  return 1;
}

export function computeTotalViolationMagnitude(
  failedGuardrails: readonly GuardrailResult[],
): number {
  let total = 0;
  for (const guardrail of failedGuardrails) {
    total += computeGuardrailViolationMagnitude(guardrail);
  }
  return Number(total.toFixed(6));
}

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
  const {
    report,
    baselineOrBest,
    minImprovementDelta,
    isBaseline = false,
    tieBreak = null,
  } = input;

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
  if (
    tieBreak?.minDelta !== undefined &&
    (!Number.isFinite(tieBreak.minDelta) || tieBreak.minDelta < 0)
  ) {
    throw new Error(
      `tieBreak.minDelta must be a non-negative finite number, received: ${String(tieBreak.minDelta)}`,
    );
  }

  const failedGuardrails = report.guardrails.filter((g) => !g.passed);
  const violationMagnitude = computeTotalViolationMagnitude(failedGuardrails);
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
      violationMagnitude,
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
        violationMagnitude,
        outerLoopPatches,
      };
    }
    return {
      decision: "REVERT",
      reason: `Guardrail veto (${failedNames}); score delta ${scoreDelta === null ? "n/a" : scoreDelta.toFixed(4)} cannot override failed guardrails.`,
      scoreDelta,
      failedGuardrails,
      violationMagnitude,
      outerLoopPatches,
    };
  }

  if (isBaseline || bestScore === null) {
    return {
      decision: "BASELINE",
      reason: `Recorded baseline composite score ${report.compositeScore.toFixed(4)} with all guardrails passing.`,
      scoreDelta,
      failedGuardrails,
      violationMagnitude,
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
      violationMagnitude,
      outerLoopPatches,
    };
  }

  // Secondary tie-breaker: only when all guardrails pass and primary score did not regress.
  if (tieBreak && report.compositeScore + FLOAT_EPSILON >= bestScore) {
    const candMetric = report.metrics[tieBreak.metric];
    const bestMetric = baselineOrBest?.metrics?.[tieBreak.metric];
    if (
      typeof candMetric === "number" &&
      Number.isFinite(candMetric) &&
      typeof bestMetric === "number" &&
      Number.isFinite(bestMetric)
    ) {
      const minDelta = tieBreak.minDelta ?? 0;
      const improved =
        tieBreak.direction === "min"
          ? minDelta > 0
            ? candMetric <= bestMetric - minDelta + FLOAT_EPSILON
            : candMetric < bestMetric - FLOAT_EPSILON
          : minDelta > 0
            ? candMetric + FLOAT_EPSILON >= bestMetric + minDelta
            : candMetric > bestMetric + FLOAT_EPSILON;
      if (improved) {
        const delta = candMetric - bestMetric;
        const deltaText = delta >= 0 ? `+${delta.toFixed(4)}` : delta.toFixed(4);
        return {
          decision: "KEEP",
          reason: `Tie-break KEEP on "${tieBreak.metric}" (${tieBreak.direction}): ${bestMetric.toFixed(4)} -> ${candMetric.toFixed(4)} (delta ${deltaText}) with composite score ${report.compositeScore.toFixed(4)} (best ${bestScore.toFixed(4)}).`,
          scoreDelta,
          failedGuardrails,
          violationMagnitude,
          outerLoopPatches,
        };
      }
    }
  }

  if (topBottleneck?.loopType === "OUTER_LOOP_GENERATION") {
    return {
      decision: "OUTER_ESCALATE",
      reason: `Composite score ${report.compositeScore.toFixed(4)} did not beat ${requiredScore.toFixed(4)}; top bottleneck "${topBottleneck.name}" requires OUTER_LOOP_GENERATION.`,
      scoreDelta,
      failedGuardrails,
      violationMagnitude,
      outerLoopPatches,
    };
  }

  return {
    decision: "REVERT",
    reason: `Composite score ${report.compositeScore.toFixed(4)} below required ${requiredScore.toFixed(4)} (best ${bestScore.toFixed(4)} + min delta ${minImprovementDelta.toFixed(4)}).`,
    scoreDelta,
    failedGuardrails,
    violationMagnitude,
    outerLoopPatches,
  };
}
