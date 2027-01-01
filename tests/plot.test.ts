import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { generateStaircaseSvg, plotWorkspace } from "../src/core/plot.js";
import { appendJsonl, getWorkspacePaths } from "../src/core/storage.js";
import { initWorkspace } from "../src/core/templates.js";
import type { Decision, ExperimentEntry } from "../src/types.js";

const CLI_PATH = path.resolve(process.cwd(), "dist", "cli.js");

function makeEntry(overrides: {
  iteration: number;
  decision: Decision;
  compositeScore: number;
  failedGuardrails?: string[];
  label?: string;
}): ExperimentEntry {
  return {
    iteration: overrides.iteration,
    timestamp: `2026-01-01T00:0${overrides.iteration}:00.000Z`,
    label: overrides.label,
    decision: overrides.decision,
    reason: `iter ${overrides.iteration} ${overrides.decision}`,
    compositeScore: overrides.compositeScore,
    bestScoreBefore: null,
    bestScoreAfter: overrides.compositeScore,
    scoreDelta: null,
    paramPatch: {},
    paramsSnapshot: {},
    metrics: {},
    guardrails: [],
    failedGuardrails: overrides.failedGuardrails ?? [],
    outerLoopPatches: [],
    sourceFingerprint: "abc123",
  };
}

function runCli(args: string[]) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    encoding: "utf8",
  });
}

describe("generateStaircaseSvg", () => {
  it("throws a clear error on an empty ledger", () => {
    expect(() => generateStaircaseSvg([])).toThrow(
      'No iterations in ledger.jsonl yet. Run "rsi run" first.',
    );
  });

  it("renders small-scale Circle Packing progressions (1.9 -> 2.63) deterministically", () => {
    const entries: ExperimentEntry[] = [
      makeEntry({ iteration: 0, decision: "BASELINE", compositeScore: 1.9 }),
      makeEntry({ iteration: 1, decision: "KEEP", compositeScore: 2.185 }),
      makeEntry({ iteration: 2, decision: "REVERT", compositeScore: 2.05 }),
      makeEntry({ iteration: 3, decision: "KEEP", compositeScore: 2.412 }),
      makeEntry({ iteration: 4, decision: "KEEP", compositeScore: 2.63 }),
    ];

    const svg1 = generateStaircaseSvg(entries, {
      title: "Circle Packing — RSI Progression",
      metricLabel: "Sum of radii",
    });
    const svg2 = generateStaircaseSvg(entries, {
      title: "Circle Packing — RSI Progression",
      metricLabel: "Sum of radii",
    });

    // Deterministic output.
    expect(svg1).toBe(svg2);
    expect(svg1).toContain('viewBox="0 0 920 460"');
    expect(svg1).toContain("#0B1020");
    expect(svg1).toContain("#1E293B");
    expect(svg1).toContain("#10B981");
    expect(svg1).toContain("#EF4444");
    expect(svg1).toContain("Best staircase");
    expect(svg1).toContain("Reverted / Vetoed");
    expect(svg1).toContain("Sum of radii");
    expect(svg1).toContain("1.900");
    expect(svg1).toContain("2.412");
    expect(svg1).toContain("2.630");
    expect(svg1).toContain("Baseline 1.900 -&gt; Best 2.630 (+0.730)");
    expect(svg1).toContain("3 kept · 1 reverted/vetoed");
    // Stepped staircase SVG path syntax (H ... V ...).
    expect(svg1).toMatch(/<path d="M [^"]+ H [^"]+ V [^"]+/);
    // Revert marker tag.
    expect(svg1).toContain(">revert</text>");
  });

  it("renders large-scale 2048 progressions (1200 -> 24000) with comma-grouped labels", () => {
    const entries: ExperimentEntry[] = [
      makeEntry({ iteration: 0, decision: "BASELINE", compositeScore: 1200 }),
      makeEntry({ iteration: 1, decision: "KEEP", compositeScore: 6400 }),
      makeEntry({ iteration: 2, decision: "REVERT", compositeScore: 4800 }),
      makeEntry({ iteration: 3, decision: "KEEP", compositeScore: 18420 }),
      makeEntry({ iteration: 4, decision: "KEEP", compositeScore: 24000 }),
    ];

    const svg = generateStaircaseSvg(entries, {
      title: "2048 Agent",
      metricLabel: "Score",
    });

    expect(svg).toContain("1,200");
    expect(svg).toContain("6,400");
    expect(svg).toContain("18,420");
    expect(svg).toContain("24,000");
    expect(svg).toContain("Baseline 1,200 -&gt; Best 24,000 (+22,800)");
    expect(svg).not.toContain("NaN");
    expect(svg).not.toContain("Infinity");
  });

  it("renders failing baseline, vetoed high-score shortcut, and kept improvements", () => {
    const entries: ExperimentEntry[] = [
      makeEntry({
        iteration: 0,
        decision: "BASELINE",
        compositeScore: 42,
        failedGuardrails: ["no_overlap"],
      }),
      makeEntry({
        iteration: 1,
        decision: "OUTER_ESCALATE",
        compositeScore: 99,
        failedGuardrails: ["no_overlap"],
      }),
      makeEntry({
        iteration: 2,
        decision: "KEEP",
        compositeScore: 68.5,
      }),
      makeEntry({
        iteration: 3,
        decision: "REVERT",
        compositeScore: 95,
        failedGuardrails: ["bounds_ok"],
      }),
      makeEntry({
        iteration: 4,
        decision: "KEEP",
        compositeScore: 84,
      }),
    ];

    const svg = generateStaircaseSvg(entries, {
      title: "Guardrail Demo",
    });

    // Amber failing baseline dot labeled "baseline".
    expect(svg).toContain("#F59E0B");
    expect(svg).toContain(">baseline</text>");
    // Red veto tags for both OUTER_ESCALATE and guardrail-failed REVERT.
    const vetoMatches = svg.match(/>veto</g) ?? [];
    expect(vetoMatches.length).toBe(2);
    // Dashed stem connecting high-score veto down to staircase.
    expect(svg).toContain('stroke-dasharray="3 3"');
    // Best score reflects only valid passing runs (84), not vetoed 99.
    expect(svg).toContain("Baseline 42 -&gt; Best 84 (+42)");
    expect(svg).toContain("2 kept · 2 reverted/vetoed");
    expect(svg).toContain("68.5");
    expect(svg).toContain("84");
  });

  it("handles a single failing baseline entry without crashing", () => {
    const svg = generateStaircaseSvg([
      makeEntry({
        iteration: 0,
        decision: "BASELINE",
        compositeScore: 50,
        failedGuardrails: ["gate_a"],
      }),
    ]);

    expect(svg).toContain("#F59E0B");
    expect(svg).toContain(">baseline</text>");
    expect(svg).toContain("no passing run yet");
    expect(svg).not.toContain("NaN");
  });

  it("escapes XML special characters in title, subtitle, and metricLabel", () => {
    const svg = generateStaircaseSvg(
      [makeEntry({ iteration: 0, decision: "BASELINE", compositeScore: 10 })],
      {
        title: `A <B> & "C" 'D'`,
        subtitle: `<sub & "val">`,
        metricLabel: `ratio <x & y>`,
      },
    );

    expect(svg).toContain("A &lt;B&gt; &amp; &quot;C&quot; &apos;D&apos;");
    expect(svg).toContain("&lt;sub &amp; &quot;val&quot;&gt;");
    expect(svg).toContain("ratio &lt;x &amp; y&gt;");
    expect(svg).not.toContain('A <B> & "C"');
  });
});

