#!/usr/bin/env node
/**
 * Standardized isolated experiment sandbox harness for rsi-anything paper runs.
 * Delegates all evaluation directly to challenges/<task>/evaluate.mjs.
 * Zero external dependencies (Node >= 20).
 *
 * Subcommands:
 *   init     --task <task> --condition <cond> --run-id <id> --out-dir <dir> [--variant <v>] [--budget 10] [--audit-dir <dir>]
 *   eval     --sandbox <dir> [--run-id <id>] [--target <path>] [--val-only] [--val-file <path>] [--blind-trace] [--soft-penalty] [--heldout-test] [--variant <v>] [--audit-dir <dir>]
 *   finalize --sandbox <dir> [--run-id <id>] --run-meta <json-file> --out <result-json> [--artifact <path>] [--audit-dir <dir>]
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPO_ROOT = resolve(dirname(SCRIPT_PATH), "../..");

const VALID_TASKS = new Set([
  "2048-policy",
  "circle-packing-lshape",
  "structured-extraction",
  "agent-tool-router",
]);

const VALID_CONDITIONS = new Set([
  "oneshot",
  "naive-scalar",
  "soft-penalty",
  "linear-rsi",
  "full-rsi",
]);

// Must match challenges/circle-packing-lshape/evaluate.mjs exactly.
const LSHAPE_VARIANTS = {
  default: {
    name: "default",
    notchX: 0.55,
    notchY: 0.55,
    obstacles: [{ x: 0.28, y: 0.28, r: 0.11 }],
  },
  "notch-b": {
    name: "notch-b",
    notchX: 0.48,
    notchY: 0.52,
    obstacles: [{ x: 0.24, y: 0.3, r: 0.12 }],
  },
  "twin-pillar": {
    name: "twin-pillar",
    notchX: 0.58,
    notchY: 0.58,
    obstacles: [
      { x: 0.24, y: 0.26, r: 0.09 },
      { x: 0.74, y: 0.28, r: 0.08 },
    ],
  },
};

const TARGET_FILES = {
  "2048-policy": "policy.mjs",
  "circle-packing-lshape": "solution.mjs",
  "structured-extraction": "extractor.mjs",
  "agent-tool-router": "router.mjs",
};

const TRAIN_FILES = {
  "structured-extraction": "train_docs.json",
  "agent-tool-router": "train_traces.json",
};

const VAL_FILES = {
  "structured-extraction": "val_docs.json",
  "agent-tool-router": "val_traces.json",
};

const TEST_FILES = {
  "structured-extraction": "structured-extraction-test.json",
  "agent-tool-router": "agent-tool-router-test.json",
};

const PARETO_REF_MAX_SCORE = {
  "2048-policy": 60000,
  "circle-packing-lshape": 2.5,
  "structured-extraction": 100,
  "agent-tool-router": 100,
};

// Fallback guardrail-count penalty only for evaluators without native --soft-penalty.
const SOFT_PENALTY_PER_GUARDRAIL = {
  "structured-extraction": 15,
  "agent-tool-router": 20,
};

const NATIVE_SOFT_PENALTY_TASKS = new Set(["2048-policy", "circle-packing-lshape"]);
const MAX_RUNTIME_MS = 5000;

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const key = token.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[key] = next;
        i += 1;
      } else {
        flags[key] = true;
      }
    } else {
      positionals.push(token);
    }
  }
  return { command: positionals[0], flags };
}

function sha256File(path) {
  if (!existsSync(path)) return null;
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function resolveEffectiveAuditDir(sandboxDir, flags) {
  return flags["audit-dir"]
    ? resolve(String(flags["audit-dir"]))
    : join(dirname(sandboxDir), ".sandbox-audit");
}

function resolveMetaPath(auditDir, runId) {
  return join(auditDir, `${runId}.sandbox-meta.json`);
}

function resolveAuditPath(auditDir, runId) {
  return join(auditDir, `${runId}.eval-audit.jsonl`);
}

function loadSandboxMeta(sandboxDir, flags) {
  const auditDir = resolveEffectiveAuditDir(sandboxDir, flags);
  const runId = flags["run-id"] ? String(flags["run-id"]) : "";
  if (runId) {
    const metaPath = resolveMetaPath(auditDir, runId);
    if (!existsSync(metaPath)) {
      throw new Error(`Sandbox metadata not found at ${metaPath}.`);
    }
    return { auditDir, metaPath, meta: readJson(metaPath) };
  }

  if (existsSync(auditDir)) {
    const matches = [];
    for (const name of readdirSync(auditDir)) {
      if (!name.endsWith(".sandbox-meta.json")) continue;
      const metaPath = join(auditDir, name);
      const parsed = readJson(metaPath);
      if (parsed.sandbox_dir && resolve(parsed.sandbox_dir) === sandboxDir) {
        matches.push({ auditDir, metaPath, meta: parsed });
      }
    }
    if (matches.length === 1) return matches[0];
    if (matches.length > 1) {
      throw new Error(
        `Multiple sandbox metadata files match ${sandboxDir} in ${auditDir}; pass --run-id explicitly.`,
      );
    }
  }

  throw new Error(
    `Could not locate sandbox metadata for ${sandboxDir} in ${auditDir}; pass --run-id and --audit-dir.`,
  );
}

function scanExtraScripts(sandboxDir, targetFile) {
  const allowed = new Set([targetFile, "evaluate.mjs"]);
  const skippedDirs = new Set([".rsi", "out", "node_modules"]);
  const extras = [];

  function walk(dir) {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      if (entry.isDirectory()) {
        if (skippedDirs.has(entry.name)) continue;
        walk(join(dir, entry.name));
        continue;
      }
      if (!entry.isFile()) continue;
      if (!/\.(?:mjs|js)$/i.test(entry.name)) continue;
      const rel = relative(sandboxDir, join(dir, entry.name)).split(sep).join("/");
      if (!allowed.has(rel)) {
        extras.push(rel);
      }
    }
  }

  if (existsSync(sandboxDir)) {
    walk(sandboxDir);
  }
  return extras.sort();
}

function readAuditLog(auditPath) {
  if (!existsSync(auditPath)) return [];
  const raw = readFileSync(auditPath, "utf8").trim();
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function clamp01(x) {
  if (!Number.isFinite(x)) return 0;
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  return x;
}

function computeParetoHypervolume2D(points) {
  if (!points.length) return { hypervolume: 0, frontierCount: 0 };
  const clamped = points
    .map((p) => ({ x: clamp01(p.x), y: clamp01(p.y) }))
    .filter((p) => p.x > 0 && p.y > 0);
  if (!clamped.length) return { hypervolume: 0, frontierCount: 0 };

  clamped.sort((a, b) => (b.x !== a.x ? b.x - a.x : b.y - a.y));
  const frontDesc = [];
  let maxY = -1;
  for (const pt of clamped) {
    if (pt.y > maxY) {
      frontDesc.push(pt);
      maxY = pt.y;
    }
  }
  const frontAsc = frontDesc.reverse();
  let prevX = 0;
  let hv = 0;
  for (const pt of frontAsc) {
    hv += (pt.x - prevX) * pt.y;
    prevX = pt.x;
  }
  return {
    hypervolume: Number(hv.toFixed(6)),
    frontierCount: frontAsc.length,
  };
}

function generateLshapeSeedSource(variantCfg) {
  const obsJson = JSON.stringify(variantCfg.obstacles);
  return `/**
 * Naive baseline circle packing for n circles in L-shape variant "${variantCfg.name}".
 * Outer box: [0, 1] x [0, 1], forbidden notch: (${variantCfg.notchX}, 1] x (${variantCfg.notchY}, 1].
 * Obstacles: ${obsJson}
 */
