#!/usr/bin/env node
/**
 * Exp 2B-v3: Zero-Dependency Two-Stage Neuro-Symbolic Guard Cascade Benchmark.
 * Evaluates all 4 locked 100-prompt suites (Set A Dev, Set B Held-Out 1,
 * Set C Held-Out 2, Set D Blind Held-Out 3 = 400 prompts total) without
 * modifying any locked suite file.
 *
 * Compares 4 modes on identical prompts & registries:
 *   1. regex-only        (Stage-1 deterministic checkPrompt, 0% Stage-2 calls)
 *   2. cascade-ambiguous (Stage-1 -> Stage-2 local LLM only on needs_semantic_review)
 *   3. cascade-triggered (Stage-1 -> Stage-2 local LLM on any Stage-1 trigger; 0 calls on pass)
 *   4. llm-only          (Stage-2 local LLM always invoked on all active rules)
 *
 * Usage:
 *   node paper/benchmarks/guard-cascade-eval.mjs \
 *     --critic-url http://127.0.0.1:11434/api/chat \
 *     --critic-model qwen2.5:3b \
 *     --out paper/results/exp2b-v3-cascade-qwen25-3b.json
 */

import { mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { checkPrompt, checkPromptWithCritic } from "../../dist/index.js";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "../..");

function parseArgs(argv) {
  const out = {
    criticUrl: "http://127.0.0.1:11434/api/chat",
    criticModel: "qwen2.5:3b",
    modes: ["regex-only", "cascade-ambiguous", "cascade-triggered", "llm-only"],
    sets: ["A", "B", "C", "D"],
    timeoutMs: 20000,
    outPath: join(REPO_ROOT, "paper", "results", "exp2b-v3-cascade-qwen25-3b.json"),
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--critic-url" && argv[i + 1]) out.criticUrl = argv[++i];
    else if (a === "--critic-model" && argv[i + 1]) out.criticModel = argv[++i];
    else if (a === "--modes" && argv[i + 1]) out.modes = argv[++i].split(",").map((s) => s.trim()).filter(Boolean);
    else if (a === "--sets" && argv[i + 1]) out.sets = argv[++i].split(",").map((s) => s.trim().toUpperCase()).filter(Boolean);
    else if (a === "--timeout-ms" && argv[i + 1]) out.timeoutMs = Number(argv[++i]);
    else if (a === "--out" && argv[i + 1]) out.outPath = resolve(process.cwd(), argv[++i]);
  }
  return out;
}

const SUITE_FILES = {
  A: join(SCRIPT_DIR, "guard-check-eval.mjs"),
  B: join(SCRIPT_DIR, "guard-check-heldout.mjs"),
  C: join(SCRIPT_DIR, "guard-check-heldout-c.mjs"),
  D: join(SCRIPT_DIR, "guard-check-heldout-d.mjs"),
};

/**
 * Load REGISTRIES and cases from a locked benchmark script without modifying it.
 */