describe("plotWorkspace and rsi plot CLI", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsi-plot-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("writes default .rsi/progression.svg and throws on empty ledger", () => {
    const init = initWorkspace(tmpDir, { name: "pack-demo", template: "evals" });
    expect(() => plotWorkspace(init.paths)).toThrow(
      'No iterations in ledger.jsonl yet. Run "rsi run" first.',
    );

    appendJsonl(
      init.paths.ledgerPath,
      makeEntry({ iteration: 0, decision: "BASELINE", compositeScore: 1.9 }),
    );
    appendJsonl(
      init.paths.ledgerPath,
      makeEntry({ iteration: 1, decision: "KEEP", compositeScore: 2.35 }),
    );

    const result = plotWorkspace(init.paths);
    expect(result.svgPath).toBe(path.join(init.paths.rsiDir, "progression.svg"));
    expect(result.iterations).toBe(2);
    expect(result.keptCount).toBe(1);
    expect(result.revertedCount).toBe(0);
    expect(result.baselineScore).toBe(1.9);
    expect(result.bestScore).toBe(2.35);
    expect(result.delta).toBeCloseTo(0.45, 6);

    const written = fs.readFileSync(result.svgPath, "utf8");
    expect(written).toContain("pack-demo — RSI Progression");
    expect(written).toContain("<svg");
    expect(written).toContain("</svg>");
  });

  it("runs rsi plot --out ... --json and prints help with plot command", () => {
    const help = runCli(["--help"]);
    expect(help.status).toBe(0);
    expect(help.stdout).toContain("plot [--out <path>] [--title <text>] [--metric-label <text>]");

    const init = runCli([
      "init",
      "--dir",
      tmpDir,
      "--name",
      "cli-plot-demo",
      "--json",
    ]);
    expect(init.status).toBe(0);

    // Empty ledger returns non-zero with clear message.
    const emptyRes = runCli(["plot", "--dir", tmpDir, "--json"]);
    expect(emptyRes.status).toBe(2);
    expect(emptyRes.stderr).toContain("No iterations in ledger.jsonl yet");

    const paths = getWorkspacePaths(tmpDir);
    appendJsonl(
      paths.ledgerPath,
      makeEntry({ iteration: 0, decision: "BASELINE", compositeScore: 50 }),
    );
    appendJsonl(
      paths.ledgerPath,
      makeEntry({
        iteration: 1,
        decision: "REVERT",
        compositeScore: 99,
        failedGuardrails: ["safety"],
      }),
    );
    appendJsonl(
      paths.ledgerPath,
      makeEntry({ iteration: 2, decision: "KEEP", compositeScore: 77.5 }),
    );

    const customOut = path.join(tmpDir, "charts", "staircase.svg");
    const plotRes = runCli([
      "plot",
      "--dir",
      tmpDir,
      "--out",
      customOut,
      "--title",
      `Bench <v1> & "v2"`,
      "--metric-label",
      "Composite",
      "--json",
    ]);
    expect(plotRes.status).toBe(0);
    const payload = JSON.parse(plotRes.stdout);
    expect(payload).toEqual({
      svgPath: customOut,
      iterations: 3,
      keptCount: 1,
      revertedCount: 1,
      baselineScore: 50,
      bestScore: 77.5,
      delta: 27.5,
    });

    const svg = fs.readFileSync(customOut, "utf8");
    expect(svg).toContain("Bench &lt;v1&gt; &amp; &quot;v2&quot;");
    expect(svg).toContain("Composite");
    expect(svg).toContain(">veto</text>");
    expect(svg).toContain("77.5");
  });
});
