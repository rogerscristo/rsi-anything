import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  advanceDefect,
  captureDefect,
  loadDefectRegistry,
  saveDefectRegistry,
} from "../src/core/defects.js";
import { distillWorkspace } from "../src/core/distill.js";
import { runDoctor } from "../src/core/doctor.js";
import { checkPrompt, compileGuardrails } from "../src/core/guard.js";
import { submitReview } from "../src/core/review.js";
import { runIteration } from "../src/core/runner.js";
import {
  computeSourceFingerprint,
  deepMerge,
  getWorkspacePaths,
} from "../src/core/storage.js";
import { initWorkspace } from "../src/core/templates.js";

describe("End-to-end RSI loop (init -> defect -> guard -> run -> review -> distill -> doctor)", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsi-e2e-test-"));
    fs.mkdirSync(path.join(tmpDir, "src"), { recursive: true });
    fs.writeFileSync(path.join(tmpDir, "src", "pipeline.js"), "export const v = 1;\n", "utf8");
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("runs the full closed loop deterministically", () => {
    const init = initWorkspace(tmpDir, {
      template: "evals",
      name: "demo-evals",
      fingerprintPaths: ["src"],
      minImprovementDelta: 0.02,
    });
    expect(init.created).toBe(true);
    const paths = init.paths;

    // 1. Capture and walk a defect through all 5 stages.
    let registry = loadDefectRegistry(paths);
    const captured = captureDefect(registry, {
      title: "Unbounded output hallucination",
      severity: "critical",
      scopes: ["prompt"],
      loopType: "OUTER_LOOP_GENERATION",
      positiveConstraint: "Cite exact source identifiers.",
      negativeConstraint: "Never invent ungrounded facts.",
      forbiddenPatterns: ["make up facts"],
      requiredTokens: ["cite"],
    });
    registry = captured.registry;
    expect(captured.defect.id).toBe("DEF-001");

    // Verify skipping stages is rejected.
    expect(() => advanceDefect(registry, "DEF-001", "guarded")).toThrow(
      /Illegal stage transition/i,
    );

    ({ registry } = advanceDefect(registry, "DEF-001", "swept", {
      sweepScope: "prompts/*",
      note: "Checked all prompt templates",
    }));
    ({ registry } = advanceDefect(registry, "DEF-001", "guarded", {
      note: "Added compiled guardrail",
    }));
    ({ registry } = advanceDefect(registry, "DEF-001", "gated", {
      gateName: "groundedness_gate",
      nonCircular: true,
    }));
    ({ registry } = advanceDefect(registry, "DEF-001", "verified", {
      evidence: "Passed 20/20 grounding checks",
    }));
    saveDefectRegistry(paths, registry);

    // 2. Compile and check guardrails.
    const compiled = compileGuardrails(registry, { scopes: ["prompt"] });
    expect(compiled.defectIds).toEqual(["DEF-001"]);
    const promptOk = checkPrompt(
      registry,
      `Answer the query and cite sources.\n\n${compiled.promptBlock}`,
      { scopes: ["prompt"] },
    );
    expect(promptOk.passed).toBe(true);

    // 3. Run baseline, kept improvement, and guardrail-vetoed revert/escalate.
    const evalScript = path.join(tmpDir, "eval.mjs");
    fs.writeFileSync(
      evalScript,
      `
import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync(process.env.RSI_CANDIDATE_CONFIG, "utf8"));
const temp = cfg.params.temperature ?? 0;
const mode = cfg.params.mode ?? "baseline";
if (mode === "baseline") {
  console.log("warming up...");
  console.log(JSON.stringify({
    compositeScore: 0.70,
    metrics: { passRate: 0.70 },
    guardrails: [{ name: "groundedness_gate", passed: true, nonCircular: true }],
    bottlenecks: []
  }));
} else if (mode === "keep") {
  console.log(JSON.stringify({
    compositeScore: 0.78,
    metrics: { passRate: 0.78, temp },
    guardrails: [{ name: "groundedness_gate", passed: true, nonCircular: true }],
    bottlenecks: []
  }));
} else {
  console.log(JSON.stringify({
    compositeScore: 0.92,
    metrics: { passRate: 0.92 },
    guardrails: [{ name: "groundedness_gate", passed: false, nonCircular: true, detail: "citation missing" }],
    bottlenecks: [{
      id: "DEF-001",
      name: "grounding_gap",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "critical",
      faultUnits: ["case-7"],
      diagnosis: "Prompt lacks grounding constraint.",
      prescription: "Inject citation check before final answer."
    }]
  }));
}
`,
      "utf8",
    );

    const baseline = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      paramPatch: { mode: "baseline", temperature: 0.1 },
      label: "baseline",
    });
    expect(baseline.outcome.decision).toBe("BASELINE");
    expect(baseline.bestConfig?.compositeScore).toBe(0.7);

    const kept = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      paramPatch: { mode: "keep", temperature: 0.0 },
      label: "lower-temp",
    });
    expect(kept.outcome.decision).toBe("KEEP");
    expect(kept.bestConfig?.compositeScore).toBe(0.78);

    const escalated = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      paramPatch: { mode: "veto" },
      label: "vetoed-candidate",
    });
    expect(escalated.outcome.decision).toBe("OUTER_ESCALATE");
    // best_config must remain at the kept iteration (0.78).
    expect(escalated.bestConfig?.compositeScore).toBe(0.78);
    expect(escalated.nextGenPatchesPath).toBeTruthy();
    expect(fs.existsSync(paths.nextGenPatchesPath)).toBe(true);

    // 4. Submit independent review on artifact.
    const artifact = path.join(tmpDir, "src", "pipeline.js");
    submitReview(paths, {
      unit: "pipeline",
      artifactPath: artifact,
      generator: "generator-agent",
      reviewer: "adversarial-reviewer",
      verdict: "PASS",
      notes: "Verified grounding invariants",
    });

    // 5. Distill LESSONS.md and RSI_LOG.md.
    const distilled = distillWorkspace(paths);
    expect(fs.existsSync(distilled.lessonsPath)).toBe(true);
    expect(fs.existsSync(distilled.rsiLogPath)).toBe(true);
    expect(distilled.lessons).toContain("Score Progression");
    expect(distilled.lessons).toContain("lower-temp");
    expect(distilled.lessons).toContain("grounding_gap");
    expect(distilled.rsiLog).toContain("DEF-001");
    expect(distilled.rsiLog).toContain("verified");

    // 6. Doctor passes cleanly.
    const cleanDoctor = runDoctor(paths);
    expect(cleanDoctor.ok).toBe(true);
    expect(cleanDoctor.errors).toBe(0);

    // Mutating the reviewed source file must trigger stale review and stale fingerprint findings.
    fs.writeFileSync(artifact, "export const v = 2;\n", "utf8");
    const staleDoctor = runDoctor(getWorkspacePaths(tmpDir));
    expect(staleDoctor.ok).toBe(false);
    expect(staleDoctor.findings.some((f) => f.code === "STALE_REVIEW_SHA")).toBe(true);
    expect(staleDoctor.findings.some((f) => f.code === "STALE_LEDGER_FINGERPRINT")).toBe(true);
  });

  it("does not lock a failing baseline as best_config and promotes the first passing candidate", () => {
    const { paths } = initWorkspace(tmpDir, {
      template: "sprites",
      name: "failing-baseline-test",
      fingerprintPaths: ["src"],
      minImprovementDelta: 0.01,
    });

    const evalScript = path.join(tmpDir, "eval-baseline.mjs");
    fs.writeFileSync(
      evalScript,
      `
import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync(process.env.RSI_CANDIDATE_CONFIG, "utf8"));
if (!cfg.params.fixed) {
  console.log(JSON.stringify({
    compositeScore: 40,
    axes: { edge_crispness: 40 },
    guardrails: [{ name: "halo_ok", passed: false, measured: 0.05 }],
    bottlenecks: [{
      metric: "structural_silhouette",
      loopType: "OUTER_LOOP_GENERATION",
      headroom: 12,
      faultUnits: ["sheet_02:TR"],
      diagnosis: "Broken starting frame.",
      prescription: "Splice sheet_02:TR."
    }],
    graderVersion: "1.0.0"
  }));
} else {
  console.log(JSON.stringify({
    compositeScore: 85,
    axes: { edge_crispness: 85 },
    guardrails: [{ name: "halo_ok", passed: true, measured: 0.01 }],
    bottlenecks: [],
    graderVersion: "1.0.0"
  }));
}
`,
      "utf8",
    );

    const baseline = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      isBaseline: true,
      label: "broken-start",
    });
    expect(baseline.outcome.decision).toBe("BASELINE");
    expect(baseline.outcome.failedGuardrails.map((g) => g.name)).toEqual(["halo_ok"]);
    expect(baseline.bestConfig).toBeNull();
    expect(fs.existsSync(paths.bestConfigPath)).toBe(false);
    expect(fs.existsSync(paths.nextGenPatchesPath)).toBe(true);

    const promoted = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      paramPatch: { fixed: true },
      label: "first-passing",
    });
    expect(promoted.outcome.decision).toBe("BASELINE");
    expect(promoted.bestConfig?.compositeScore).toBe(85);
    expect(fs.existsSync(paths.bestConfigPath)).toBe(true);
  });

  it("rejects --baseline when best_config.json already exists unless force is true", () => {
    const { paths } = initWorkspace(tmpDir, {
      template: "evals",
      name: "baseline-overwrite-guard",
      fingerprintPaths: ["src"],
    });

    const evalScript = path.join(tmpDir, "eval-force.mjs");
    fs.writeFileSync(
      evalScript,
      `
import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync(process.env.RSI_CANDIDATE_CONFIG, "utf8"));
const score = cfg.params.score ?? 80;
console.log(JSON.stringify({
  compositeScore: score,
  metrics: { score },
  guardrails: [{ name: "ok", passed: true }],
  bottlenecks: []
}));
`,
      "utf8",
    );

    const first = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      isBaseline: true,
      paramPatch: { score: 80 },
    });
    expect(first.bestConfig?.compositeScore).toBe(80);
    expect(fs.existsSync(paths.bestConfigPath)).toBe(true);

    expect(() =>
      runIteration({
        dir: tmpDir,
        exec: `node "${evalScript}"`,
        isBaseline: true,
        paramPatch: { score: 50 },
      }),
    ).toThrow(/Baseline already exists \(best score 80\).*--force/i);

    const overwritten = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      isBaseline: true,
      force: true,
      paramPatch: { score: 50 },
    });
    expect(overwritten.outcome.decision).toBe("BASELINE");
    expect(overwritten.bestConfig?.compositeScore).toBe(50);
  });

  it("times out slow evaluator commands with a clear error", () => {
    initWorkspace(tmpDir, {
      template: "evals",
      name: "timeout-test",
      fingerprintPaths: ["src"],
    });

    const slowScript = path.join(tmpDir, "eval-slow.mjs");
    fs.writeFileSync(slowScript, "setTimeout(() => {}, 5000);\n", "utf8");

    expect(() =>
      runIteration({
        dir: tmpDir,
        exec: `node "${slowScript}"`,
        timeoutMs: 100,
      }),
    ).toThrow(/timed out after 100ms/i);
  });

  it("deepMerge skips prototype-polluting keys and computeSourceFingerprint ignores dangling symlinks", () => {
    const parsedPatch = JSON.parse(
      '{"__proto__":{"polluted":true},"constructor":{"bad":1},"prototype":{"bad":2},"safe":42}',
    ) as Record<string, unknown>;
    const merged = deepMerge({ existing: 1 }, parsedPatch);
    expect(Object.prototype.hasOwnProperty.call(merged, "__proto__")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(merged, "constructor")).toBe(false);
    expect(Object.prototype.hasOwnProperty.call(merged, "prototype")).toBe(false);
    expect(merged.safe).toBe(42);
    expect(merged.existing).toBe(1);
    expect(({} as { polluted?: boolean }).polluted).toBeUndefined();

    const danglingInside = path.join(tmpDir, "src", "dangling-link");
    const recursiveDirLink = path.join(tmpDir, "src", "self-loop");
    fs.symlinkSync(path.join(tmpDir, "does-not-exist"), danglingInside);
    fs.symlinkSync(path.join(tmpDir, "src"), recursiveDirLink);
    const danglingTop = path.join(tmpDir, "top-dangling");
    fs.symlinkSync(path.join(tmpDir, "missing-top"), danglingTop);

    const fp = computeSourceFingerprint(tmpDir, ["src", "top-dangling"]);
    expect(fp).toMatch(/^[a-f0-9]{64}$/);
  });
});
