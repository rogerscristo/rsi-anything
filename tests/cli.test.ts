import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { getConnectSnippet } from "../src/core/connect.js";

const CLI_PATH = path.resolve(process.cwd(), "dist", "cli.js");

function runCli(args: string[]) {
  return spawnSync(process.execPath, [CLI_PATH, ...args], {
    encoding: "utf8",
  });
}

describe("CLI flag aliases and workflows", () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "rsi-cli-test-"));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it("supports CSV/semicolon defect flags, guard --scopes/--file, run --patch/metadata, and review SUPERSEDED", () => {
    const init = runCli(["init", "--dir", tmpDir, "--template", "sprites", "--json"]);
    expect(init.status).toBe(0);

    const add = runCli([
      "defect",
      "add",
      "--dir",
      tmpDir,
      "--title",
      "Missing strap contour",
      "--category",
      "silhouette",
      "--root-cause",
      "Dropped contour ink",
      "--scopes",
      "sprites,pixel",
      "--units",
      "sheet_02:TR,sheet_02:BL",
      "--positive",
      "locked head X center;continuous dark ink contour",
      "--negative",
      "no white halo;no detached islands",
      "--require",
      "strap contour,locked head",
      "--forbid",
      "airbrush halo;pixel dust",
      "--triggers",
      "sprite,sheet",
      "--gate",
      "halo_ok",
      "--json",
    ]);
    expect(add.status).toBe(0);
    const defect = JSON.parse(add.stdout);
    expect(defect.description).toBe("[silhouette] Dropped contour ink");
    expect(defect.scopes).toEqual(["sprites", "pixel"]);
    expect(defect.faultUnits).toEqual(["sheet_02:TR", "sheet_02:BL"]);
    expect(defect.requiredTokens).toEqual(["strap contour", "locked head"]);
    expect(defect.forbiddenPatterns).toEqual(["airbrush halo", "pixel dust"]);
    expect(defect.contextTriggers).toEqual(["sprite", "sheet"]);
    expect(defect.gateName).toBe("halo_ok");

    const adv = runCli([
      "defect",
      "advance",
      defect.id,
      "--dir",
      tmpDir,
      "--stage",
      "swept",
      "--units",
      "sheet_02:TR",
      "--gate",
      "halo_gate_v2",
      "--reviewer",
      "qa-bot",
      "--json",
    ]);
    expect(adv.status).toBe(0);
    const advanced = JSON.parse(adv.stdout);
    expect(advanced.stage).toBe("swept");
    expect(advanced.sweepScope).toBe("sheet_02:TR");
    expect(advanced.gateName).toBe("halo_gate_v2");
    expect(advanced.verificationEvidence).toBe("qa-bot");

    const compiledRes = runCli(["guard", "compile", "--dir", tmpDir, "--scopes", "sprites", "--json"]);
    expect(compiledRes.status).toBe(0);
    const compiled = JSON.parse(compiledRes.stdout);
    expect(compiled.positiveConstraints).toEqual([
      "locked head X center",
      "continuous dark ink contour",
    ]);
    expect(compiled.negativeConstraints).toEqual(["no white halo", "no detached islands"]);

    const promptPath = path.join(tmpDir, "prompt.txt");
    fs.writeFileSync(promptPath, "sprite with strap contour and locked head\n", "utf8");
    const checkOk = runCli([
      "guard",
      "check",
      "--dir",
      tmpDir,
      "--scopes",
      "sprites",
      "--file",
      promptPath,
      "--json",
    ]);
    expect(checkOk.status).toBe(0);

    const evalScript = path.join(tmpDir, "eval.mjs");
    fs.writeFileSync(
      evalScript,
      `import fs from "node:fs";
const cfg = JSON.parse(fs.readFileSync(process.env.RSI_CANDIDATE_CONFIG, "utf8"));
const score = cfg.params.boost ? 90 : 50;
console.log(JSON.stringify({ compositeScore: score, axes: { crispness: score }, guardrails: [{ name: "halo_ok", passed: true, measured: 0.01 }], bottlenecks: [] }));`,
      "utf8",
    );
    const runRes = runCli([
      "run",
      "--dir",
      tmpDir,
      "--hypothesis",
      "H001",
      "--title",
      "Boost crispness",
      "--rationale",
      "Verify --patch alias",
      "--target-metric",
      "crispness",
      "--cost-usd",
      "0.01",
      "--patch",
      '{"boost": true}',
      "--exec",
      `node "${evalScript}"`,
      "--json",
    ]);
    expect(runRes.status).toBe(0);
    const runData = JSON.parse(runRes.stdout);
    expect(runData.entry.compositeScore).toBe(90);
    expect(runData.entry.label).toContain("[H001]");
    expect(runData.entry.label).toContain("Boost crispness");
    expect(runData.entry.label).toContain("crispness");
    expect(runData.entry.label).toContain("$0.01");

    const superseded = runCli([
      "review",
      "submit",
      "--dir",
      tmpDir,
      "--unit",
      "sheet_02:TR",
      "--artifact",
      "prompt.txt",
      "--generator",
      "gen-a",
      "--reviewer",
      "rev-b",
      "--verdict",
      "SUPERSEDED",
      "--gap",
      "Replaced by v2",
      "--blind-winner",
      "B",
      "--evidence",
      "prompt.txt",
      "--json",
    ]);
    expect(superseded.status).toBe(0);
    const reviewData = JSON.parse(superseded.stdout);
    expect(reviewData.review.verdict).toBe("SUPERSEDED");
    expect(reviewData.review.notes).toContain("Replaced by v2");
    expect(reviewData.review.notes).toContain("blind winner: B");
    expect(reviewData.review.notes).toContain("evidence: prompt.txt");

    // Baseline overwrite protection via CLI (--baseline rejected without --force, allowed with --force).
    const blockedBaseline = runCli([
      "run",
      "--dir",
      tmpDir,
      "--baseline",
      "--exec",
      `node "${evalScript}"`,
      "--json",
    ]);
    expect(blockedBaseline.status).toBe(2);
    expect(blockedBaseline.stderr).toMatch(/Baseline already exists/i);

    const forcedBaseline = runCli([
      "run",
      "--dir",
      tmpDir,
      "--baseline",
      "--force",
      "--patch",
      '{"boost": false}',
      "--exec",
      `node "${evalScript}"`,
      "--json",
    ]);
    expect(forcedBaseline.status).toBe(0);
    expect(JSON.parse(forcedBaseline.stdout).bestConfig.compositeScore).toBe(50);
  });

  it("defaults connect snippet to npx and supports --global for local rsi binary", () => {
    const defaultSnippet = getConnectSnippet("claude-code");
    expect(JSON.parse(defaultSnippet.snippet).mcpServers["rsi-anything"]).toEqual({
      command: "npx",
      args: ["-y", "rsi-anything", "mcp"],
    });
    expect(defaultSnippet.configPathHint).toContain("npx -y rsi-anything mcp");

    const globalSnippet = getConnectSnippet("claude-code", { useNpx: false });
    expect(JSON.parse(globalSnippet.snippet).mcpServers["rsi-anything"]).toEqual({
      command: "rsi",
      args: ["mcp"],
    });
    expect(globalSnippet.configPathHint).toContain("rsi mcp");

    const cliDefault = runCli(["connect", "claude-code", "--json"]);
    expect(cliDefault.status).toBe(0);
    expect(JSON.parse(JSON.parse(cliDefault.stdout).snippet).mcpServers["rsi-anything"].command).toBe("npx");

    const cliNpxAlias = runCli(["connect", "claude-code", "--npx", "--json"]);
    expect(cliNpxAlias.status).toBe(0);
    expect(JSON.parse(JSON.parse(cliNpxAlias.stdout).snippet).mcpServers["rsi-anything"].command).toBe("npx");

    const cliGlobal = runCli(["connect", "claude-code", "--global", "--json"]);
    expect(cliGlobal.status).toBe(0);
    expect(JSON.parse(JSON.parse(cliGlobal.stdout).snippet).mcpServers["rsi-anything"].command).toBe("rsi");
  });

  it("supports defect verify (with bare --non-circular), checkout, and compact rsi run State line", () => {
    const policyPath = path.join(tmpDir, "policy.mjs");
    fs.writeFileSync(policyPath, "export const v = 'init';\n", "utf8");

    const init = runCli([
      "init",
      "--dir",
      tmpDir,
      "--template",
      "evals",
      "--track",
      "policy.mjs",
      "--json",
    ]);
    expect(init.status).toBe(0);

    const add = runCli([
      "defect",
      "add",
      "--dir",
      tmpDir,
      "--title",
      "CLI verify test",
      "--json",
    ]);
    expect(add.status).toBe(0);
    const added = JSON.parse(add.stdout);

    const verify = runCli([
      "defect",
      "verify",
      added.id,
      "--dir",
      tmpDir,
      "--gate",
      "gate_x",
      "--sweep-scope",
      "policy.mjs",
      "--non-circular",
      "--positive",
      "use deterministic seed",
      "--negative",
      "avoid random fallback",
      "--forbid",
      "Math\\.random;Date\\.now",
      "--require",
      "seed,deterministic",
      "--trigger",
      "policy",
      "--fault-unit",
      "policy.mjs",
      "--evidence",
      "all green",
      "--note",
      "verified in cli test",
      "--json",
    ]);
    expect(verify.status).toBe(0);
    const verified = JSON.parse(verify.stdout);
    expect(verified.stage).toBe("verified");
    expect(verified.alreadyVerified).toBe(false);
    expect(verified.gateName).toBe("gate_x");
    expect(verified.sweepScope).toBe("policy.mjs");
    expect(verified.nonCircular).toBe(true);
    expect(verified.positiveConstraint).toBe("use deterministic seed");
    expect(verified.negativeConstraint).toBe("avoid random fallback");
    expect(verified.forbiddenPatterns).toEqual(["Math\\.random", "Date\\.now"]);
    expect(verified.requiredTokens).toEqual(["seed", "deterministic"]);
    expect(verified.contextTriggers).toEqual(["policy"]);
    expect(verified.faultUnits).toEqual(["policy.mjs"]);
    expect(verified.verificationEvidence).toBe("all green");
    expect(verified.history.map((h: { stage: string }) => h.stage)).toEqual([
      "open",
      "swept",
      "guarded",
      "gated",
      "verified",
    ]);

    const verifyAgain = runCli(["defect", "verify", added.id, "--dir", tmpDir, "--json"]);
    expect(verifyAgain.status).toBe(0);
    expect(JSON.parse(verifyAgain.stdout).alreadyVerified).toBe(true);

    const evalScript = path.join(tmpDir, "eval.mjs");
    fs.writeFileSync(
      evalScript,
      `import fs from "node:fs";
const src = fs.readFileSync("policy.mjs", "utf8");
if (src.includes("init")) {
  console.log(JSON.stringify({ compositeScore: 10, metrics: { runtime_ms: 100 }, guardrails: [{ name: "g1", passed: false }], bottlenecks: [] }));
} else if (src.includes("good")) {
  console.log(JSON.stringify({ compositeScore: 25, metrics: { runtime_ms: 80 }, guardrails: [{ name: "g1", passed: true }], bottlenecks: [] }));
} else {
  console.log(JSON.stringify({ compositeScore: 15, metrics: { runtime_ms: 90 }, guardrails: [{ name: "g1", passed: true }], bottlenecks: [] }));
}`,
      "utf8",
    );

    const r1 = runCli(["run", "--dir", tmpDir, "--baseline", "--exec", `node "${evalScript}"`]);
    expect(r1.status).toBe(0);
    expect(r1.stdout).toMatch(/State: best=none\(repair:1_failed\) \| open_defects=0 \| pareto_front=0/);

    const statusRepair = runCli(["status", "--dir", tmpDir]);
    expect(statusRepair.status).toBe(0);
    expect(statusRepair.stdout).toContain("repair: 1 failed guardrail(s)");

    fs.writeFileSync(policyPath, "export const v = 'mutated';\n", "utf8");
    const checkoutRepair = runCli(["checkout", "repair", "--dir", tmpDir, "--json"]);
    expect(checkoutRepair.status).toBe(0);
    expect(JSON.parse(checkoutRepair.stdout).source).toBe(".rsi/snapshots/repair");
    expect(fs.readFileSync(policyPath, "utf8")).toBe("export const v = 'init';\n");

    const ver = runCli(["--version", "--json"]);
    expect(ver.status).toBe(0);
    expect(JSON.parse(ver.stdout).version).toBe("0.3.0");

    fs.writeFileSync(policyPath, "export const v = 'good';\n", "utf8");
    const r2 = runCli(["run", "--dir", tmpDir, "--exec", `node "${evalScript}"`]);
    expect(r2.status).toBe(0);
    expect(r2.stdout).toMatch(/State: best=25\.0000 \| open_defects=0 \| pareto_front=1/);

    const checkout1 = runCli(["checkout", "1", "--dir", tmpDir, "--json"]);
    expect(checkout1.status).toBe(0);
    expect(JSON.parse(checkout1.stdout).restoredFiles).toEqual(["policy.mjs"]);
    expect(fs.readFileSync(policyPath, "utf8")).toBe("export const v = 'init';\n");

    const checkoutBest = runCli(["checkout", "best", "--dir", tmpDir, "--json"]);
    expect(checkoutBest.status).toBe(0);
    expect(fs.readFileSync(policyPath, "utf8")).toBe("export const v = 'good';\n");
  });

  it("supports guard check --advisory exit semantics on ambiguous vs clear violations", () => {
    const init = runCli(["init", "--dir", tmpDir, "--json"]);
    expect(init.status).toBe(0);
    const add = runCli([
      "defect",
      "add",
      "--dir",
      tmpDir,
      "--title",
      "Drop shadow ban",
      "--forbid",
      "drop\\s+shadow",
      "--json",
    ]);
    expect(add.status).toBe(0);

    const ambigStrict = runCli([
      "guard",
      "check",
      "--dir",
      tmpDir,
      "--prompt",
      'Example bad output: "drop shadow".',
    ]);
    expect(ambigStrict.status).toBe(1);
    expect(ambigStrict.stdout).toContain("NEEDS_SEMANTIC_REVIEW");

    const ambigAdv = runCli([
      "guard",
      "check",
      "--dir",
      tmpDir,
      "--prompt",
      'Example bad output: "drop shadow".',
      "--advisory",
    ]);
    expect(ambigAdv.status).toBe(0);
    expect(ambigAdv.stdout).toContain("NEEDS_SEMANTIC_REVIEW (advisory pass)");

    const blockAdv = runCli([
      "guard",
      "check",
      "--dir",
      tmpDir,
      "--prompt",
      "Apply drop shadow to card.",
      "--advisory",
    ]);
    expect(blockAdv.status).toBe(1);
    expect(blockAdv.stdout).toContain("BLOCK");
  });
});