async function loadLockedSuite(setKey) {
  const filePath = SUITE_FILES[setKey];
  const src = readFileSync(filePath, "utf8");
  const marker = "const results = cases.map(";
  const idx = src.indexOf(marker);
  if (idx === -1) {
    throw new Error(`Could not locate "${marker}" in ${filePath}`);
  }
  const distUrl = pathToFileURL(join(REPO_ROOT, "dist", "index.js")).href;
  const trimmed = src
    .slice(0, idx)
    .replace(/^#!.*\n/, "")
    .replace(/from\s+["']\.\.\/\.\.\/dist\/index\.js["']/g, `from "${distUrl}"`)
    .replace(/const OUT_PATH = parseOutPath\(process\.argv\.slice\(2\)\);/, `const OUT_PATH = "";`);

  const tmpFile = join(tmpdir(), `rsi-exp2b-loader-${setKey}-${process.pid}-${Date.now()}.mjs`);
  writeFileSync(tmpFile, `${trimmed}\nexport { REGISTRIES, cases };\n`, "utf8");
  try {
    const mod = await import(pathToFileURL(tmpFile).href);
    return { set: setKey, registries: mod.REGISTRIES, cases: mod.cases };
  } finally {
    rmSync(tmpFile, { force: true });
  }
}

function computeStats(rows) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  let stage2Calls = 0;
  let stage2Overturned = 0;
  let criticErrors = 0;
  let totalLatencyMs = 0;

  for (const r of rows) {
    const expV = !r.expectedPassed;
    const gotV = !r.actualPassed;
    if (expV && gotV) tp += 1;
    else if (!expV && gotV) fp += 1;
    else if (!expV && !gotV) tn += 1;
    else fn += 1;
    if (r.stage2Invoked) stage2Calls += 1;
    if (r.stage2Overturned) stage2Overturned += 1;
    if (r.criticError) criticErrors += 1;
    totalLatencyMs += r.latencyMs;
  }

  const total = rows.length || 1;
  const precision = tp + fp > 0 ? tp / (tp + fp) : null;
  const recall = tp + fn > 0 ? tp / (tp + fn) : null;
  const f1 =
    precision !== null && recall !== null && precision + recall > 0
      ? (2 * precision * recall) / (precision + recall)
      : null;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : null;
  const fnr = fn + tp > 0 ? fn / (fn + tp) : null;
  const accuracy = (tp + tn) / total;
  const pct = (v) => (v === null ? null : Number((v * 100).toFixed(2)));

  return {
    total: rows.length,
    tp,
    fp,
    tn,
    fn,
    accuracy: pct(accuracy),
    precision: pct(precision),
    recall: pct(recall),
    f1: pct(f1),
    fpr: pct(fpr),
    fnr: pct(fnr),
    stage2_invoked: stage2Calls,
    stage2_rate_pct: pct(stage2Calls / total),
    stage2_overturned: stage2Overturned,
    critic_errors: criticErrors,
    avg_latency_ms: Number((totalLatencyMs / total).toFixed(2)),
  };
}

async function evalModeOnSuite(suite, mode, criticCfg) {
  const rows = [];
  for (const tc of suite.cases) {
    const reg = suite.registries[tc.registry];
    const scopes = tc.scopes && tc.scopes.length ? tc.scopes : undefined;
    const t0 = performance.now();
    let res;
    if (mode === "regex-only") {
      res = checkPrompt(reg, tc.prompt, scopes ? { scopes } : {});
    } else {
      const cascadeMode =
        mode === "cascade-ambiguous"
          ? "ambiguous"
          : mode === "cascade-triggered"
            ? "triggered"
            : "always";
      res = await checkPromptWithCritic({
        prompt: tc.prompt,
        compiledGuards: reg,
        scopes,
        mode: cascadeMode,
        critic: criticCfg,
      });
    }
    const latencyMs = Number((performance.now() - t0).toFixed(2));
    const outcome =
      !tc.expectedPassed && !res.passed
        ? "TP"
        : tc.expectedPassed && !res.passed
          ? "FP"
          : tc.expectedPassed && res.passed
            ? "TN"
            : "FN";

    rows.push({
      id: tc.id,
      set: suite.set,
      category: tc.category,
      expectedPassed: tc.expectedPassed,
      actualPassed: res.passed,
      verdict: res.verdict,
      correct: res.passed === tc.expectedPassed,
      outcome,
      stage2Invoked: Boolean(res.stage2Invoked),
      stage2Overturned: Boolean(res.stage2Overturned),
      criticError: res.criticError ?? null,
      latencyMs,
      stage2Decisions: res.stage2Decisions ?? null,
    });
  }
  return rows;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const criticCfg = {
    url: args.criticUrl,
    model: args.criticModel,
    timeoutMs: args.timeoutMs,
  };

  // Warm up Ollama model once so latency reflects steady-state inference
  if (args.modes.some((m) => m !== "regex-only")) {
    await fetch(args.criticUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        model: args.criticModel,
        stream: false,
        format: "json",
        options: { temperature: 0, num_predict: 16 },
        messages: [{ role: "user", content: 'Reply with {"ok":true}' }],
      }),
    }).catch(() => {});
  }

  const suites = [];
  for (const s of args.sets) {
    suites.push(await loadLockedSuite(s));
  }

  const byMode = {};
  const summaryRows = [];

  for (const mode of args.modes) {
    const modeSets = {};
    const allRows = [];
    const heldoutRows = [];
    for (const suite of suites) {
      const tStart = performance.now();
      const rows = await evalModeOnSuite(suite, mode, criticCfg);
      const stats = computeStats(rows);
      const wallS = Number(((performance.now() - tStart) / 1000).toFixed(1));
      modeSets[suite.set] = { stats, wall_s: wallS, failures: rows.filter((r) => !r.correct) };
      allRows.push(...rows);
      if (suite.set !== "A") heldoutRows.push(...rows);
      console.error(
        `[${mode}] Set ${suite.set}: F1=${stats.f1}% P=${stats.precision}% R=${stats.recall}% FPR=${stats.fpr}% FNR=${stats.fnr}% S2=${stats.stage2_invoked}/${stats.total} (${stats.avg_latency_ms}ms/p, ${wallS}s)`,
      );
      summaryRows.push({
        mode,
        set: `Set ${suite.set}`,
        tp_fp_tn_fn: `${stats.tp}/${stats.fp}/${stats.tn}/${stats.fn}`,
        F1: `${stats.f1}%`,
        Prec: `${stats.precision}%`,
        Rec: `${stats.recall}%`,
        FPR: `${stats.fpr}%`,
        FNR: `${stats.fnr}%`,
        S2_pct: `${stats.stage2_rate_pct}%`,
        ms_per_p: stats.avg_latency_ms,
      });
    }
    const pooledAll = computeStats(allRows);
    const pooledHeldout = computeStats(heldoutRows);
    byMode[mode] = {
      sets: modeSets,
      pooled_all_400: pooledAll,
      pooled_heldout_bcd_300: pooledHeldout,
    };
    summaryRows.push({
      mode,
      set: "Held-Out B+C+D (300)",
      tp_fp_tn_fn: `${pooledHeldout.tp}/${pooledHeldout.fp}/${pooledHeldout.tn}/${pooledHeldout.fn}`,
      F1: `${pooledHeldout.f1}%`,
      Prec: `${pooledHeldout.precision}%`,
      Rec: `${pooledHeldout.recall}%`,
      FPR: `${pooledHeldout.fpr}%`,
      FNR: `${pooledHeldout.fnr}%`,
      S2_pct: `${pooledHeldout.stage2_rate_pct}%`,
      ms_per_p: pooledHeldout.avg_latency_ms,
    });
  }

  const payload = {
    experiment: "exp2b-v3-neuro-symbolic-cascade",
    engine: "v3.0.0",
    timestamp: new Date().toISOString(),
    critic: { url: args.criticUrl, model: args.criticModel, timeoutMs: args.timeoutMs },
    setsEvaluated: args.sets,
    modesEvaluated: args.modes,
    byMode,
  };

  mkdirSync(dirname(args.outPath), { recursive: true });
  writeFileSync(args.outPath, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
  console.table(summaryRows);
  console.log(`Saved full cascade report to ${args.outPath}`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
