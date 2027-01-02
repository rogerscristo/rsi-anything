import { describe, expect, it } from "vitest";
import {
  computeGuardrailViolationMagnitude,
  computeTotalViolationMagnitude,
  evaluateDecision,
} from "../src/core/decision.js";
import {
  BestRepairFileSchema,
  EvaluationReportSchema,
  GuardrailResultSchema,
} from "../src/core/schemas.js";
import type { EvaluationReport } from "../src/types.js";

describe("Decision engine", () => {
  it("records BASELINE when no best score exists and all guardrails pass", () => {
    const report: EvaluationReport = {
      compositeScore: 0.72,
      metrics: { quality: 0.72 },
      guardrails: [{ name: "format_valid", passed: true, nonCircular: true }],
      bottlenecks: [],
    };
    const outcome = evaluateDecision({
      report,
      baselineOrBest: null,
      minImprovementDelta: 0.02,
      isBaseline: true,
    });
    expect(outcome.decision).toBe("BASELINE");
    expect(outcome.scoreDelta).toBeNull();
    expect(outcome.failedGuardrails).toHaveLength(0);
  });

  it("enforces hard guardrail veto even when composite score increases sharply", () => {
    const report: EvaluationReport = {
      compositeScore: 0.99,
      metrics: { quality: 0.99 },
      guardrails: [
        { name: "format_valid", passed: true },
        { name: "no_clipping", passed: false, detail: "peak exceeded -1 dB" },
      ],
      bottlenecks: [
        {
          name: "limiter_ceiling",
          loopType: "INNER_LOOP_TUNABLE",
          severity: "high",
          faultUnits: ["track-a"],
          diagnosis: "Output peaks clip the limiter.",
          prescription: "Lower peakLimitDb.",
        },
      ],
    };
    const outcome = evaluateDecision({
      report,
      baselineOrBest: { compositeScore: 0.7 },
      minImprovementDelta: 0.01,
    });
    expect(outcome.decision).toBe("REVERT");
    expect(outcome.scoreDelta).toBeCloseTo(0.29, 6);
    expect(outcome.failedGuardrails.map((g) => g.name)).toEqual(["no_clipping"]);
  });

  it("returns OUTER_ESCALATE and extracts patches when guardrail fails on outer-loop bottleneck", () => {
    const report: EvaluationReport = {
      compositeScore: 0.95,
      metrics: { quality: 0.95 },
      guardrails: [{ name: "silhouette_match", passed: false }],
      bottlenecks: [
        {
          name: "minor_tuning",
          loopType: "INNER_LOOP_TUNABLE",
          severity: "low",
          faultUnits: ["unit-1"],
          diagnosis: "Tiny color drift.",
          prescription: "Adjust saturation.",
        },
        {
          id: "DEF-004",
          name: "limb_proportion_drift",
          loopType: "OUTER_LOOP_GENERATION",
          severity: "critical",
          impact: 0.4,
          faultUnits: ["walk-frame-3", "walk-frame-4"],
          diagnosis: "Legs stretch beyond rig bounds.",
          prescription: "Regenerate walk cycle with locked bone proportions.",
          promptPatch: "Keep fixed limb length across all frames.",
        },
      ],
    };
    const outcome = evaluateDecision({
      report,
      baselineOrBest: { compositeScore: 0.8 },
      minImprovementDelta: 0.01,
    });
    expect(outcome.decision).toBe("OUTER_ESCALATE");
    expect(outcome.outerLoopPatches).toHaveLength(1);
    expect(outcome.outerLoopPatches[0]).toMatchObject({
      defectId: "DEF-004",
      bottleneckName: "limb_proportion_drift",
      severity: "critical",
      faultUnits: ["walk-frame-3", "walk-frame-4"],
      promptPatch: "Keep fixed limb length across all frames.",
    });
  });

  it("applies minImprovementDelta cleanly including floating-point boundaries", () => {
    const passReport: EvaluationReport = {
      compositeScore: 0.3,
      metrics: { quality: 0.3 },
      guardrails: [{ name: "valid", passed: true }],
      bottlenecks: [],
    };
    const kept = evaluateDecision({
      report: passReport,
      baselineOrBest: { compositeScore: 0.1 },
      minImprovementDelta: 0.2,
    });
    expect(kept.decision).toBe("KEEP");

    const tinyGain = evaluateDecision({
      report: { ...passReport, compositeScore: 0.709 },
      baselineOrBest: { compositeScore: 0.7 },
      minImprovementDelta: 0.01,
    });
    expect(tinyGain.decision).toBe("REVERT");
  });

  it("escalates stalled candidates when top bottleneck requires outer-loop generation", () => {
    const report: EvaluationReport = {
      compositeScore: 0.705,
      metrics: { quality: 0.705 },
      guardrails: [{ name: "valid", passed: true }],
      bottlenecks: [
        {
          name: "topology_error",
          loopType: "OUTER_LOOP_GENERATION",
          severity: "high",
          faultUnits: ["mesh-a"],
          diagnosis: "Non-manifold geometry cannot be tuned by parameters.",
          prescription: "Regenerate base asset with manifold constraint.",
        },
      ],
    };
    const outcome = evaluateDecision({
      report,
      baselineOrBest: { compositeScore: 0.7 },
      minImprovementDelta: 0.02,
    });
    expect(outcome.decision).toBe("OUTER_ESCALATE");
    expect(outcome.outerLoopPatches).toHaveLength(1);
    expect(outcome.outerLoopPatches[0]?.promptPatch).toContain("topology_error");
  });

  it("normalizes axes, measured, metric, headroom, and graderVersion in EvaluationReportSchema", () => {
    const parsed = EvaluationReportSchema.parse({
      compositeScore: 81.5,
      axes: { edge_crispness: 90, shared: 10 },
      metrics: { shared: 42 },
      guardrails: [
        { name: "halo_ok", passed: true, measured: 0.012, threshold: "<= 0.030" },
        {
          name: "limb_lock",
          passed: false,
          measured: { hasLimbLock: false, strength: 0.5 },
        },
      ],
      bottlenecks: [
        {
          metric: "structural_silhouette",
          loopType: "OUTER_LOOP_GENERATION",
          headroom: 12.5,
          diagnosis: "Missing contour.",
          prescription: "Splice quadrant.",
        },
      ],
      graderVersion: "1.0.0",
    });

    expect(parsed.metrics).toEqual({ edge_crispness: 90, shared: 42 });
    expect(parsed.guardrails[0]?.value).toBe(0.012);
    expect(parsed.guardrails[1]?.value).toBe(
      JSON.stringify({ hasLimbLock: false, strength: 0.5 }),
    );
    expect(parsed.bottlenecks[0]?.name).toBe("structural_silhouette");
    expect(parsed.bottlenecks[0]?.impact).toBe(12.5);
    expect(parsed.graderVersion).toBe("1.0.0");
  });

  it("records failing initial baseline while keeping hard veto on non-baseline candidates", () => {
    const failingReport: EvaluationReport = {
      compositeScore: 45,
      metrics: { quality: 45 },
      guardrails: [{ name: "halo_ok", passed: false }],
      bottlenecks: [
        {
          name: "structural_silhouette",
          loopType: "OUTER_LOOP_GENERATION",
          faultUnits: ["sheet_02:TR"],
          diagnosis: "Broken starting state.",
          prescription: "Regenerate quadrant.",
        },
      ],
    };

    const baselineOutcome = evaluateDecision({
      report: failingReport,
      baselineOrBest: null,
      minImprovementDelta: 0.01,
      isBaseline: true,
    });
    expect(baselineOutcome.decision).toBe("BASELINE");
    expect(baselineOutcome.failedGuardrails.map((g) => g.name)).toEqual(["halo_ok"]);
    expect(baselineOutcome.outerLoopPatches).toHaveLength(1);

    const nonBaselineNoBest = evaluateDecision({
      report: failingReport,
      baselineOrBest: null,
      minImprovementDelta: 0.01,
      isBaseline: false,
    });
    expect(nonBaselineNoBest.decision).toBe("OUTER_ESCALATE");
  });

  it("promotes via secondary min tie-breaker when primary ties and guardrails pass", () => {
    const report: EvaluationReport = {
      compositeScore: 0.8,
      metrics: { quality: 0.8, runtime_ms: 85 },
      guardrails: [{ name: "valid", passed: true }],
      bottlenecks: [],
    };
    const kept = evaluateDecision({
      report,
      baselineOrBest: { compositeScore: 0.8, metrics: { quality: 0.8, runtime_ms: 100 } },
      minImprovementDelta: 0.01,
      tieBreak: { metric: "runtime_ms", direction: "min", minDelta: 15 },
    });
    expect(kept.decision).toBe("KEEP");
    expect(kept.reason).toContain("runtime_ms");
    expect(kept.reason).toContain("100.0000");
    expect(kept.reason).toContain("85.0000");
    expect(kept.reason).toContain("0.8000");

    const tooSmall = evaluateDecision({
      report: { ...report, metrics: { quality: 0.8, runtime_ms: 90 } },
      baselineOrBest: { compositeScore: 0.8, metrics: { quality: 0.8, runtime_ms: 100 } },
      minImprovementDelta: 0.01,
      tieBreak: { metric: "runtime_ms", direction: "min", minDelta: 15 },
    });
    expect(tooSmall.decision).toBe("REVERT");

    const zeroMinDeltaEqual = evaluateDecision({
      report: { ...report, metrics: { quality: 0.8, runtime_ms: 100 } },
      baselineOrBest: { compositeScore: 0.8, metrics: { quality: 0.8, runtime_ms: 100 } },
      minImprovementDelta: 0.01,
      tieBreak: { metric: "runtime_ms", direction: "min" },
    });
    expect(zeroMinDeltaEqual.decision).toBe("REVERT");
  });

  it("promotes via secondary max tie-breaker when primary ties or has tiny non-regressing gain", () => {
    const report: EvaluationReport = {
      compositeScore: 0.805,
      metrics: { quality: 0.805, throughput: 120 },
      guardrails: [{ name: "valid", passed: true }],
      bottlenecks: [],
    };
    const kept = evaluateDecision({
      report,
      baselineOrBest: { compositeScore: 0.8, metrics: { quality: 0.8, throughput: 100 } },
      minImprovementDelta: 0.02,
      tieBreak: { metric: "throughput", direction: "max", minDelta: 20 },
    });
    expect(kept.decision).toBe("KEEP");
    expect(kept.reason).toContain("throughput");
    expect(kept.reason).toContain("100.0000");
    expect(kept.reason).toContain("120.0000");

    const missingBestMetric = evaluateDecision({
      report,
      baselineOrBest: { compositeScore: 0.8, metrics: { quality: 0.8 } },
      minImprovementDelta: 0.02,
      tieBreak: { metric: "throughput", direction: "max" },
    });
    expect(missingBestMetric.decision).toBe("REVERT");
  });

  it("rejects tie-break promotion on primary score regression or failed guardrail", () => {
    const regressed = evaluateDecision({
      report: {
        compositeScore: 0.799,
        metrics: { runtime_ms: 10 },
        guardrails: [{ name: "valid", passed: true }],
        bottlenecks: [],
      },
      baselineOrBest: { compositeScore: 0.8, metrics: { runtime_ms: 100 } },
      minImprovementDelta: 0.01,
      tieBreak: { metric: "runtime_ms", direction: "min" },
    });
    expect(regressed.decision).toBe("REVERT");

    const vetoed = evaluateDecision({
      report: {
        compositeScore: 0.8,
        metrics: { runtime_ms: 10 },
        guardrails: [{ name: "accuracy_floor", passed: false }],
        bottlenecks: [],
      },
      baselineOrBest: { compositeScore: 0.8, metrics: { runtime_ms: 100 } },
      minImprovementDelta: 0.01,
      tieBreak: { metric: "runtime_ms", direction: "min" },
    });
    expect(vetoed.decision).toBe("REVERT");
    expect(vetoed.failedGuardrails.map((g) => g.name)).toEqual(["accuracy_floor"]);
  });

  it("computes continuous Phase-I violationMagnitude with explicit, numeric delta, and fallback values", () => {
    expect(computeGuardrailViolationMagnitude({ name: "ok", passed: true, value: 99, threshold: 0 })).toBe(0);
    expect(computeGuardrailViolationMagnitude({ name: "explicit", passed: false, violationMagnitude: 14 })).toBe(14);
    expect(computeGuardrailViolationMagnitude({ name: "numeric", passed: false, value: 5.5, threshold: 0.5 })).toBe(5);
    expect(computeGuardrailViolationMagnitude({ name: "fallback", passed: false, value: "bad", threshold: "<= 0" })).toBe(1);

    expect(
      computeTotalViolationMagnitude([
        { name: "a", passed: false, violationMagnitude: 14 },
        { name: "b", passed: false, value: 3, threshold: 1 },
        { name: "c", passed: false },
      ]),
    ).toBe(17);

    expect(
      GuardrailResultSchema.safeParse({ name: "g", passed: false, violationMagnitude: 2.5 }).success,
    ).toBe(true);
    expect(
      GuardrailResultSchema.safeParse({ name: "g", passed: false, violationMagnitude: -1 }).success,
    ).toBe(false);
    expect(
      BestRepairFileSchema.safeParse({
        version: 1,
        iteration: 1,
        compositeScore: 1,
        failedGuardrailCount: 1,
        failedGuardrails: ["g"],
        params: {},
        sourceFingerprint: "abc",
        updatedAt: "2027-01-01T00:00:00.000Z",
      }).success,
    ).toBe(true);
    expect(
      BestRepairFileSchema.safeParse({
        version: 1,
        iteration: 1,
        compositeScore: 1,
        failedGuardrailCount: 1,
        violationMagnitude: 5,
        failedGuardrails: ["g"],
        params: {},
        sourceFingerprint: "abc",
        updatedAt: "2027-01-01T00:00:00.000Z",
      }).success,
    ).toBe(true);
  });
});
