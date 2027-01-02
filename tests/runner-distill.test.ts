import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  advanceDefect,
  captureDefect,
  loadDefectRegistry,
  saveDefectRegistry,
  verifyDefect,
} from "../src/core/defects.js";
import { distillWorkspace } from "../src/core/distill.js";
import { runDoctor } from "../src/core/doctor.js";
import { checkPrompt, compileGuardrails } from "../src/core/guard.js";
import { submitReview } from "../src/core/review.js";
import { checkoutIteration, runIteration } from "../src/core/runner.js";
import { getWorkspaceStatus } from "../src/core/status.js";
import {
  atomicWriteJson,
  computeSourceFingerprint,
  deepMerge,
  getSnapshotPath,
  getWorkspacePaths,
  normalizeTrackedFiles,
  readJson,
} from "../src/core/storage.js";
import type { BestRepairFile } from "../src/types.js";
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

  it("snapshots tracked files on BASELINE/KEEP, auto-reverts on REVERT/OUTER_ESCALATE, honors noAutoRevert, and records candidate fingerprint before revert", () => {
    const policyPath = path.join(tmpDir, "policy.mjs");
    fs.writeFileSync(policyPath, "export const v = 'baseline';\n", "utf8");

    const { paths, config } = initWorkspace(tmpDir, {
      template: "evals",
      name: "auto-snapshot-test",
      fingerprintPaths: ["policy.mjs"],
      minImprovementDelta: 0.01,
    });
    config.trackedFiles = ["policy.mjs"];
    atomicWriteJson(paths.configPath, config);

    const evalScript = path.join(tmpDir, "eval-track.mjs");
    fs.writeFileSync(
      evalScript,
      `
import fs from "node:fs";
const content = fs.readFileSync("policy.mjs", "utf8");
if (content.includes("'baseline'")) {
  console.log(JSON.stringify({ compositeScore: 10, metrics: { s: 10 }, guardrails: [{ name: "safe", passed: true }], bottlenecks: [] }));
} else if (content.includes("'good'")) {
  console.log(JSON.stringify({ compositeScore: 20, metrics: { s: 20 }, guardrails: [{ name: "safe", passed: true }], bottlenecks: [] }));
} else if (content.includes("'worse'")) {
  console.log(JSON.stringify({ compositeScore: 15, metrics: { s: 15 }, guardrails: [{ name: "safe", passed: true }], bottlenecks: [] }));
} else {
  console.log(JSON.stringify({
    compositeScore: 99,
    metrics: { s: 99 },
    guardrails: [{ name: "safe", passed: false, detail: "illegal move" }],
    bottlenecks: [{
      name: "safe",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "high",
      faultUnits: ["policy.mjs"],
      diagnosis: "Illegal move returned.",
      prescription: "Return only legal moves."
    }]
  }));
}
`,
      "utf8",
    );

    const base = runIteration({ dir: tmpDir, exec: `node "${evalScript}"`, isBaseline: true });
    expect(base.outcome.decision).toBe("BASELINE");
    expect(base.snapshotSaved).toBe(true);
    expect(fs.readFileSync(getSnapshotPath(paths, "best", "policy.mjs"), "utf8")).toBe(
      "export const v = 'baseline';\n",
    );
    expect(fs.readFileSync(getSnapshotPath(paths, "iter_1", "policy.mjs"), "utf8")).toBe(
      "export const v = 'baseline';\n",
    );

    fs.writeFileSync(policyPath, "export const v = 'good';\n", "utf8");
    const keep = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(keep.outcome.decision).toBe("KEEP");
    expect(keep.snapshotSaved).toBe(true);
    expect(fs.readFileSync(getSnapshotPath(paths, "best", "policy.mjs"), "utf8")).toBe(
      "export const v = 'good';\n",
    );
    expect(fs.readFileSync(getSnapshotPath(paths, "iter_2", "policy.mjs"), "utf8")).toBe(
      "export const v = 'good';\n",
    );

    // REVERT must record candidate fingerprint before restoring best snapshot.
    fs.writeFileSync(policyPath, "export const v = 'worse';\n", "utf8");
    const worseFp = computeSourceFingerprint(tmpDir, ["policy.mjs"]);
    const reverted = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(reverted.outcome.decision).toBe("REVERT");
    expect(reverted.snapshotSaved).toBe(false);
    expect(reverted.revertedFiles).toEqual(["policy.mjs"]);
    expect(reverted.entry.sourceFingerprint).toBe(worseFp);
    expect(fs.readFileSync(policyPath, "utf8")).toBe("export const v = 'good';\n");

    // OUTER_ESCALATE auto-reverts by default.
    fs.writeFileSync(policyPath, "export const v = 'veto';\n", "utf8");
    const vetoFp = computeSourceFingerprint(tmpDir, ["policy.mjs"]);
    const escalated = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(escalated.outcome.decision).toBe("OUTER_ESCALATE");
    expect(escalated.revertedFiles).toEqual(["policy.mjs"]);
    expect(escalated.entry.sourceFingerprint).toBe(vetoFp);
    expect(fs.readFileSync(policyPath, "utf8")).toBe("export const v = 'good';\n");

    // noAutoRevert leaves the candidate file intact.
    fs.writeFileSync(policyPath, "export const v = 'worse';\n", "utf8");
    const noRevert = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      noAutoRevert: true,
    });
    expect(noRevert.outcome.decision).toBe("REVERT");
    expect(noRevert.revertedFiles).toEqual([]);
    expect(fs.readFileSync(policyPath, "utf8")).toBe("export const v = 'worse';\n");

    // Prior winning iteration snapshot remains intact for branching/inspection.
    expect(fs.readFileSync(getSnapshotPath(paths, "iter_1", "policy.mjs"), "utf8")).toBe(
      "export const v = 'baseline';\n",
    );
  });

  it("rejects tracked file paths that traverse outside workspace root or escape via symlink", () => {
    const outsideFile = path.join(path.dirname(tmpDir), `outside-${path.basename(tmpDir)}.mjs`);
    fs.writeFileSync(outsideFile, "export const secret = 1;\n", "utf8");
    try {
      expect(() => normalizeTrackedFiles(tmpDir, ["../escape.mjs"])).toThrow(
        /escapes workspace root/i,
      );
      expect(() => normalizeTrackedFiles(tmpDir, [outsideFile])).toThrow(
        /must be relative/i,
      );
      expect(() => normalizeTrackedFiles(tmpDir, ["."])).toThrow(
        /escapes workspace root/i,
      );

      const linkPath = path.join(tmpDir, "escape-link.mjs");
      fs.symlinkSync(outsideFile, linkPath);
      expect(() => normalizeTrackedFiles(tmpDir, ["escape-link.mjs"])).toThrow(
        /symlink/i,
      );

      initWorkspace(tmpDir, {
        template: "evals",
        name: "traversal-runner-test",
        fingerprintPaths: ["src"],
      });
      const evalScript = path.join(tmpDir, "eval-noop.mjs");
      fs.writeFileSync(
        evalScript,
        'console.log(JSON.stringify({ compositeScore: 1, metrics: {}, guardrails: [], bottlenecks: [] }));\n',
        "utf8",
      );
      expect(() =>
        runIteration({
          dir: tmpDir,
          exec: `node "${evalScript}"`,
          trackedFiles: ["src/../../escape.mjs"],
        }),
      ).toThrow(/escapes workspace root/i);
    } finally {
      fs.rmSync(outsideFile, { force: true });
    }
  });

  it("auto-captures guardrail vetoes into defects.json idempotently when autoDefect is enabled", () => {
    const { paths, config } = initWorkspace(tmpDir, {
      template: "evals",
      name: "auto-defect-test",
      fingerprintPaths: ["src"],
      minImprovementDelta: 0.01,
    });
    config.autoCaptureDefects = true;
    atomicWriteJson(paths.configPath, config);

    const evalScript = path.join(tmpDir, "eval-veto.mjs");
    fs.writeFileSync(
      evalScript,
      `
import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync(process.env.RSI_CANDIDATE_CONFIG, "utf8"));
if (cfg.params.mode === "fail_base") {
  console.log(JSON.stringify({
    compositeScore: 10,
    metrics: {},
    guardrails: [
      { name: "runtime_under_5s", passed: false, threshold: "<= 5000", detail: "took 6200ms" }
    ],
    bottlenecks: []
  }));
} else {
  console.log(JSON.stringify({
    compositeScore: 99,
    metrics: {},
    guardrails: [
      { name: "RUNTIME_UNDER_5S", passed: false, threshold: "<= 5000" },
      { name: "zero_illegal_moves", passed: false, threshold: "== 0", detail: "returned null" }
    ],
    bottlenecks: [{
      name: "zero_illegal_moves",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "critical",
      faultUnits: ["policy.mjs"],
      diagnosis: "Returned null.",
      prescription: "Always return a legal move."
    }]
  }));
}
`,
      "utf8",
    );

    const base = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      isBaseline: true,
      paramPatch: { mode: "fail_base" },
    });
    expect(base.autoCapturedDefects).toEqual(["DEF-001"]);
    let registry = loadDefectRegistry(paths);
    expect(registry.defects).toHaveLength(1);
    expect(registry.defects[0]).toMatchObject({
      id: "DEF-001",
      title: "Guardrail veto: runtime_under_5s",
      description: "took 6200ms",
      severity: "high",
      gateName: "runtime_under_5s",
    });

    // Repeat veto with different casing must not duplicate DEF-001; new guardrail captures DEF-002.
    const second = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      paramPatch: { mode: "veto" },
    });
    expect(second.autoCapturedDefects).toEqual(["DEF-002"]);
    registry = loadDefectRegistry(paths);
    expect(registry.defects).toHaveLength(2);
    expect(registry.defects[1]).toMatchObject({
      id: "DEF-002",
      title: "Guardrail veto: zero_illegal_moves",
      description: "returned null",
      severity: "high",
      gateName: "zero_illegal_moves",
      loopType: "OUTER_LOOP_GENERATION",
    });

    // Running again captures zero new defects.
    const third = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      paramPatch: { mode: "veto" },
    });
    expect(third.autoCapturedDefects).toEqual([]);
    expect(third.reopenedDefects).toEqual([]);
    expect(loadDefectRegistry(paths).defects).toHaveLength(2);

    // Auto-captured defects must have non-empty guardrails so compileGuardrails & checkPrompt are active.
    const compiled = compileGuardrails(loadDefectRegistry(paths));
    expect(compiled.defectIds).toEqual(["DEF-001", "DEF-002"]);
    expect(compiled.negativeConstraints.length).toBeGreaterThanOrEqual(2);
    expect(compiled.positiveConstraints).toContain("Always return a legal move.");
    expect(checkPrompt(loadDefectRegistry(paths), "hello").checkedDefects).toBe(2);

    // Verifying DEF-002 then having its gate regress reopens DEF-002 with recurrenceCount: 1.
    const verified = verifyDefect(loadDefectRegistry(paths), "DEF-002", {
      evidence: "fixed temporarily",
    });
    saveDefectRegistry(paths, verified.registry);
    expect(loadDefectRegistry(paths).defects[1]?.stage).toBe("verified");

    const regressed = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      paramPatch: { mode: "veto" },
    });
    expect(regressed.reopenedDefects).toEqual(["DEF-002"]);
    expect(regressed.autoCapturedDefects).toEqual([]);
    const afterRegress = loadDefectRegistry(paths).defects.find((d) => d.id === "DEF-002");
    expect(afterRegress?.stage).toBe("open");
    expect(afterRegress?.recurrenceCount).toBe(1);
    expect(afterRegress?.history[afterRegress.history.length - 1]?.note).toMatch(/Reopened on iter 4/i);
  });

  it("resets stale best_config and best snapshot when --baseline --force fails guardrails across sprints", () => {
    const extractorPath = path.join(tmpDir, "extractor.mjs");
    fs.writeFileSync(extractorPath, "export const sprint = 's1_perfect';\n", "utf8");

    const { paths, config } = initWorkspace(tmpDir, {
      template: "evals",
      name: "forced-baseline-reset",
      fingerprintPaths: ["extractor.mjs"],
      minImprovementDelta: 0.1,
    });
    config.trackedFiles = ["extractor.mjs"];
    atomicWriteJson(paths.configPath, config);

    const evalScript = path.join(tmpDir, "eval-sprint.mjs");
    fs.writeFileSync(
      evalScript,
      `
import fs from "node:fs";
const content = fs.readFileSync("extractor.mjs", "utf8");
if (content.includes("s1_perfect")) {
  console.log(JSON.stringify({ compositeScore: 100, metrics: { s: 100 }, guardrails: [{ name: "arith", passed: true }], bottlenecks: [] }));
} else if (content.includes("s2_broken")) {
  console.log(JSON.stringify({
    compositeScore: 78.25,
    metrics: { s: 78.25 },
    guardrails: [{ name: "arith", passed: false, detail: "75% < 85%" }],
    bottlenecks: [{ name: "tax", loopType: "OUTER_LOOP_GENERATION", severity: "high", faultUnits: ["tax"], diagnosis: "tax miss", prescription: "fix tax" }]
  }));
} else {
  console.log(JSON.stringify({ compositeScore: 100, metrics: { s: 100 }, guardrails: [{ name: "arith", passed: true }], bottlenecks: [] }));
}
`,
      "utf8",
    );

    const s1 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"`, isBaseline: true });
    expect(s1.outcome.decision).toBe("BASELINE");
    expect(s1.bestConfig?.compositeScore).toBe(100);

    // Sprint 2 arrives: forced baseline fails guardrails -> must record BASELINE, clear stale best_config, and NOT auto-revert.
    fs.writeFileSync(extractorPath, "export const sprint = 's2_broken';\n", "utf8");
    const s2Base = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      isBaseline: true,
      force: true,
    });
    expect(s2Base.outcome.decision).toBe("BASELINE");
    expect(s2Base.bestConfig).toBeNull();
    expect(s2Base.revertedFiles).toEqual([]);
    expect(fs.existsSync(paths.bestConfigPath)).toBe(false);
    expect(fs.existsSync(getSnapshotPath(paths, "best", "extractor.mjs"))).toBe(false);
    expect(fs.readFileSync(extractorPath, "utf8")).toContain("s2_broken");

    // Next iteration fixes Sprint 2 and scores 100 -> must promote cleanly instead of reverting against stale Sprint 1 best.
    fs.writeFileSync(extractorPath, "export const sprint = 's2_fixed';\n", "utf8");
    const s2Fix = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(s2Fix.outcome.decision).toBe("BASELINE");
    expect(s2Fix.bestConfig?.compositeScore).toBe(100);
    expect(s2Fix.revertedFiles).toEqual([]);
    expect(s2Fix.snapshotSaved).toBe(true);
    expect(fs.readFileSync(extractorPath, "utf8")).toContain("s2_fixed");
  });

  it("tracks Phase-I best_repair progress until all guardrails pass, then promotes best_config and enforces strict vetoes", () => {
    const policyPath = path.join(tmpDir, "policy.mjs");
    fs.writeFileSync(policyPath, "export const v = 'iter1_two_failed';\n", "utf8");

    const { paths, config } = initWorkspace(tmpDir, {
      template: "evals",
      name: "phase-i-repair-test",
      fingerprintPaths: ["policy.mjs"],
      minImprovementDelta: 1,
    });
    config.trackedFiles = ["policy.mjs"];
    atomicWriteJson(paths.configPath, config);

    const evalScript = path.join(tmpDir, "eval-phase-i.mjs");
    fs.writeFileSync(
      evalScript,
      `
import fs from "node:fs";
const src = fs.readFileSync("policy.mjs", "utf8");
if (src.includes("iter1_two_failed")) {
  console.log(JSON.stringify({
    compositeScore: 10,
    metrics: { s: 10 },
    guardrails: [
      { name: "g1", passed: false },
      { name: "g2", passed: false }
    ],
    bottlenecks: []
  }));
} else if (src.includes("iter2_one_failed_low")) {
  console.log(JSON.stringify({
    compositeScore: 8,
    metrics: { s: 8 },
    guardrails: [
      { name: "g1", passed: true },
      { name: "g2", passed: false }
    ],
    bottlenecks: []
  }));
} else if (src.includes("iter3_one_failed_no_delta")) {
  console.log(JSON.stringify({
    compositeScore: 8.5,
    metrics: { s: 8.5 },
    guardrails: [
      { name: "g1", passed: true },
      { name: "g2", passed: false }
    ],
    bottlenecks: []
  }));
} else if (src.includes("iter4_one_failed_better_score")) {
  console.log(JSON.stringify({
    compositeScore: 12,
    metrics: { s: 12 },
    guardrails: [
      { name: "g1", passed: true },
      { name: "g2", passed: false }
    ],
    bottlenecks: []
  }));
} else if (src.includes("iter5_two_failed_regress")) {
  console.log(JSON.stringify({
    compositeScore: 50,
    metrics: { s: 50 },
    guardrails: [
      { name: "g1", passed: false },
      { name: "g2", passed: false }
    ],
    bottlenecks: []
  }));
} else if (src.includes("iter6_all_pass")) {
  console.log(JSON.stringify({
    compositeScore: 20,
    metrics: { s: 20 },
    guardrails: [
      { name: "g1", passed: true },
      { name: "g2", passed: true }
    ],
    bottlenecks: []
  }));
} else {
  console.log(JSON.stringify({
    compositeScore: 99,
    metrics: { s: 99 },
    guardrails: [
      { name: "g1", passed: false },
      { name: "g2", passed: true }
    ],
    bottlenecks: []
  }));
}
`,
      "utf8",
    );

    // Iter 1: 2 failed guardrails -> initializes best_repair.json, never writes best_config.json.
    const r1 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"`, isBaseline: true });
    expect(r1.bestConfig).toBeNull();
    expect(r1.repairProgress).toBe(true);
    expect(r1.snapshotSaved).toBe(true);
    expect(r1.revertedFiles).toEqual([]);
    expect(fs.existsSync(paths.bestConfigPath)).toBe(false);
    expect(fs.existsSync(paths.bestRepairPath)).toBe(true);
    expect(readJson<BestRepairFile>(paths.bestRepairPath).failedGuardrailCount).toBe(2);
    expect(fs.readFileSync(getSnapshotPath(paths, "repair", "policy.mjs"), "utf8")).toContain(
      "iter1_two_failed",
    );

    // Iter 2: 2 failed -> 1 failed promotes repair snapshot even with lower compositeScore.
    fs.writeFileSync(policyPath, "export const v = 'iter2_one_failed_low';\n", "utf8");
    const r2 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(r2.bestConfig).toBeNull();
    expect(r2.repairProgress).toBe(true);
    expect(r2.revertedFiles).toEqual([]);
    expect(readJson<BestRepairFile>(paths.bestRepairPath)).toMatchObject({
      iteration: 2,
      failedGuardrailCount: 1,
      failedGuardrails: ["g2"],
      compositeScore: 8,
    });
    expect(fs.readFileSync(policyPath, "utf8")).toContain("iter2_one_failed_low");
    expect(fs.readFileSync(getSnapshotPath(paths, "repair", "policy.mjs"), "utf8")).toContain(
      "iter2_one_failed_low",
    );

    // Iter 3: same failed count (1) without > minImprovementDelta reverts to repair snapshot.
    fs.writeFileSync(policyPath, "export const v = 'iter3_one_failed_no_delta';\n", "utf8");
    const r3 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(r3.repairProgress).toBe(false);
    expect(r3.revertedFiles).toEqual(["policy.mjs"]);
    expect(r3.entry.bestScoreAfter).toBe(8);
    expect(fs.readFileSync(policyPath, "utf8")).toContain("iter2_one_failed_low");

    // Status and doctor recognize Phase-I best_repair state.
    const statusPhaseI = getWorkspaceStatus(tmpDir);
    expect(statusPhaseI.bestConfig).toBeNull();
    expect(statusPhaseI.bestRepair?.iteration).toBe(2);
    expect(statusPhaseI.bestRepair?.compositeScore).toBe(8);
    const doctorPhaseI = runDoctor(paths);
    expect(doctorPhaseI.ok).toBe(true);
    expect(doctorPhaseI.findings.some((f) => f.code === "PHASE_I_REPAIR")).toBe(true);
    expect(doctorPhaseI.findings.some((f) => f.code === "NO_BASELINE")).toBe(false);

    // checkoutIteration supports "repair".
    fs.writeFileSync(policyPath, "export const v = 'temp_edit';\n", "utf8");
    const cRepair = checkoutIteration({ dir: tmpDir, iteration: "repair" });
    expect(cRepair.source).toBe(".rsi/snapshots/repair");
    expect(fs.readFileSync(policyPath, "utf8")).toContain("iter2_one_failed_low");

    // Invalid best_repair.json schema is caught by doctor.
    const savedRepairRaw = fs.readFileSync(paths.bestRepairPath, "utf8");
    fs.writeFileSync(paths.bestRepairPath, '{"version": 99}', "utf8");
    const badDoctor = runDoctor(paths);
    expect(badDoctor.ok).toBe(false);
    expect(badDoctor.findings.some((f) => f.code === "INVALID_SCHEMA" && f.ref === paths.bestRepairPath)).toBe(true);
    fs.writeFileSync(paths.bestRepairPath, savedRepairRaw, "utf8");

    // Iter 4: same failed count (1) with score improvement > minImprovementDelta promotes repair.
    fs.writeFileSync(policyPath, "export const v = 'iter4_one_failed_better_score';\n", "utf8");
    const r4 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(r4.repairProgress).toBe(true);
    expect(r4.bestRepair?.iteration).toBe(4);
    expect(r4.bestRepair?.compositeScore).toBe(12);

    // Iter 5: 1 failed -> 2 failed reverts to iter 4 repair snapshot.
    fs.writeFileSync(policyPath, "export const v = 'iter5_two_failed_regress';\n", "utf8");
    const r5 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(r5.repairProgress).toBe(false);
    expect(r5.revertedFiles).toEqual(["policy.mjs"]);
    expect(r5.entry.bestScoreAfter).toBe(12);
    expect(fs.readFileSync(policyPath, "utf8")).toContain("iter4_one_failed_better_score");
    expect(fs.existsSync(paths.bestConfigPath)).toBe(false);

    // Iter 6: 0 failed promotes best_config.json and deletes best_repair.json + repair snapshot dir.
    fs.writeFileSync(policyPath, "export const v = 'iter6_all_pass';\n", "utf8");
    const r6 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(r6.outcome.decision).toBe("BASELINE");
    expect(r6.bestConfig?.compositeScore).toBe(20);
    expect(r6.bestRepair).toBeNull();
    expect(r6.repairProgress).toBe(false);
    expect(fs.existsSync(paths.bestConfigPath)).toBe(true);
    expect(fs.existsSync(paths.bestRepairPath)).toBe(false);
    expect(fs.existsSync(path.join(paths.rsiDir, "snapshots", "repair"))).toBe(false);

    // Iter 7: once feasible, strict hard vetoes revert to best snapshot and never recreate best_repair.
    fs.writeFileSync(policyPath, "export const v = 'iter7_veto';\n", "utf8");
    const r7 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(r7.outcome.decision).toBe("REVERT");
    expect(r7.repairProgress).toBe(false);
    expect(r7.revertedFiles).toEqual(["policy.mjs"]);
    expect(fs.readFileSync(policyPath, "utf8")).toContain("iter6_all_pass");
    expect(fs.existsSync(paths.bestRepairPath)).toBe(false);
  });

  it("checkoutIteration restores iter_N and best snapshots and rejects missing snapshots", () => {
    const policyPath = path.join(tmpDir, "policy.mjs");
    fs.writeFileSync(policyPath, "export const v = 'v1';\n", "utf8");

    const { paths, config } = initWorkspace(tmpDir, {
      template: "evals",
      name: "checkout-test",
      fingerprintPaths: ["policy.mjs"],
      minImprovementDelta: 1,
    });
    config.trackedFiles = ["policy.mjs"];
    atomicWriteJson(paths.configPath, config);

    const evalScript = path.join(tmpDir, "eval-checkout.mjs");
    fs.writeFileSync(
      evalScript,
      `
import fs from "node:fs";
const score = fs.readFileSync("policy.mjs", "utf8").includes("v2") ? 20 : 10;
console.log(JSON.stringify({ compositeScore: score, metrics: {}, guardrails: [], bottlenecks: [] }));
`,
      "utf8",
    );

    runIteration({ dir: tmpDir, exec: `node "${evalScript}"`, isBaseline: true });
    fs.writeFileSync(policyPath, "export const v = 'v2';\n", "utf8");
    runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });

    const c1 = checkoutIteration({ dir: tmpDir, iteration: 1 });
    expect(c1.restoredFiles).toEqual(["policy.mjs"]);
    expect(c1.source).toBe(".rsi/snapshots/iter_1");
    expect(fs.readFileSync(policyPath, "utf8")).toBe("export const v = 'v1';\n");

    const cBest = checkoutIteration({ dir: tmpDir, iteration: "best" });
    expect(cBest.restoredFiles).toEqual(["policy.mjs"]);
    expect(cBest.source).toBe(".rsi/snapshots/best");
    expect(fs.readFileSync(policyPath, "utf8")).toBe("export const v = 'v2';\n");

    expect(() => checkoutIteration({ dir: tmpDir, iteration: 99 })).toThrow(/not found/i);
  });

  it("verifyDefect atomically advances through every remaining stage with full monotonic history and is idempotent", () => {
    let registry = loadDefectRegistry(getWorkspacePaths(tmpDir));
    const captured = captureDefect(registry, {
      title: "Intermittent flake",
      severity: "high",
      loopType: "OUTER_LOOP_GENERATION",
    });
    registry = captured.registry;

    const first = verifyDefect(registry, "DEF-001", {
      sweepScope: "src/*",
      gateName: "flake_gate",
      nonCircular: true,
      evidence: "Passed 50/50 deterministic runs",
      note: "Closed after root cause fix",
      forbiddenPatterns: ["flaky_mode"],
      requiredTokens: ["deterministic"],
    });
    expect(first.alreadyVerified).toBe(false);
    expect(first.defect.stage).toBe("verified");
    expect(first.defect.history.map((h) => h.stage)).toEqual([
      "open",
      "swept",
      "guarded",
      "gated",
      "verified",
    ]);
    expect(first.defect.sweepScope).toBe("src/*");
    expect(first.defect.gateName).toBe("flake_gate");
    expect(first.defect.nonCircular).toBe(true);
    expect(first.defect.verificationEvidence).toBe("Passed 50/50 deterministic runs");
    expect(first.defect.forbiddenPatterns).toEqual(["flaky_mode"]);
    expect(first.defect.requiredTokens).toEqual(["deterministic"]);
    expect(first.defect.history[4]?.note).toBe("Closed after root cause fix");
    expect(first.defect.history[4]?.evidence).toBe("Passed 50/50 deterministic runs");

    // Idempotent on already-verified defects.
    const second = verifyDefect(first.registry, "DEF-001", { note: "ignored" });
    expect(second.alreadyVerified).toBe(true);
    expect(second.defect.history).toHaveLength(5);

    // Partial advance followed by verifyDefect only appends missing stages.
    const secondCap = captureDefect(first.registry, { title: "Mid-stage defect" });
    const swept = advanceDefect(secondCap.registry, "DEF-002", "swept");
    const verifiedMid = verifyDefect(swept.registry, "DEF-002", { evidence: "ok" });
    expect(verifiedMid.defect.history.map((h) => h.stage)).toEqual([
      "open",
      "swept",
      "guarded",
      "gated",
      "verified",
    ]);

    expect(() => verifyDefect(verifiedMid.registry, "DEF-404")).toThrow(/not found/i);
  });

  it("uses continuous violationMagnitude in Phase-I repair and emits REPAIR_KEEP on strict margin cuts", () => {
    const policyPath = path.join(tmpDir, "policy.mjs");
    fs.writeFileSync(policyPath, "export const leaks = 14;\n", "utf8");

    const { paths, config } = initWorkspace(tmpDir, {
      template: "evals",
      name: "phase-i-magnitude-test",
      fingerprintPaths: ["policy.mjs"],
      minImprovementDelta: 1,
    });
    config.trackedFiles = ["policy.mjs"];
    atomicWriteJson(paths.configPath, config);

    const evalScript = path.join(tmpDir, "eval-mag.mjs");
    fs.writeFileSync(
      evalScript,
      `import fs from "node:fs";
const src = fs.readFileSync("policy.mjs", "utf8");
const m = /leaks = (\\d+)/.exec(src);
const leaks = Number(m ? m[1] : 14);
const score = leaks === 20 ? 99 : 50 - leaks;
console.log(JSON.stringify({
  compositeScore: score,
  metrics: { leaks },
  guardrails: [{ name: "zero_leaks", passed: leaks === 0, value: leaks, threshold: 0 }],
  bottlenecks: [{
    name: "zero_leaks",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    faultUnits: ["policy.mjs"],
    diagnosis: "Destructive leak count above zero.",
    prescription: "Eliminate leaks."
  }]
}));`,
      "utf8",
    );

    // Iter 1: baseline 14 leaks -> best_repair initialized with violationMagnitude=14.
    const r1 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"`, isBaseline: true, autoDefect: true });
    expect(r1.outcome.decision).toBe("BASELINE");
    expect(r1.repairProgress).toBe(true);
    expect(r1.bestRepair?.violationMagnitude).toBe(14);
    // Infeasible baseline with OUTER_LOOP_GENERATION bottleneck must tag defect OUTER_LOOP_GENERATION.
    expect(loadDefectRegistry(paths).defects[0]?.loopType).toBe("OUTER_LOOP_GENERATION");

    // Iter 2: 5 leaks (still 1 failed guardrail) -> emits REPAIR_KEEP and updates repair snapshot.
    fs.writeFileSync(policyPath, "export const leaks = 5;\n", "utf8");
    const r2 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(r2.outcome.decision).toBe("REPAIR_KEEP");
    expect(r2.repairProgress).toBe(true);
    expect(r2.bestRepair?.violationMagnitude).toBe(5);
    expect(fs.readFileSync(getSnapshotPath(paths, "repair", "policy.mjs"), "utf8")).toContain("leaks = 5");

    // Iter 3: 20 leaks with higher score (99) -> rejected and reverted to 5 leaks!
    fs.writeFileSync(policyPath, "export const leaks = 20;\n", "utf8");
    const r3 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(r3.repairProgress).toBe(false);
    expect(r3.revertedFiles).toEqual(["policy.mjs"]);
    expect(fs.readFileSync(policyPath, "utf8")).toContain("leaks = 5");

    // Iter 4: 1 leak -> emits REPAIR_KEEP.
    fs.writeFileSync(policyPath, "export const leaks = 1;\n", "utf8");
    const r4 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(r4.outcome.decision).toBe("REPAIR_KEEP");
    expect(r4.repairProgress).toBe(true);
    expect(r4.bestRepair?.violationMagnitude).toBe(1);

    // Iter 5: 0 leaks -> promotes best_config and clears best_repair.
    fs.writeFileSync(policyPath, "export const leaks = 0;\n", "utf8");
    const r5 = runIteration({ dir: tmpDir, exec: `node "${evalScript}"` });
    expect(r5.outcome.decision).toBe("BASELINE");
    expect(r5.bestConfig?.compositeScore).toBe(50);
    expect(r5.bestRepair).toBeNull();
  });

  it("tags unmatched auto-captured baseline defects as OUTER_LOOP_GENERATION when an outer-loop bottleneck exists", () => {
    const { paths } = initWorkspace(tmpDir, {
      template: "evals",
      name: "baseline-loop-type-test",
      fingerprintPaths: ["src"],
    });

    const evalScript = path.join(tmpDir, "eval-loop-type.mjs");
    fs.writeFileSync(
      evalScript,
      `console.log(JSON.stringify({
        compositeScore: 10,
        metrics: {},
        guardrails: [{ name: "safety_gate", passed: false, detail: "unsafe" }],
        bottlenecks: [{
          name: "structural_flaw",
          loopType: "OUTER_LOOP_GENERATION",
          severity: "critical",
          faultUnits: ["u1"],
          diagnosis: "Broken architecture.",
          prescription: "Redesign unit."
        }]
      }));`,
      "utf8",
    );

    const base = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      isBaseline: true,
      autoDefect: true,
    });
    expect(base.outcome.decision).toBe("BASELINE");
    expect(base.autoCapturedDefects).toEqual(["DEF-001"]);
    expect(loadDefectRegistry(paths).defects[0]?.loopType).toBe("OUTER_LOOP_GENERATION");
  });
});