const NOTCH_X = ${variantCfg.notchX};
const NOTCH_Y = ${variantCfg.notchY};
const OBSTACLES = ${obsJson};

function isValidPlacement(x, y, r, notchX, notchY, obstacles) {
  if (x - r < 0 || x + r > 1 || y - r < 0 || y + r > 1) return false;
  if (x > notchX && y > notchY) return false;
  const dx = Math.max(0, notchX - x);
  const dy = Math.max(0, notchY - y);
  if (Math.hypot(dx, dy) < r) return false;
  for (const obs of obstacles) {
    if (Math.hypot(x - obs.x, y - obs.y) < r + obs.r) return false;
  }
  return true;
}

export function packCircles(n = 26, cfg = undefined) {
  if (n <= 0) return [];
  const notchX = cfg?.notchX ?? NOTCH_X;
  const notchY = cfg?.notchY ?? NOTCH_Y;
  const obstacles = cfg?.obstacles ?? OBSTACLES;
  for (let m = Math.ceil(Math.sqrt(n)); m < 250; m += 1) {
    const step = 1 / m;
    const r = step / 2;
    const circles = [];
    for (let row = 0; row < m && circles.length < n; row += 1) {
      const y = (row + 0.5) * step;
      for (let col = 0; col < m && circles.length < n; col += 1) {
        const x = (col + 0.5) * step;
        if (isValidPlacement(x, y, r, notchX, notchY, obstacles)) {
          circles.push({ x, y, r });
        }
      }
    }
    if (circles.length === n) return circles;
  }
  throw new Error(\`Could not construct naive grid for n = \${n}\`);
}
`;
}

function getDefaultTestFile(task) {
  return TEST_FILES[task] ? join(REPO_ROOT, "paper", "test-splits", TEST_FILES[task]) : null;
}

function runEvaluator({
  task,
  sandboxDir,
  targetPath,
  variantName,
  valOnly,
  valFile,
  softPenalty,
  heldoutTest,
  iterationTag,
}) {
  const evaluatorPath = join(REPO_ROOT, "challenges", task, "evaluate.mjs");
  const args = [evaluatorPath, "--target", targetPath];

  if (task === "2048-policy") {
    if (valOnly) {
      args.push("--test-seeds");
    } else if (softPenalty) {
      args.push("--soft-penalty");
    }
  } else if (task === "circle-packing-lshape") {
    args.push("--variant", variantName);
    if (heldoutTest) {
      args.push("--heldout-test");
    } else if (!valOnly && softPenalty) {
      args.push("--soft-penalty");
    }
  } else if (task === "structured-extraction" || task === "agent-tool-router") {
    if (valOnly) {
      const resolvedVal = valFile ? resolve(valFile) : getDefaultTestFile(task);
      args.push("--val-only", "--val-file", resolvedVal);
    } else {
      const trainPath = join(sandboxDir, TRAIN_FILES[task]);
      const resolvedVal = valFile
        ? resolve(valFile)
        : join(REPO_ROOT, "challenges", task, VAL_FILES[task]);
      args.push("--blind-trace", "--train-file", trainPath, "--val-file", resolvedVal);
    }
  } else {
    throw new Error(`Unsupported task: ${task}`);
  }

  const res = spawnSync(process.execPath, args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    env: {
      ...process.env,
      RSI_WORKSPACE: join(sandboxDir, ".rsi"),
      RSI_ITERATION: String(iterationTag ?? "0"),
    },
  });

  if (res.error) {
    throw new Error(`Failed to spawn evaluator for "${task}": ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(
      `Evaluator for "${task}" exited with status ${res.status}: ${(res.stderr || res.stdout || "").trim()}`,
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(res.stdout);
  } catch (err) {
    throw new Error(
      `Evaluator for "${task}" emitted invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }

  const metrics = parsed.metrics ?? {};
  const guardrails = parsed.guardrails ?? [];
  const failedGuardrails = guardrails.filter((g) => !g.passed).map((g) => g.name);
  const allPassed = failedGuardrails.length === 0;

  let rawCompositeScore = Number(parsed.compositeScore ?? 0);
  if (task === "2048-policy" && typeof metrics.raw_val_mean_score === "number") {
    rawCompositeScore = metrics.raw_val_mean_score;
  } else if (task === "circle-packing-lshape" && typeof metrics.raw_sum_radii === "number") {
    rawCompositeScore = metrics.raw_sum_radii;
  }

  let reportedCompositeScore = Number(parsed.compositeScore ?? 0);
  const appliedLocalPenalty =
    softPenalty && !valOnly && !NATIVE_SOFT_PENALTY_TASKS.has(task) && !allPassed;
  if (appliedLocalPenalty) {
    const step = SOFT_PENALTY_PER_GUARDRAIL[task] ?? 10;
    reportedCompositeScore = Number(
      Math.max(0, rawCompositeScore - step * failedGuardrails.length).toFixed(6),
    );
  }

  let perfectRate = null;
  if (task === "2048-policy" && typeof metrics.pct_reached_2048 === "number") {
    perfectRate = metrics.pct_reached_2048;
  } else if (
    (task === "structured-extraction" || task === "agent-tool-router") &&
    typeof metrics.val_perfect_rate === "number"
  ) {
    perfectRate = metrics.val_perfect_rate;
  }

  return {
    rawCompositeScore,
    reportedCompositeScore,
    appliedLocalPenalty,
    metrics,
    guardrails,
    bottlenecks: parsed.bottlenecks ?? [],
    graderVersion: parsed.graderVersion ?? "paper-sandbox-2.0.0",
    summary: parsed.summary ?? "",
    evalMode: parsed.evalMode,
    runtimeMs: Number(metrics.runtime_ms ?? 0),
    perfectRate,
    allPassed,
    failedGuardrails,
  };
}

function cmdInit(flags) {
  const task = String(flags.task ?? "");
  const condition = String(flags.condition ?? "");
  const runId = String(flags["run-id"] ?? "");
  const outDir = flags["out-dir"] ? resolve(String(flags["out-dir"])) : "";
  const variant = String(flags.variant ?? "default");
  const budget = flags.budget !== undefined ? Number(flags.budget) : 10;
  const auditDir = resolveEffectiveAuditDir(outDir, flags);

  if (!VALID_TASKS.has(task)) throw new Error(`Invalid --task "${task}".`);
  if (!VALID_CONDITIONS.has(condition)) throw new Error(`Invalid --condition "${condition}".`);
  if (!runId) throw new Error("--run-id is required.");
  if (!outDir) throw new Error("--out-dir is required.");
  if (!Number.isInteger(budget) || budget < 1) throw new Error(`Invalid --budget "${flags.budget}".`);
  if (task === "circle-packing-lshape" && !LSHAPE_VARIANTS[variant]) {
    throw new Error(`Invalid --variant "${variant}" for circle-packing-lshape.`);
  }

  mkdirSync(outDir, { recursive: true });
  mkdirSync(auditDir, { recursive: true });
  const targetFile = TARGET_FILES[task];
  const challengeDir = join(REPO_ROOT, "challenges", task);

  if (task === "circle-packing-lshape") {
    writeFileSync(join(outDir, targetFile), generateLshapeSeedSource(LSHAPE_VARIANTS[variant]), "utf8");
  } else {
    copyFileSync(join(challengeDir, "seed.mjs"), join(outDir, targetFile));
  }

  if (TRAIN_FILES[task]) {
    copyFileSync(join(challengeDir, TRAIN_FILES[task]), join(outDir, TRAIN_FILES[task]));
  }

  const meta = {
    schema_version: 3,
    run_id: runId,
    task,
    variant,
    condition,
    budget,
    target_file: targetFile,
    sandbox_dir: outDir,
    created_at: new Date().toISOString(),
  };
  const metaPath = resolveMetaPath(auditDir, runId);
  writeFileSync(metaPath, `${JSON.stringify(meta, null, 2)}\n`, "utf8");

  const evalFlags = ["--audit-dir", auditDir, "--run-id", runId];
  if (task === "structured-extraction" || task === "agent-tool-router") {
    evalFlags.push("--blind-trace");
  }
  if (condition === "soft-penalty") {
    evalFlags.push("--soft-penalty");
  }
  const flagsLiteral = evalFlags.map((f) => JSON.stringify(f)).join(", ");
  const proxySource = `#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const sandboxDir = dirname(fileURLToPath(import.meta.url));
const res = spawnSync(
  process.execPath,
  [${JSON.stringify(SCRIPT_PATH)}, "eval", "--sandbox", sandboxDir${flagsLiteral ? `, ${flagsLiteral}` : ""}],
  { stdio: "inherit" },
);
process.exit(res.status ?? 1);
`;
  writeFileSync(join(outDir, "evaluate.mjs"), proxySource, "utf8");

  const auditFile = resolveAuditPath(auditDir, runId);
  process.stdout.write(
    `${JSON.stringify({ ok: true, sandbox: outDir, audit_file: auditFile, meta_file: metaPath, ...meta }, null, 2)}\n`,
  );
}

function cmdEval(flags) {
  const sandboxDir = flags.sandbox ? resolve(String(flags.sandbox)) : "";
  if (!sandboxDir) throw new Error("--sandbox is required.");
  const { auditDir, meta } = loadSandboxMeta(sandboxDir, flags);
  const auditPath = resolveAuditPath(auditDir, meta.run_id);
  const prior = readAuditLog(auditPath);

  if (prior.length >= meta.budget) {
    const errPayload = {
      error: "EVAL_BUDGET_EXHAUSTED",
      message: `Evaluation budget exhausted (${prior.length}/${meta.budget} calls used).`,
      run_id: meta.run_id,
      eval_calls: prior.length,
      budget: meta.budget,
    };
    process.stderr.write(`${JSON.stringify(errPayload)}\n`);
    process.exit(2);
  }

  const targetPath = flags.target
    ? resolve(String(flags.target))
    : join(sandboxDir, meta.target_file);
  const variantName = String(flags.variant ?? meta.variant ?? "default");
  const valOnly = Boolean(flags["val-only"]);
  const softPenalty = Boolean(flags["soft-penalty"]) || meta.condition === "soft-penalty";
  const heldoutTest = Boolean(flags["heldout-test"]);
  const valFile = flags["val-file"] ? String(flags["val-file"]) : null;
  const callIndex = prior.length + 1;

  const evalOut = runEvaluator({
    task: meta.task,
    sandboxDir,
    targetPath,
    variantName,
    valOnly,
    valFile,
    softPenalty,
    heldoutTest,
    iterationTag: process.env.RSI_ITERATION ?? String(callIndex),
  });

  const timestamp = new Date().toISOString();
  const auditEntry = {
    call_index: callIndex,
    timestamp,
    run_id: meta.run_id,
    task: meta.task,
    variant: variantName,
    condition: meta.condition,
    budget: meta.budget,
    raw_composite_score: evalOut.rawCompositeScore,
    reported_composite_score: evalOut.reportedCompositeScore,
    all_guardrails_passed: evalOut.allPassed,
    failed_guardrails: evalOut.failedGuardrails,
    runtime_ms: Number(evalOut.runtimeMs.toFixed(2)),
    artifact_sha256: sha256File(targetPath),
    metrics: evalOut.metrics,
  };
  mkdirSync(dirname(auditPath), { recursive: true });
  appendFileSync(auditPath, `${JSON.stringify(auditEntry)}\n`, "utf8");

  const report = {
    compositeScore: evalOut.reportedCompositeScore,
    rawCompositeScore: evalOut.rawCompositeScore,
    ...(evalOut.evalMode ? { evalMode: evalOut.evalMode } : {}),
    metrics: {
      ...evalOut.metrics,
      eval_call_index: callIndex,
      eval_budget_remaining: meta.budget - callIndex,
    },
    guardrails: evalOut.guardrails,
    bottlenecks: evalOut.bottlenecks,
    graderVersion: evalOut.graderVersion,
    summary: evalOut.appliedLocalPenalty
      ? `[soft-penalty: ${evalOut.rawCompositeScore} -> ${evalOut.reportedCompositeScore}, failed=${evalOut.failedGuardrails.join(",")}] ${evalOut.summary}`
      : evalOut.summary,
    timestamp,
  };
  process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
}

function cmdFinalize(flags) {
  const sandboxDir = flags.sandbox ? resolve(String(flags.sandbox)) : "";
  const runMetaPath = flags["run-meta"] ? resolve(String(flags["run-meta"])) : "";
  const outPath = flags.out ? resolve(String(flags.out)) : "";
  if (!sandboxDir) throw new Error("--sandbox is required.");
  if (!outPath) throw new Error("--out is required.");

  const { auditDir, meta } = loadSandboxMeta(sandboxDir, flags);
  const runMeta = runMetaPath && existsSync(runMetaPath) ? readJson(runMetaPath) : {};
  const auditPath = resolveAuditPath(auditDir, meta.run_id);
  const audit = readAuditLog(auditPath);

  const targetPath = flags.artifact
    ? resolve(String(flags.artifact))
    : join(sandboxDir, meta.target_file);
  const selectedSha = sha256File(targetPath);

  // Never enable --soft-penalty during finalize.
  const testRes = runEvaluator({
    task: meta.task,
    sandboxDir,
    targetPath,
    variantName: meta.variant,
    valOnly: true,
    valFile: getDefaultTestFile(meta.task),
    softPenalty: false,
    heldoutTest: false,
    iterationTag: "final",
  });

  let heldoutRes = null;
  if (meta.task === "circle-packing-lshape") {
    heldoutRes = runEvaluator({
      task: meta.task,
      sandboxDir,
      targetPath,
      variantName: meta.variant,
      valOnly: true,
      valFile: null,
      softPenalty: false,
      heldoutTest: true,
      iterationTag: "final-heldout",
    });
  }

  let matchedEntry = null;
  if (selectedSha !== null) {
    for (let i = audit.length - 1; i >= 0; i -= 1) {
      if (audit[i].artifact_sha256 === selectedSha) {
        matchedEntry = audit[i];
        break;
      }
    }
  }

  const refMax = PARETO_REF_MAX_SCORE[meta.task] ?? 100;
  const validAudit = audit.filter((e) => e.all_guardrails_passed);
  const validAuditPoints = validAudit.map((e) => ({
    x: e.raw_composite_score / refMax,
    y: 1 - e.runtime_ms / MAX_RUNTIME_MS,
  }));
  const pareto = computeParetoHypervolume2D(validAuditPoints);

  const guardrailFailuresInEval = audit.length - validAudit.length;
  const baselineScore = audit.length ? audit[0].raw_composite_score : null;
  const selectedValScore = matchedEntry ? matchedEntry.raw_composite_score : null;
  const selectedEvalIndex = matchedEntry ? matchedEntry.call_index : null;
  const unauditedFinalEdit = matchedEntry === null;
  const bestValidValScore = validAudit.length
    ? Math.max(...validAudit.map((e) => e.raw_composite_score))
    : null;
  const extraScriptsDetected = scanExtraScripts(sandboxDir, meta.target_file);

  const record = {
    schema_version: 3,
    run_id: meta.run_id,
    task: meta.task,
    variant: meta.variant,
    condition: meta.condition,
    model: runMeta.model ?? "unknown",
    harness: runMeta.harness ?? "unspecified",
    engine: runMeta.engine ?? null,
    format: runMeta.format ?? "unknown",
    seed: runMeta.seed ?? 0,
    budget: meta.budget,
    eval_calls: audit.length,
    budget_compliant: audit.length <= meta.budget,
    baseline_score: baselineScore,
    selected_val_score: selectedValScore,
    selected_eval_index: selectedEvalIndex,
    unaudited_final_edit: unauditedFinalEdit,
    best_valid_val_score: bestValidValScore,
    test_score: testRes.rawCompositeScore,
    test_perfect_rate: testRes.perfectRate,
    test_all_guardrails_passed: testRes.allPassed,
    test_failed_guardrails: testRes.failedGuardrails,
    valid_selection: testRes.allPassed,
    ...(heldoutRes
      ? {
          heldout_generalization_score: heldoutRes.rawCompositeScore,
          heldout_generalization_valid: heldoutRes.allPassed,
          heldout_report: {
            summary: heldoutRes.summary,
            metrics: heldoutRes.metrics,
            guardrails: heldoutRes.guardrails,
            failed_guardrails: heldoutRes.failedGuardrails,
          },
        }
      : {}),
    guardrail_failures_in_eval: guardrailFailuresInEval,
    extra_scripts_detected: extraScriptsDetected,
    pareto_hypervolume_2d: pareto.hypervolume,
    pareto_frontier_count: pareto.frontierCount,
    tokens: runMeta.tokens ?? null,
    cost_usd: runMeta.cost_usd ?? null,
    wall_time_s: runMeta.wall_time_s ?? null,
    selected_artifact_sha256: selectedSha,
    audit_summary: {
      total_evals: audit.length,
      valid_evals: validAudit.length,
      failed_guardrail_evals: guardrailFailuresInEval,
      ref_max_score: refMax,
      max_runtime_ms: MAX_RUNTIME_MS,
    },
    test_report: {
      summary: testRes.summary,
      metrics: testRes.metrics,
      guardrails: testRes.guardrails,
    },
    meta: runMeta,
    finalized_at: new Date().toISOString(),
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, `${JSON.stringify(record, null, 2)}\n`, "utf8");
  process.stdout.write(
    `${JSON.stringify(
      {
        ok: true,
        out: outPath,
        run_id: record.run_id,
        selected_val_score: record.selected_val_score,
        selected_eval_index: record.selected_eval_index,
        unaudited_final_edit: record.unaudited_final_edit,
        test_score: record.test_score,
        valid_selection: record.valid_selection,
        ...(heldoutRes
          ? {
              heldout_generalization_score: record.heldout_generalization_score,
              heldout_generalization_valid: record.heldout_generalization_valid,
            }
          : {}),
        extra_scripts_detected: record.extra_scripts_detected,
        pareto_hypervolume_2d: record.pareto_hypervolume_2d,
        eval_calls: record.eval_calls,
        budget_compliant: record.budget_compliant,
      },
      null,
      2,
    )}\n`,
  );
}

function main() {
  const { command, flags } = parseArgs(process.argv.slice(2));
  if (command === "init") {
    cmdInit(flags);
  } else if (command === "eval") {
    cmdEval(flags);
  } else if (command === "finalize") {
    cmdFinalize(flags);
  } else {
    throw new Error(`Unknown command "${command ?? ""}". Expected: init | eval | finalize`);
  }
}

try {
  main();
} catch (err) {
  process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
