import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  checkoutIsland,
  evolveStatus,
  initIslands,
  initWorkspace,
  runIteration,
  selectCrossoverParents,
} from "../src/index.js";

const CLI_PATH = path.resolve(process.cwd(), "dist", "cli.js");

function writePolicy(dir: string, content: string): string {
  const filePath = path.join(dir, "policy.mjs");
  fs.writeFileSync(filePath, content, "utf8");
  return filePath;
}

describe("Multi-island quality-diversity evolution engine (evolve.ts)", () => {
  let tmpDir: string;
  let evalScript: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsi-evolve-test-"));
    initWorkspace(tmpDir, {
      template: "evals",
      name: "evolve-test",
      minImprovementDelta: 0.1,
    });
    const configPath = path.join(tmpDir, ".rsi", "config.json");
    const cfg = JSON.parse(fs.readFileSync(configPath, "utf8"));
    cfg.trackedFiles = ["policy.mjs"];
    fs.writeFileSync(configPath, `${JSON.stringify(cfg, null, 2)}\n`, "utf8");

    writePolicy(tmpDir, "export const cfg = { score: 50, rt: 100, ok: true };\n");

    evalScript = path.join(tmpDir, "eval.mjs");
    fs.writeFileSync(
      evalScript,
      `import fs from "node:fs";
const src = fs.readFileSync("policy.mjs", "utf8");
const m = /export const cfg = (\\{[^\\n]+\\});/.exec(src);
const fn = new Function("return " + m[1]);
const c = fn();
const guardrails = [{
  name: "budget",
  passed: Boolean(c.ok),
  violationMagnitude: c.mag ?? (c.ok ? 0 : 1),
}];
console.log(JSON.stringify({
  compositeScore: c.score,
  metrics: { runtime_ms: c.rt },
  guardrails,
  bottlenecks: [],
}));`,
      "utf8",
    );
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("initializes islands with snapshots and blocks duplicate init without force", () => {
    const state = initIslands(tmpDir, {
      count: 3,
      labels: ["Algo", "Speed", "Compact"],
      strategies: ["branching algo", "cut latency", "shrink code"],
    });
    expect(state.islands).toHaveLength(3);
    expect(state.islands.map((i) => i.id)).toEqual([
      "island-1",
      "island-2",
      "island-3",
    ]);
    expect(state.islands[0]?.label).toBe("Algo");
    expect(state.islands[1]?.strategyHint).toBe("cut latency");
    for (const isl of state.islands) {
      expect(fs.existsSync(path.join(tmpDir, isl.snapshotDir, "policy.mjs"))).toBe(true);
    }

    expect(() => initIslands(tmpDir, { count: 2 })).toThrow(/already initialized/i);
    const reinit = initIslands(tmpDir, { count: 2, force: true });
    expect(reinit.islands).toHaveLength(2);
  });

  it("isolates island-best snapshots so Island 1 improvements are NOT reverted by Island 2 global best", () => {
    initIslands(tmpDir, { count: 2, strategies: ["high-score", "fast-latency"] });

    // Island 2 establishes a strong global best (score=90, rt=20).
    writePolicy(tmpDir, "export const cfg = { score: 90, rt: 20, ok: true };\n");
    const r2 = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      island: "island-2",
      label: "i2-best",
    });
    expect(r2.bestConfig?.compositeScore).toBe(90);
    expect(r2.island?.improved).toBe(true);
    expect(r2.island?.island.bestScore).toBe(90);

    // Island 1 explores a distinct slower approach (score=70, rt=80) -> loses globally (REVERT),
    // but IS Island 1's first eval so Island 1 keeps it!
    const i1v1 = "export const cfg = { score: 70, rt: 80, ok: true }; // algo v1\n";
    writePolicy(tmpDir, i1v1);
    const r1a = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      island: "island-1",
      label: "i1-v1",
    });
    expect(r1a.outcome.decision).toBe("REVERT");
    expect(r1a.island?.improved).toBe(true);
    expect(r1a.island?.island.bestScore).toBe(70);
    expect(fs.readFileSync(path.join(tmpDir, "policy.mjs"), "utf8")).toBe(i1v1);

    // Island 1 improves 70 -> 82 (still below global best 90) -> must stay on disk!
    const i1v2 = "export const cfg = { score: 82, rt: 60, ok: true }; // algo v2 with extra notes\n";
    writePolicy(tmpDir, i1v2);
    const r1b = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      island: "island-1",
      label: "i1-v2",
    });
    expect(r1b.outcome.decision).toBe("REVERT");
    expect(r1b.bestConfig?.compositeScore).toBe(90);
    expect(r1b.island?.improved).toBe(true);
    expect(r1b.island?.island.bestScore).toBe(82);
    expect(fs.readFileSync(path.join(tmpDir, "policy.mjs"), "utf8")).toBe(i1v2);

    // Island 1 regresses 82 -> 60 -> reverts to Island 1's 82 snapshot (NOT Island 2's 90!).
    writePolicy(tmpDir, "export const cfg = { score: 60, rt: 90, ok: true };\n");
    const r1c = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      island: "island-1",
      label: "i1-bad",
    });
    expect(r1c.island?.improved).toBe(false);
    expect(fs.readFileSync(path.join(tmpDir, "policy.mjs"), "utf8")).toBe(i1v2);
    expect(r1c.revertedFiles).toEqual(["policy.mjs"]);
  });

  it("tracks continuous Phase-I repair progress inside an island before any valid solution exists", () => {
    initIslands(tmpDir, { count: 2 });

    writePolicy(tmpDir, "export const cfg = { score: 50, rt: 50, ok: false, mag: 0.8 };\n");
    const a = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      island: "island-1",
    });
    expect(a.island?.improved).toBe(true);
    expect(a.island?.island.bestValid).toBe(false);
    expect(a.island?.island.bestViolationMagnitude).toBeCloseTo(0.8);

    // Smaller violation magnitude wins inside island even with lower raw score.
    writePolicy(tmpDir, "export const cfg = { score: 45, rt: 50, ok: false, mag: 0.25 };\n");
    const b = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      island: "island-1",
    });
    expect(b.island?.improved).toBe(true);
    expect(b.island?.island.bestViolationMagnitude).toBeCloseTo(0.25);

    // Valid solution strictly beats invalid solution even with lower score.
    writePolicy(tmpDir, "export const cfg = { score: 30, rt: 50, ok: true };\n");
    const c = runIteration({
      dir: tmpDir,
      exec: `node "${evalScript}"`,
      island: "island-1",
    });
    expect(c.island?.improved).toBe(true);
    expect(c.island?.island.bestValid).toBe(true);
    expect(c.island?.island.bestScore).toBe(30);
  });

  it("selects genuinely diverse crossover parents, checks out snapshots, and computes evolveStatus", () => {
    initIslands(tmpDir, {
      count: 3,
      strategies: ["accuracy", "speed", "accuracy-clone"],
    });

    // Island 1: highest score (95), slower (100ms), larger code.
    const code1 = `export const cfg = { score: 95, rt: 100, ok: true }; // ${"accuracy ".repeat(20)}\n`;
    writePolicy(tmpDir, code1);
    runIteration({ dir: tmpDir, exec: `node "${evalScript}"`, island: "island-1" });

    // Island 3: exact duplicate artifact of Island 1!
    writePolicy(tmpDir, code1);
    runIteration({ dir: tmpDir, exec: `node "${evalScript}"`, island: "island-3" });

    // Island 2: lower score (84), MUCH faster (10ms), compact code, distinct artifact.
    const code2 = "export const cfg = { score: 84, rt: 10, ok: true };\n";
    writePolicy(tmpDir, code2);
    runIteration({ dir: tmpDir, exec: `node "${evalScript}"`, island: "island-2" });

    const sel = selectCrossoverParents(tmpDir, { count: 2 });
    expect(sel.parents).toHaveLength(2);
    expect(sel.parents[0]?.islandId).toBe("island-1");
    // Must prefer genuinely distinct Island 2 over duplicate Island 3!
    expect(sel.parents[1]?.islandId).toBe("island-2");
    expect(sel.distinctArtifacts).toBe(true);
    expect(sel.diversityScore).toBeGreaterThan(0.5);
    expect(sel.parents[0]?.excelsAt.some((s) => s.includes("highest score"))).toBe(true);
    expect(sel.parents[1]?.excelsAt.some((s) => s.includes("fastest runtime"))).toBe(true);
    expect(sel.parents[1]?.excelsAt.some((s) => s.includes("smallest code size"))).toBe(true);
    expect(sel.synthesisBrief).toContain("Crossover Synthesis Brief");
    expect(sel.synthesisBrief).toContain("island-1");
    expect(sel.synthesisBrief).toContain("island-2");

    // Verify checkoutIsland restores island-1 code cleanly.
    const co = checkoutIsland(tmpDir, "island-1");
    expect(co.restoredFiles).toEqual(["policy.mjs"]);
    expect(fs.readFileSync(path.join(tmpDir, "policy.mjs"), "utf8")).toBe(code1);

    // Run extra evals so recommendation becomes crossover_ready.
    writePolicy(tmpDir, code1);
    runIteration({ dir: tmpDir, exec: `node "${evalScript}"`, island: "island-1" });
    writePolicy(tmpDir, code2);
    runIteration({ dir: tmpDir, exec: `node "${evalScript}"`, island: "island-2" });
    writePolicy(tmpDir, code1);
    runIteration({ dir: tmpDir, exec: `node "${evalScript}"`, island: "island-3" });

    const status = evolveStatus(tmpDir);
    expect(status.initialized).toBe(true);
    expect(status.islandCount).toBe(3);
    expect(status.evaluatedIslands).toBe(3);
    expect(status.validIslands).toBe(3);
    expect(status.uniqueArtifacts).toBe(2);
    expect(status.diversitySpread.scoreSpan).toBe(11);
    expect(status.diversitySpread.runtimeSpanMs).toBe(90);
    expect(status.globalBest?.compositeScore).toBe(95);
    expect(status.recommendedNextAction).toBe("crossover_ready");
  });

  it("exposes rsi evolve init/status/select/checkout and rsi run --island over CLI", () => {
    const init = spawnSync(
      process.execPath,
      [CLI_PATH, "evolve", "init", "--dir", tmpDir, "--islands", "2", "--strategies", "s1;s2", "--json"],
      { encoding: "utf8" },
    );
    expect(init.status).toBe(0);
    expect(JSON.parse(init.stdout).islands).toHaveLength(2);

    const codeA = "export const cfg = { score: 88, rt: 50, ok: true }; // A\n";
    writePolicy(tmpDir, codeA);
    const runA = spawnSync(
      process.execPath,
      [CLI_PATH, "run", "--dir", tmpDir, "--island", "island-1", "--exec", `node "${evalScript}"`, "--json"],
      { encoding: "utf8" },
    );
    expect(runA.status).toBe(0);
    expect(JSON.parse(runA.stdout).island.island.id).toBe("island-1");

    const codeB = "export const cfg = { score: 80, rt: 12, ok: true }; // B\n";
    writePolicy(tmpDir, codeB);
    const runB = spawnSync(
      process.execPath,
      [CLI_PATH, "run", "--dir", tmpDir, "--island", "island-2", "--exec", `node "${evalScript}"`],
      { encoding: "utf8" },
    );
    expect(runB.status).toBe(1); // reverted globally, kept on island-2
    expect(runB.stdout).toContain("Island island-2: IMPROVED");

    const statusCli = spawnSync(
      process.execPath,
      [CLI_PATH, "evolve", "status", "--dir", tmpDir, "--json"],
      { encoding: "utf8" },
    );
    expect(statusCli.status).toBe(0);
    expect(JSON.parse(statusCli.stdout).uniqueArtifacts).toBe(2);

    const selectCli = spawnSync(
      process.execPath,
      [CLI_PATH, "evolve", "select", "--dir", tmpDir, "--json"],
      { encoding: "utf8" },
    );
    expect(selectCli.status).toBe(0);
    expect(JSON.parse(selectCli.stdout).distinctArtifacts).toBe(true);

    const coCli = spawnSync(
      process.execPath,
      [CLI_PATH, "evolve", "checkout", "island-1", "--dir", tmpDir, "--json"],
      { encoding: "utf8" },
    );
    expect(coCli.status).toBe(0);
    expect(fs.readFileSync(path.join(tmpDir, "policy.mjs"), "utf8")).toBe(codeA);
  });
});
