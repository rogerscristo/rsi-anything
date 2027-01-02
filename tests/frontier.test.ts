import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { computeFrontier } from "../src/core/frontier.js";
import { runIteration } from "../src/core/runner.js";
import {
  atomicWriteJson,
  getWorkspacePaths,
  readJson,
} from "../src/core/storage.js";
import { initWorkspace } from "../src/core/templates.js";
import type { BestConfigFile, ExperimentEntry } from "../src/types.js";

const CLI_PATH = path.resolve(process.cwd(), "dist", "cli.js");

function runCli(args: string[]) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    encoding: "utf8",
  });
}

function makeEntry(overrides: Partial<ExperimentEntry> & { iteration: number }): ExperimentEntry {
  return {
    timestamp: "2027-01-01T00:00:00.000Z",
    decision: "KEEP",
    reason: "test",
    compositeScore: 0.8,
    bestScoreBefore: null,
    bestScoreAfter: 0.8,
    scoreDelta: null,
    paramPatch: {},
    paramsSnapshot: {},
    metrics: {},
    guardrails: [{ name: "valid", passed: true }],
    failedGuardrails: [],
    outerLoopPatches: [],
    sourceFingerprint: "abc",
    ...overrides,
  };
}

describe("Frontier and archive", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsi-frontier-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("computes Pareto front, filters invalid entries, and sorts topCandidates", () => {
    const entries: ExperimentEntry[] = [
      makeEntry({
        iteration: 1,
        decision: "BASELINE",
        compositeScore: 0.8,
        metrics: { runtime_ms: 100 },
      }),
      makeEntry({
        iteration: 2,
        decision: "KEEP",
        compositeScore: 0.9,
        metrics: { runtime_ms: 150 },
      }),
      makeEntry({
        iteration: 3,
        decision: "REVERT",
        compositeScore: 0.85,
        metrics: { runtime_ms: 180 }, // dominated by iter 2
      }),
      makeEntry({
        iteration: 4,
        decision: "REVERT",
        compositeScore: 0.78,
        metrics: { runtime_ms: 60 }, // Pareto-optimal (faster)
      }),
      makeEntry({
        iteration: 5,
        decision: "REVERT",
        compositeScore: 0.99,
        metrics: { runtime_ms: 40 },
        guardrails: [{ name: "valid", passed: false }],
        failedGuardrails: ["valid"], // invalid, excluded by default
      }),
      makeEntry({
        iteration: 6,
        decision: "REVERT",
        compositeScore: 0.92,
        metrics: {}, // missing runtime_ms: excluded from Pareto, kept in topCandidates
      }),
    ];

    const validOnly = computeFrontier(entries, { topK: 4 });
    expect(validOnly.totalEntries).toBe(6);
    expect(validOnly.eligibleEntries).toBe(5);
    expect(validOnly.paretoFront.map((e) => e.iteration)).toEqual([2, 1, 4]);
    expect(validOnly.topCandidates.map((e) => e.iteration)).toEqual([6, 2, 3, 1]);

    const withInvalid = computeFrontier(entries, { includeInvalid: true, topK: 3 });
    expect(withInvalid.eligibleEntries).toBe(6);
    expect(withInvalid.paretoFront.map((e) => e.iteration)).toEqual([5]);
    expect(withInvalid.topCandidates.map((e) => e.iteration)).toEqual([5, 6, 2]);
  });

  it("supports legacy best_config.json fallback metrics for tie-break and persists parent lineage", () => {
    initWorkspace(tmpDir, {
      template: "general",
      tieBreakMetric: "runtime_ms",
      tieBreakDirection: "min",
      tieBreakMinDelta: 5,
    });

    const evalScript = path.join(tmpDir, "eval.mjs");
    fs.writeFileSync(
      evalScript,
      `import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync(process.env.RSI_CANDIDATE_CONFIG, "utf8"));
const p = cfg.params;
const score = p.score ?? 0.8;
const runtime_ms = p.runtime_ms ?? 100;
console.log(JSON.stringify({
  compositeScore: score,
  metrics: { runtime_ms, baseA: p.a ?? 0 },
  guardrails: [{ name: "valid", passed: true }],
  bottlenecks: []
}));`,
      "utf8",
    );

    const base = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      paramPatch: { a: 1, score: 0.8, runtime_ms: 100 },
      isBaseline: true,
    });
    expect(base.outcome.decision).toBe("BASELINE");
    expect(base.bestConfig?.metrics).toEqual({ runtime_ms: 100, baseA: 1 });

    // Simulate legacy best_config.json without metrics field.
    const paths = getWorkspacePaths(tmpDir);
    const best = readJson<BestConfigFile>(paths.bestConfigPath);
    delete best.metrics;
    atomicWriteJson(paths.bestConfigPath, best);

    // Should look up iter 1 metrics from ledger and promote via tie-break.
    const tied = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      paramPatch: { a: 2, score: 0.8, runtime_ms: 90 },
      parentIteration: 1,
    });
    expect(tied.outcome.decision).toBe("KEEP");
    expect(tied.entry.parentIteration).toBe(1);
    expect(tied.bestConfig?.metrics).toEqual({ runtime_ms: 90, baseA: 2 });

    // Reject missing parentIteration.
    expect(() =>
      runIteration({
        dir: tmpDir,
        exec: `node "${evalScript}"`,
        parentIteration: 99,
      }),
    ).toThrow(/Parent iteration 99 not found/);
  });

  it("supports CLI init/run tie-break, --min-delta, --parent, and frontier/archive commands", () => {
    const conflict = runCli([
      "init",
      "--dir",
      tmpDir,
      "--tie-break-min",
      "runtime_ms",
      "--tie-break-max",
      "throughput",
    ]);
    expect(conflict.status).toBe(2);
    expect(conflict.stderr).toMatch(/Cannot specify both/);

    const init = runCli([
      "init",
      "--dir",
      tmpDir,
      "--min-delta",
      "0.05",
      "--tie-break-min",
      "runtime_ms",
      "--tie-break-delta",
      "5",
      "--json",
    ]);
    expect(init.status).toBe(0);
    const initData = JSON.parse(init.stdout);
    expect(initData.config.tieBreakMetric).toBe("runtime_ms");
    expect(initData.config.tieBreakDirection).toBe("min");
    expect(initData.config.tieBreakMinDelta).toBe(5);

    const evalScript = path.join(tmpDir, "eval.mjs");
    fs.writeFileSync(
      evalScript,
      `import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync(process.env.RSI_CANDIDATE_CONFIG, "utf8"));
const p = cfg.params;
console.log(JSON.stringify({
  compositeScore: p.score ?? 0.8,
  metrics: { runtime_ms: p.runtime_ms ?? 100, tag: p.tag ?? 0 },
  guardrails: [{ name: "ok", passed: p.ok ?? true }],
  bottlenecks: []
}));`,
      "utf8",
    );

    const r1 = runCli([
      "run",
      "--dir",
      tmpDir,
      "--baseline",
      "--label",
      "base",
      "--patch",
      '{"score":0.8,"runtime_ms":100,"tag":7}',
      "--exec",
      `node "${evalScript}"`,
      "--json",
    ]);
    expect(r1.status).toBe(0);

    // Override --tie-break-min and --min-delta on run, branch from --parent 1.
    const r2 = runCli([
      "run",
      "--dir",
      tmpDir,
      "--parent",
      "1",
      "--label",
      "faster-tie",
      "--tie-break-min",
      "runtime_ms",
      "--tie-break-delta",
      "10",
      "--patch",
      '{"score":0.8,"runtime_ms":85}',
      "--exec",
      `node "${evalScript}"`,
      "--json",
    ]);
    expect(r2.status).toBe(0);
    const r2Data = JSON.parse(r2.stdout);
    expect(r2Data.outcome.decision).toBe("KEEP");
    expect(r2Data.entry.parentIteration).toBe(1);
    expect(r2Data.entry.paramsSnapshot.tag).toBe(7);

    // Override --min-delta to allow smaller primary gain.
    const r3 = runCli([
      "run",
      "--dir",
      tmpDir,
      "--min-delta",
      "0.01",
      "--label",
      "small-gain",
      "--patch",
      '{"score":0.82,"runtime_ms":120}',
      "--exec",
      `node "${evalScript}"`,
      "--json",
    ]);
    expect(r3.status).toBe(0);
    expect(JSON.parse(r3.stdout).outcome.decision).toBe("KEEP");

    // Invalid candidate (guardrail fail) should be filtered from default frontier.
    const r4 = runCli([
      "run",
      "--dir",
      tmpDir,
      "--label",
      "broken-fast",
      "--patch",
      '{"score":0.99,"runtime_ms":10,"ok":false}',
      "--exec",
      `node "${evalScript}"`,
      "--json",
    ]);
    expect(r4.status).toBe(1);

    const frontierJson = runCli(["frontier", "--dir", tmpDir, "--json"]);
    expect(frontierJson.status).toBe(0);
    const frontierData = JSON.parse(frontierJson.stdout);
    expect(frontierData.totalEntries).toBe(4);
    expect(frontierData.eligibleEntries).toBe(3);
    expect(frontierData.paretoFront.map((e: { iteration: number }) => e.iteration)).toEqual([
      3,
      2,
    ]);

    const archiveText = runCli(["archive", "--dir", tmpDir, "--top", "2"]);
    expect(archiveText.status).toBe(0);
    expect(archiveText.stdout).toContain("Frontier: compositeScore (max) vs runtime_ms (min)");
    expect(archiveText.stdout).toContain("Pareto Front (2):");
    expect(archiveText.stdout).toContain("Top Candidates (2):");
    expect(archiveText.stdout).toContain("parent");
    expect(archiveText.stdout).toContain("faster-tie");

    const withInvalidJson = runCli([
      "archive",
      "--dir",
      tmpDir,
      "--include-invalid",
      "--json",
    ]);
    expect(withInvalidJson.status).toBe(0);
    expect(
      JSON.parse(withInvalidJson.stdout).paretoFront.map(
        (e: { iteration: number }) => e.iteration,
      ),
    ).toEqual([4]);
  });
});
