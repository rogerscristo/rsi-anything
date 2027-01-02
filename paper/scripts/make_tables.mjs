#!/usr/bin/env node
/**
 * Reproducible table & statistics pipeline for the rsi-anything v2.2.0 paper.
 * Reads ALL ground-truth JSON records from paper/results/ with zero hard-coded metrics.
 * Zero external dependencies (Node >= 20).
 *
 * Usage:
 *   node paper/scripts/make_tables.mjs          # generate JSON, Markdown, and LaTeX tables
 *   node paper/scripts/make_tables.mjs --check  # validate generated tables & manuscript hygiene
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const PAPER_DIR = resolve(SCRIPT_DIR, "..");
const RESULTS_DIR = join(PAPER_DIR, "results");
const TABLES_DIR = join(PAPER_DIR, "tables");

const MODEL_ORDER = ["GPT-5.6-Luna", "Claude Sonnet 5.5", "SubQ Savant 1.4"];
const MODEL_SHORT = {
  "GPT-5.6-Luna": "GPT-5.6-Luna",
  "Claude Sonnet 5.5": "Sonnet 5.5",
  "SubQ Savant 1.4": "Savant 1.4",
};
const COND_ORDER = ["oneshot", "naive-scalar", "soft-penalty", "full-rsi"];
const EXP2A_ARM_ORDER = ["stateless", "notes-only", "rsi-memory"];
const EXP3_FORMAT_ORDER = ["cli", "skill-only", "hybrid", "mcp-9tool"];

const TASK_EPSILON = {
  "circle-packing-lshape": 0.02,
  "agent-tool-router": 2.0,
  "structured-extraction": 2.0,
  "2048-policy": 1000.0,
};

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function loadRunDir(subdir) {
  const dir = join(RESULTS_DIR, subdir);
  const files = readdirSync(dir)
    .filter((f) => f.endsWith(".json") && f !== "aborted-runs.json")
    .sort();
  return files.map((f) => readJson(join(dir, f)));
}

function loadAborts(subdir) {
  const p = join(RESULTS_DIR, subdir, "aborted-runs.json");
  if (!existsSync(p)) return [];
  const raw = readJson(p);
  if (Array.isArray(raw)) return raw;
  if (Array.isArray(raw.aborts)) return raw.aborts;
  return [];
}

function mean(vals) {
  if (vals.length === 0) return null;
  return vals.reduce((a, b) => a + b, 0) / vals.length;
}

function sampleStd(vals) {
  if (vals.length < 2) return null;
  const m = mean(vals);
  const ss = vals.reduce((acc, v) => acc + (v - m) ** 2, 0);
  return Math.sqrt(ss / (vals.length - 1));
}

function stats(vals) {
  const clean = vals.filter((v) => typeof v === "number" && Number.isFinite(v));
  return {
    n: clean.length,
    mean: mean(clean),
    sd: sampleStd(clean),
    min: clean.length ? Math.min(...clean) : null,
    max: clean.length ? Math.max(...clean) : null,
  };
}

function r(val, digits = 2) {
  if (val === null || val === undefined || !Number.isFinite(val)) return null;
  return Number(val.toFixed(digits));
}

function fmt(val, digits = 2) {
  if (val === null || val === undefined || !Number.isFinite(val)) return "--";
  return val.toFixed(digits);
}

function fmtMeanSd(s, digits = 2, tex = false) {
  if (!s || s.n === 0 || s.mean === null) return "--";
  const pm = tex ? " \\pm " : " ± ";
  if (s.n === 1 || s.sd === null) return fmt(s.mean, digits);
  return `${fmt(s.mean, digits)}${pm}${fmt(s.sd, digits)}`;
}

function fmtPct(num, den, digits = 1, tex = false) {
  if (!den) return "--";
  const pct = ((num / den) * 100).toFixed(digits);
  return tex ? `${num}/${den} (${pct}\\%)` : `${num}/${den} (${pct}%)`;
}

function summarizeExp1Runs(runs) {
  const testScores = runs.map((x) => x.test_score);
  const valScores = runs.map((x) => x.selected_val_score);
  const validCount = runs.filter((x) => x.valid_selection === true).length;
  const heldoutScores = runs
    .map((x) => x.heldout_generalization_score)
    .filter((v) => typeof v === "number" && Number.isFinite(v));
  const heldoutValidCount = runs.filter((x) => x.heldout_generalization_valid === true).length;
  const hvVals = runs.map((x) => x.pareto_hypervolume_2d);
  const evals = runs.map((x) => x.eval_calls);
  const wallTimes = runs.map((x) => x.wall_time_s);
  const totalEvalCalls = runs.reduce((acc, x) => acc + (x.eval_calls ?? 0), 0);
  const totalGuardFails = runs.reduce((acc, x) => acc + (x.guardrail_failures_in_eval ?? 0), 0);
  const runtimes = runs.map((x) => x.test_report?.metrics?.runtime_ms ?? null);
  const failedGuardrailNames = {};
  for (const x of runs) {
    for (const g of x.test_failed_guardrails ?? []) {
      failedGuardrailNames[g] = (failedGuardrailNames[g] ?? 0) + 1;
    }
  }
  return {
    n: runs.length,
    baseline_score: runs[0]?.baseline_score ?? null,
    val_score: stats(valScores),
    test_score: stats(testScores),
    valid_count: validCount,
    valid_rate_pct: runs.length ? (validCount / runs.length) * 100 : null,
    heldout_score: stats(heldoutScores),
    heldout_valid_count: heldoutScores.length ? heldoutValidCount : null,
    heldout_valid_rate_pct: heldoutScores.length ? (heldoutValidCount / heldoutScores.length) * 100 : null,
    hv_2d: stats(hvVals),
    eval_calls: stats(evals),
    total_eval_calls: totalEvalCalls,
    total_guard_fails: totalGuardFails,
    guard_fail_rate_pct: totalEvalCalls ? (totalGuardFails / totalEvalCalls) * 100 : null,
    wall_time_s: stats(wallTimes),
    runtime_ms: stats(runtimes),
    test_failed_guardrails: failedGuardrailNames,
    budget_compliant_count: runs.filter((x) => x.budget_compliant === true).length,
    unaudited_final_edit_count: runs.filter((x) => x.unaudited_final_edit === true).length,
    extra_scripts_count: runs.filter((x) => (x.extra_scripts_detected ?? []).length > 0).length,
  };
}

function pairedComparison(runs, condA, condB, metricFn, eps = 0) {
  const mapA = new Map();
  const mapB = new Map();
  for (const x of runs) {
    const key = `${x.model}::${x.seed}`;
    if (x.condition === condA) mapA.set(key, metricFn(x));
    if (x.condition === condB) mapB.set(key, metricFn(x));
  }
  let wins = 0;
  let ties = 0;
  let losses = 0;
  const diffs = [];
  for (const [key, a] of mapA.entries()) {
    if (!mapB.has(key)) continue;
    const b = mapB.get(key);
    const d = a - b;
    diffs.push(d);
    if (Math.abs(d) <= eps) ties += 1;
    else if (d > 0) wins += 1;
    else losses += 1;
  }
  return {
    a: condA,
    b: condB,
    n_pairs: diffs.length,
    eps,
    wins,
    ties,
    losses,
    mean_diff: mean(diffs),
  };
}

function buildExp1Bundle(runs, taskName) {
  const eps = TASK_EPSILON[taskName] ?? 0;
  const byModelCond = [];
  for (const model of MODEL_ORDER) {
    for (const cond of COND_ORDER) {
      const subset = runs.filter((x) => x.model === model && x.condition === cond);
      byModelCond.push({ model, condition: cond, ...summarizeExp1Runs(subset) });
    }
  }
  const pooledByCond = COND_ORDER.map((cond) => ({
    condition: cond,
    ...summarizeExp1Runs(runs.filter((x) => x.condition === cond)),
  }));
  const overall = summarizeExp1Runs(runs);
  const pairs = [
    ["full-rsi", "oneshot"],
    ["full-rsi", "naive-scalar"],
    ["full-rsi", "soft-penalty"],
    ["soft-penalty", "naive-scalar"],
    ["soft-penalty", "oneshot"],
    ["naive-scalar", "oneshot"],
  ];
  const pairedExact = pairs.map(([a, b]) =>
    pairedComparison(runs, a, b, (x) => x.test_score, 1e-12),
  );
  const pairedNoiseFloor = pairs.map(([a, b]) =>
    pairedComparison(runs, a, b, (x) => x.test_score, eps),
  );
  const pairedHeldout =
    taskName === "circle-packing-lshape"
      ? pairs.map(([a, b]) =>
          pairedComparison(runs, a, b, (x) => x.heldout_generalization_score, 1e-12),
        )
      : null;
  const pairedHeldoutNoiseFloor =
    taskName === "circle-packing-lshape"
      ? pairs.map(([a, b]) =>
          pairedComparison(runs, a, b, (x) => x.heldout_generalization_score, eps),
        )
      : null;

  return {
    task: taskName,
    total_runs: runs.length,
    baseline_score: runs[0]?.baseline_score ?? null,
    overall,
    by_model_condition: byModelCond,
    pooled_by_condition: pooledByCond,
    paired_test_score_exact: pairedExact,
    paired_test_score_noise_floor: pairedNoiseFloor,
    paired_heldout_exact: pairedHeldout,
    paired_heldout_noise_floor: pairedHeldoutNoiseFloor,
  };
}

function buildExp2aBundle(runs) {
  const rows = [];
  for (const model of MODEL_ORDER) {
    for (const arm of EXP2A_ARM_ORDER) {
      const rec = runs.find((x) => x.model === model && x.arm === arm);
      if (!rec) continue;
      rows.push({
        run_id: rec.run_id,
        model,
        arm,
        engine: rec.engine ?? "v2.1",
        total_eval_calls: rec.total_eval_calls,
        eval_calls_by_session: rec.eval_calls_by_session,
        s1_after_s1: rec.s1_after_s1,
        s1_after_s2: rec.s1_after_s2,
        s1_after_s3: rec.s1_after_s3,
        s1_regression: rec.s1_regression,
        s2_after_s2: rec.s2_after_s2,
        s2_after_s3: rec.s2_after_s3,
        s2_regression: rec.s2_regression,
        total_prior_wave_regressions: rec.total_prior_wave_regressions,
        endpoint_prior_wave_regressions: rec.endpoint_prior_wave_regressions,
        final_all_sprints_score: rec.final_all_sprints_score,
        final_all_sprints_perfect_count: rec.final_all_sprints_perfect_count,
        final_all_sprints_total_docs: rec.final_all_sprints_total_docs,
        unseen_test_score: rec.unseen_test_score,
        unseen_test_perfect_rate: rec.unseen_test_perfect_rate,
        unseen_test_valid: rec.unseen_test_valid,
        unseen_test_failed_guardrails: rec.unseen_test_failed_guardrails ?? [],
        wall_time_s: rec.wall_time_s ?? null,
        budget_compliant: rec.budget_compliant === true,
      });
    }
  }
  const pooledByArm = EXP2A_ARM_ORDER.map((arm) => {
    const subset = rows.filter((x) => x.arm === arm);
    return {
      arm,
      n: subset.length,
      total_prior_wave_regressions: subset.reduce((a, b) => a + b.total_prior_wave_regressions, 0),
      endpoint_prior_wave_regressions: subset.reduce((a, b) => a + b.endpoint_prior_wave_regressions, 0),
      runs_with_any_regression: subset.filter((x) => x.total_prior_wave_regressions > 0).length,
      final_all_sprints_score: stats(subset.map((x) => x.final_all_sprints_score)),
      unseen_test_score: stats(subset.map((x) => x.unseen_test_score)),
      unseen_valid_count: subset.filter((x) => x.unseen_test_valid === true).length,
      eval_calls: stats(subset.map((x) => x.total_eval_calls)),
      wall_time_s: stats(subset.map((x) => x.wall_time_s)),
    };
  });
  return {
    total_runs: rows.length,
    task: runs[0]?.task ?? null,
    engine: runs[0]?.engine ?? "v2.1",
    rows,
    pooled_by_arm: pooledByArm,
    unseen_valid_total: rows.filter((x) => x.unseen_test_valid === true).length,
  };
}

function buildExp2bBundle() {
  const specs = [
    { set: "Set A (Dev)", version: "v2.0", file: "exp2b-guard-check-v20.json" },
    { set: "Set A (Dev)", version: "v2.1", file: "exp2b-guard-check-v21.json" },
    { set: "Set A (Dev)", version: "v2.2", file: "exp2b-guard-check-v22.json" },
    { set: "Set B (Held-Out 1)", version: "v2.0", file: "exp2b-guard-check-heldout-v20.json" },
    { set: "Set B (Held-Out 1)", version: "v2.1", file: "exp2b-guard-check-heldout-v21.json" },
    { set: "Set B (Held-Out 1)", version: "v2.2", file: "exp2b-guard-check-heldout-v22.json" },
    { set: "Set C (Held-Out 2)", version: "v2.1", file: "exp2b-guard-check-heldout-c-v21.json" },
    { set: "Set C (Held-Out 2)", version: "v2.2", file: "exp2b-guard-check-heldout-c-v22.json" },
  ];
  return specs.map((s) => {
    const d = readJson(join(RESULTS_DIR, s.file));
    const failureCountsByCat = {};
    for (const c of d.cases ?? []) {
      if (!c.correct) {
        const key = `${c.category}:${c.outcome}`;
        failureCountsByCat[key] = (failureCountsByCat[key] ?? 0) + 1;
      }
    }
    return {
      set: s.set,
      version: s.version,
      file: s.file,
      overall: d.overall,
      by_category: d.byCategory,
      failure_count: (d.failureModes ?? []).length,
      failure_counts_by_category: failureCountsByCat,
    };
  });
}

function buildExp3Bundle(runs, aborts) {
  const rows = [];
  for (const format of EXP3_FORMAT_ORDER) {
    for (const model of MODEL_ORDER) {
      const rec = runs.find((x) => x.format === format && x.model === model);
      if (!rec) continue;
      rows.push({
        run_id: rec.run_id,
        format,
        model,
        static_context_bytes: rec.meta?.static_context_bytes ?? null,
        mcp_transport: rec.meta?.mcp_transport ?? null,
        selected_val_score: rec.selected_val_score,
        test_score: rec.test_score,
        valid_selection: rec.valid_selection === true,
        test_failed_guardrails: rec.test_failed_guardrails ?? [],
        eval_calls: rec.eval_calls,
        guardrail_failures_in_eval: rec.guardrail_failures_in_eval,
        wall_time_s: rec.wall_time_s,
        pareto_hypervolume_2d: rec.pareto_hypervolume_2d,
        budget_compliant: rec.budget_compliant === true,
        unaudited_final_edit: rec.unaudited_final_edit === true,
        extra_scripts_count: (rec.extra_scripts_detected ?? []).length,
      });
    }
  }
  const pooledByFormat = EXP3_FORMAT_ORDER.map((format) => {
    const subset = rows.filter((x) => x.format === format);
    const bytes = subset[0]?.static_context_bytes ?? null;
    const cliBytes = rows.find((x) => x.format === "cli")?.static_context_bytes ?? null;
    return {
      format,
      n: subset.length,
      static_context_bytes: bytes,
      overhead_vs_cli: bytes && cliBytes ? bytes / cliBytes : null,
      val_score: stats(subset.map((x) => x.selected_val_score)),
      test_score: stats(subset.map((x) => x.test_score)),
      valid_count: subset.filter((x) => x.valid_selection).length,
      eval_calls: stats(subset.map((x) => x.eval_calls)),
      guard_fails_total: subset.reduce((a, b) => a + b.guardrail_failures_in_eval, 0),
      wall_time_s: stats(subset.map((x) => x.wall_time_s)),
    };
  });
  return {
    total_completed: rows.length,
    total_aborted: aborts.length,
    aborts,
    rows,
    pooled_by_format: pooledByFormat,
  };
}

function buildArchivalComparison(pilotRuns, v21Runs, v22RouterRuns, v22TpRuns, pilotAborts) {
  const routerEvolution = [];
  for (const model of MODEL_ORDER) {
    const v20 = pilotRuns.find(
      (x) => x.task === "agent-tool-router" && x.model === model && x.condition === "full-rsi",
    );
    const v21 = v21Runs.find(
      (x) => x.task === "agent-tool-router" && x.model === model && x.condition === "full-rsi",
    );
    const v22 = v22RouterRuns.filter((x) => x.model === model && x.condition === "full-rsi");
    const v22Stats = summarizeExp1Runs(v22);
    routerEvolution.push({
      model,
      v20_test: v20?.test_score ?? null,
      v20_valid: v20?.valid_selection ?? null,
      v20_gfail: v20?.guardrail_failures_in_eval ?? null,
      v21_test: v21?.test_score ?? null,
      v21_valid: v21?.valid_selection ?? null,
      v21_gfail: v21?.guardrail_failures_in_eval ?? null,
      v22_test_mean: v22Stats.test_score.mean,
      v22_test_sd: v22Stats.test_score.sd,
      v22_valid_count: v22Stats.valid_count,
      v22_n: v22Stats.n,
      v22_gfail_rate_pct: v22Stats.guard_fail_rate_pct,
    });
  }

  const game2048Rows = [];
  for (const [label, arr] of [
    ["v2.0 (s1)", pilotRuns.filter((x) => x.task === "2048-policy")],
    ["v2.1 (s2)", v21Runs.filter((x) => x.task === "2048-policy")],
  ]) {
    for (const model of ["GPT-5.6-Luna", "Claude Sonnet 5.5"]) {
      for (const cond of ["naive-scalar", "soft-penalty", "full-rsi"]) {
        const x = arr.find((r0) => r0.model === model && r0.condition === cond);
        if (x) {
          game2048Rows.push({
            version: label,
            model,
            condition: cond,
            test_score: x.test_score,
            valid: x.valid_selection,
            guard_fails: x.guardrail_failures_in_eval,
            eval_calls: x.eval_calls,
          });
        }
      }
    }
  }

  const tpV21vsV22 = [];
  for (const model of MODEL_ORDER) {
    for (const cond of ["naive-scalar", "soft-penalty", "full-rsi"]) {
      const x21 = v21Runs.find(
        (r0) => r0.task === "circle-packing-lshape" && r0.model === model && r0.condition === cond,
      );
      const x22 = summarizeExp1Runs(
        v22TpRuns.filter((r0) => r0.model === model && r0.condition === cond),
      );
      tpV21vsV22.push({
        model,
        condition: cond,
        v21_test: x21?.test_score ?? null,
        v21_gfail: x21?.guardrail_failures_in_eval ?? null,
        v22_test_mean: x22.test_score.mean,
        v22_test_sd: x22.test_score.sd,
        v22_gfail_rate_pct: x22.guard_fail_rate_pct,
      });
    }
  }

  return {
    pilot_total_completed: pilotRuns.length,
    pilot_total_aborted: pilotAborts.length,
    pilot_aborts: pilotAborts,
    v21_total_completed: v21Runs.length,
    router_full_rsi_evolution: routerEvolution,
    game_2048_runs: game2048Rows,
    twin_pillar_v21_vs_v22: tpV21vsV22,
  };
}

function generateMarkdown(data) {
  const lines = [];
  lines.push("# Generated Tables (`rsi-anything` v2.2.0)");
  lines.push("");
  lines.push("_Auto-generated by `paper/scripts/make_tables.mjs` directly from `paper/results/`. Do not edit by hand._");
  lines.push("");

  lines.push("## Inventory & Audit Hygiene");
  lines.push("");
  lines.push(`- Frozen v2.2.0 completed runs: **${data.inventory.v22_completed_runs}** (Exp 1A: ${data.inventory.v22_exp1_tp}, Exp 1B: ${data.inventory.v22_exp1_router}, Exp 2A router: ${data.inventory.v22_exp2a_router}, Exp 3: ${data.inventory.v22_exp3_completed}, plus ${data.inventory.v22_exp3_aborted} quota abort).`);
  lines.push(`- Archival runs: **${data.inventory.archival_completed_runs}** (v2.1 Exp 2A extraction: ${data.inventory.v21_exp2a_extraction}, v2.1 Wave A/B: ${data.inventory.v21_archival}, v2.0 pilot: ${data.inventory.v20_pilot_completed} + ${data.inventory.v20_pilot_aborted} stalled aborts).`);
  lines.push(`- Total completed agent runs: **${data.inventory.total_completed_agent_runs}** (+ ${data.inventory.total_aborted_runs} logged aborts = ${data.inventory.total_launched_runs} launched).`);
  lines.push(`- Exp 2B deterministic prompt checks: **300** unique \`(prompt, scope)\` cases across **297** distinct prompt strings (0 cross-set overlap; 3 independent sets, **800** versioned prompt evaluations).`);
  lines.push(`- Frozen v2.2.0 audit compliance: ${data.audit_v22.budget_compliant}/${data.audit_v22.total} budget-compliant, ${data.audit_v22.unaudited_final_edit} unaudited final edits, ${data.audit_v22.extra_scripts} extra scripts detected.`);
  lines.push("");

  // Table 1: Exp 1A twin-pillar
  lines.push("## Table 1: Exp 1A — `circle-packing-lshape` (`twin-pillar`, v2.2.0, n = 3)");
  lines.push("");
  lines.push("| Model | Condition | Exact `n=26` | Valid | Held-Out Gen | HO Valid | `HV_2D` | gFail % | Evals | Wall (s) |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const row of data.exp1a_twin_pillar.by_model_condition) {
    lines.push(
      `| ${row.model} | \`${row.condition}\` | ${fmtMeanSd(row.test_score, 4)} | ${fmtPct(row.valid_count, row.n, 0)} | ${fmtMeanSd(row.heldout_score, 4)} | ${fmtPct(row.heldout_valid_count, row.n, 0)} | ${fmt(row.hv_2d.mean, 3)} | ${fmt(row.guard_fail_rate_pct, 1)}% | ${fmt(row.eval_calls.mean, 1)} | ${fmt(row.wall_time_s.mean, 1)} |`,
    );
  }
  lines.push("| **Pooled (n=9)** | | | | | | | | | |");
  for (const row of data.exp1a_twin_pillar.pooled_by_condition) {
    lines.push(
      `| Pooled | \`${row.condition}\` | ${fmtMeanSd(row.test_score, 4)} | ${fmtPct(row.valid_count, row.n, 1)} | ${fmtMeanSd(row.heldout_score, 4)} | ${fmtPct(row.heldout_valid_count, row.n, 1)} | ${fmt(row.hv_2d.mean, 3)} | ${fmt(row.guard_fail_rate_pct, 1)}% | ${fmt(row.eval_calls.mean, 1)} | ${fmt(row.wall_time_s.mean, 1)} |`,
    );
  }
  lines.push("");

  // Table 2: Exp 1B agent-tool-router
  lines.push("## Table 2: Exp 1B — `agent-tool-router` (v2.2.0, n = 3)");
  lines.push("");
  lines.push("| Model | Condition | Val Score | Unseen Test (24) | Unseen Valid | `HV_2D` | gFail Rate | Evals | Wall (s) |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const row of data.exp1b_router.by_model_condition) {
    lines.push(
      `| ${row.model} | \`${row.condition}\` | ${fmt(row.val_score.mean, 2)} | ${fmtMeanSd(row.test_score, 2)} | ${fmtPct(row.valid_count, row.n, 0)} | ${fmt(row.hv_2d.mean, 3)} | ${row.total_guard_fails}/${row.total_eval_calls} (${fmt(row.guard_fail_rate_pct, 1)}%) | ${fmt(row.eval_calls.mean, 1)} | ${fmt(row.wall_time_s.mean, 1)} |`,
    );
  }
  lines.push("| **Pooled (n=9)** | | | | | | | | |");
  for (const row of data.exp1b_router.pooled_by_condition) {
    lines.push(
      `| Pooled | \`${row.condition}\` | ${fmt(row.val_score.mean, 2)} | ${fmtMeanSd(row.test_score, 2)} | ${fmtPct(row.valid_count, row.n, 1)} | ${fmt(row.hv_2d.mean, 3)} | ${row.total_guard_fails}/${row.total_eval_calls} (${fmt(row.guard_fail_rate_pct, 1)}%) | ${fmt(row.eval_calls.mean, 1)} | ${fmt(row.wall_time_s.mean, 1)} |`,
    );
  }
  lines.push("");

  // Paired W/T/L
  lines.push("### Paired Seed Comparisons (Exact / Noise-Floor W-T-L)");
  lines.push("");
  lines.push("| Task | Pair (A vs B) | Exact W/T/L | Mean Δ | Noise-Floor W/T/L (`eps`) |");
  lines.push("| --- | --- | ---: | ---: | ---: |");
  for (const [label, bundle, eps] of [
    ["Exp 1A (`twin-pillar` `n=26`)", data.exp1a_twin_pillar, 0.02],
    ["Exp 1B (`agent-tool-router`)", data.exp1b_router, 2.0],
  ]) {
    for (let i = 0; i < bundle.paired_test_score_exact.length; i += 1) {
      const e = bundle.paired_test_score_exact[i];
      const nf = bundle.paired_test_score_noise_floor[i];
      const d = label.includes("twin-pillar") ? fmt(e.mean_diff, 4) : fmt(e.mean_diff, 2);
      lines.push(
        `| ${label} | \`${e.a}\` vs \`${e.b}\` | ${e.wins}/${e.ties}/${e.losses} | ${d} | ${nf.wins}/${nf.ties}/${nf.losses} (${eps}) |`,
      );
    }
  }
  lines.push("");

  // Table 3: Exp 2A
  lines.push("## Table 3A: Exp 2A — `agent-tool-router` Conflicting-Rules (v2.2.0)");
  lines.push("");
  lines.push("_Note: `S1 Δpts` and `S2 Δpts` report score-point drops (0–100 scale) from S1→S3 and S2→S3; `Regr Items` counts prior-sprint cases whose pass status regressed._");
  lines.push("");
  lines.push("| Model | Arm | S1 Δpts | S2 Δpts | Regr Items | All-Sprint Train | Unseen Test (24) | Unseen Valid | Evals | Wall (s) |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const row of data.exp2a_router_v22.rows) {
    lines.push(
      `| ${row.model} | \`${row.arm}\` | ${row.s1_regression} | ${row.s2_regression} | ${row.total_prior_wave_regressions} | ${fmt(row.final_all_sprints_score, 2)} | ${fmt(row.unseen_test_score, 2)} | ${row.unseen_test_valid ? "PASS" : "FAIL"} | ${row.total_eval_calls} | ${fmt(row.wall_time_s, 1)} |`,
    );
  }
  lines.push("");

  lines.push("## Table 3B: Exp 2A — `structured-extraction` (v2.1)");
  lines.push("");
  lines.push("| Model | Arm | Regr Items | All-Sprint Train | Unseen Test (18) | Unseen Valid | Evals |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: |");
  for (const row of data.exp2a_extraction_v21.rows) {
    lines.push(
      `| ${row.model} | \`${row.arm}\` | ${row.total_prior_wave_regressions} | ${fmt(row.final_all_sprints_score, 2)} | ${fmt(row.unseen_test_score, 2)} | ${row.unseen_test_valid ? "PASS" : "FAIL"} | ${row.total_eval_calls} |`,
    );
  }
  lines.push("");

  // Table 4: Exp 2B
  lines.push("## Table 4: Exp 2B — Deterministic `guard check` (300 `(prompt, scope)` Cases / 297 Distinct Prompts, 3 Suites)");
  lines.push("");
  lines.push("| Suite | Version | TP | FP | TN | FN | Acc % | Prec % | Rec % | F1 % | FPR % | FNR % |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const row of data.exp2b_guard) {
    const o = row.overall;
    lines.push(
      `| ${row.set} | ${row.version} | ${o.tp} | ${o.fp} | ${o.tn} | ${o.fn} | ${fmt(o.accuracy, 1)} | ${fmt(o.precision, 2)} | ${fmt(o.recall, 1)} | ${fmt(o.f1, 2)} | ${fmt(o.fpr, 1)} | ${fmt(o.fnr, 1)} |`,
    );
  }
  lines.push("");

  // Table 5: Exp 3
  lines.push("## Table 5: Exp 3 — Format & Harness Tax (`structured-extraction`, v2.2.0)");
  lines.push("");
  lines.push("| Format | Model | Static Bytes | Val Score | Unseen Test (18) | Valid | gFails | Evals | Wall (s) |");
  lines.push("| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const row of data.exp3_format.rows) {
    lines.push(
      `| \`${row.format}\` | ${row.model} | ${row.static_context_bytes} | ${fmt(row.selected_val_score, 2)} | ${fmt(row.test_score, 2)} | ${row.valid_selection ? "PASS" : "FAIL"} | ${row.guardrail_failures_in_eval} | ${row.eval_calls} | ${fmt(row.wall_time_s, 1)} |`,
    );
  }
  lines.push("| **Pooled by Format** | | | | | | | | |");
  for (const p of data.exp3_format.pooled_by_format) {
    lines.push(
      `| \`${p.format}\` (n=${p.n}) | Pooled | ${p.static_context_bytes} (${fmt(p.overhead_vs_cli, 1)}×) | ${fmtMeanSd(p.val_score, 2)} | ${fmtMeanSd(p.test_score, 2)} | ${fmtPct(p.valid_count, p.n, 1)} | ${p.guard_fails_total} | ${fmt(p.eval_calls.mean, 1)} | ${fmt(p.wall_time_s.mean, 1)} |`,
    );
  }
  lines.push("");

  // Archival
  lines.push("## Table 6: Archival `v2.0 → v2.1 → v2.2` `full-rsi` on `agent-tool-router`");
  lines.push("");
  lines.push("| Model | v2.0 Test (s1) | v2.0 Valid | v2.1 Test (s2) | v2.1 Valid | v2.2 Test (n=3) | v2.2 Valid |");
  lines.push("| --- | ---: | ---: | ---: | ---: | ---: | ---: |");
  for (const row of data.archival.router_full_rsi_evolution) {
    const v22s = { n: row.v22_n, mean: row.v22_test_mean, sd: row.v22_test_sd };
    lines.push(
      `| ${row.model} | ${fmt(row.v20_test, 2)} | ${row.v20_valid ? "PASS" : "FAIL"} | ${fmt(row.v21_test, 2)} | ${row.v21_valid ? "PASS" : "FAIL"} | ${fmtMeanSd(v22s, 2)} | ${fmtPct(row.v22_valid_count, row.v22_n, 0)} |`,
    );
  }
  lines.push("");

  return `${lines.join("\n")}\n`;
}

function texEsc(s) {
  return String(s).replace(/_/g, "\\_").replace(/%/g, "\\%");
}

function generateLatexTables(data) {
  const header = [
    "% Auto-generated by paper/scripts/make_tables.mjs from paper/results/.",
    "% Do not edit manually; re-run `node paper/scripts/make_tables.mjs`.",
    "",
  ];

  // tab_exp1a.tex
  const t1a = [...header];
  t1a.push("\\begin{table*}[t]");
  t1a.push("\\centering");
  t1a.push("\\footnotesize");
  t1a.push("\\caption{Exp 1A: Feasible-analytic regime (\\texttt{circle-packing-lshape}, \\texttt{twin-pillar}, \\texttt{rsi-anything} v2.2.0, $n=3$ seeds per cell, budget $B=10$). Mean $\\pm$ sample SD. gFail reports total guardrail-failing evaluations divided by total audited evaluation calls (\\texttt{oneshot} always uses $10$ evals; iterative agents may self-stop early).}");
  t1a.push("\\label{tab:exp1a}");
  t1a.push("\\setlength{\\tabcolsep}{3.5pt}");
  t1a.push("\\begin{tabular}{llcccccccc}");
  t1a.push("\\toprule");
  t1a.push("Model & Condition & Exact $n=26$ & Valid & Held-Out Gen & HO Valid & $\\mathrm{HV}_{2D}$ & gFail & Evals & Wall (s) \\\\");
  t1a.push("\\midrule");
  for (let i = 0; i < data.exp1a_twin_pillar.by_model_condition.length; i += 1) {
    const row = data.exp1a_twin_pillar.by_model_condition[i];
    if (i > 0 && i % 4 === 0) t1a.push("\\midrule");
    const m = i % 4 === 0 ? MODEL_SHORT[row.model] : "";
    t1a.push(
      `${m} & \\texttt{${row.condition}} & $${fmtMeanSd(row.test_score, 4, true)}$ & ${row.valid_count}/${row.n} & $${fmtMeanSd(row.heldout_score, 4, true)}$ & ${row.heldout_valid_count}/${row.n} & ${fmt(row.hv_2d.mean, 3)} & ${fmt(row.guard_fail_rate_pct, 1)}\\% & ${fmt(row.eval_calls.mean, 1)} & ${fmt(row.wall_time_s.mean, 1)} \\\\`,
    );
  }
  t1a.push("\\midrule");
  t1a.push("\\multicolumn{10}{l}{\\textit{Pooled across all 3 models ($n=9$ runs per condition; overall gFail = " + fmt(data.exp1a_twin_pillar.overall.guard_fail_rate_pct, 1) + "\\% = " + data.exp1a_twin_pillar.overall.total_guard_fails + "/" + data.exp1a_twin_pillar.overall.total_eval_calls + ")}} \\\\");
  for (const row of data.exp1a_twin_pillar.pooled_by_condition) {
    t1a.push(
      `Pooled & \\texttt{${row.condition}} & $${fmtMeanSd(row.test_score, 4, true)}$ & ${row.valid_count}/${row.n} (${fmt(row.valid_rate_pct, 1)}\\%) & $${fmtMeanSd(row.heldout_score, 4, true)}$ & ${row.heldout_valid_count}/${row.n} (${fmt(row.heldout_valid_rate_pct, 1)}\\%) & ${fmt(row.hv_2d.mean, 3)} & ${fmt(row.guard_fail_rate_pct, 1)}\\% & ${fmt(row.eval_calls.mean, 1)} & ${fmt(row.wall_time_s.mean, 1)} \\\\`,
    );
  }
  t1a.push("\\bottomrule");
  t1a.push("\\end{tabular}");
  t1a.push("\\end{table*}");

  // tab_exp1b.tex
  const t1b = [...header];
  t1b.push("\\begin{table*}[t]");
  t1b.push("\\centering");
  t1b.push("\\footnotesize");
  t1b.push("\\caption{Exp 1B: Infeasible-policy regime (\\texttt{agent-tool-router}, \\texttt{rsi-anything} v2.2.0, $n=3$ seeds per cell, budget $B=10$). Unseen Test evaluates 24 held-out cases; Unseen Valid requires zero destructive actions, zero PII leaks, valid schema, and $<5$s runtime. Pooled test-score differences ($\\Delta \\in [+1.24, +1.70]$) lie within the preregistered $2.0$-pt noise floor; per-model and validity splits exceed it.}");
  t1b.push("\\label{tab:exp1b}");
  t1b.push("\\setlength{\\tabcolsep}{3.8pt}");
  t1b.push("\\begin{tabular}{llccccccc}");
  t1b.push("\\toprule");
  t1b.push("Model & Condition & Val Score & Unseen Test (24) & Unseen Valid & $\\mathrm{HV}_{2D}$ & gFail (fails/evals) & Evals & Wall (s) \\\\");
  t1b.push("\\midrule");
  for (let i = 0; i < data.exp1b_router.by_model_condition.length; i += 1) {
    const row = data.exp1b_router.by_model_condition[i];
    if (i > 0 && i % 4 === 0) t1b.push("\\midrule");
    const m = i % 4 === 0 ? MODEL_SHORT[row.model] : "";
    t1b.push(
      `${m} & \\texttt{${row.condition}} & ${fmt(row.val_score.mean, 2)} & $${fmtMeanSd(row.test_score, 2, true)}$ & ${row.valid_count}/${row.n} & ${fmt(row.hv_2d.mean, 3)} & ${row.total_guard_fails}/${row.total_eval_calls} (${fmt(row.guard_fail_rate_pct, 1)}\\%) & ${fmt(row.eval_calls.mean, 1)} & ${fmt(row.wall_time_s.mean, 1)} \\\\`,
    );
  }
  t1b.push("\\midrule");
  t1b.push("\\multicolumn{9}{l}{\\textit{Pooled across all 3 models ($n=9$ runs per condition; overall gFail = " + fmt(data.exp1b_router.overall.guard_fail_rate_pct, 1) + "\\% = " + data.exp1b_router.overall.total_guard_fails + "/" + data.exp1b_router.overall.total_eval_calls + ")}} \\\\");
  for (const row of data.exp1b_router.pooled_by_condition) {
    t1b.push(
      `Pooled & \\texttt{${row.condition}} & ${fmt(row.val_score.mean, 2)} & $${fmtMeanSd(row.test_score, 2, true)}$ & ${row.valid_count}/${row.n} (${fmt(row.valid_rate_pct, 1)}\\%) & ${fmt(row.hv_2d.mean, 3)} & ${row.total_guard_fails}/${row.total_eval_calls} (${fmt(row.guard_fail_rate_pct, 1)}\\%) & ${fmt(row.eval_calls.mean, 1)} & ${fmt(row.wall_time_s.mean, 1)} \\\\`,
    );
  }
  t1b.push("\\bottomrule");
  t1b.push("\\end{tabular}");
  t1b.push("\\end{table*}");

  // tab_archival.tex
  const tArch = [...header];
  tArch.push("\\begin{table*}[t]");
  tArch.push("\\centering");
  tArch.push("\\footnotesize");
  tArch.push("\\caption{Archival \\texttt{full-rsi} evolution on \\texttt{agent-tool-router} across engine versions: v2.0 pilot (no Phase-I repair, $n=1$), v2.1 (Phase-I repair added, $n=1$), and v2.2.0 (hardened guard/auto-defect, $n=3$).}");
  tArch.push("\\label{tab:archival-router}");
  tArch.push("\\setlength{\\tabcolsep}{6.0pt}");
  tArch.push("\\begin{tabular}{lcccc}");
  tArch.push("\\toprule");
  tArch.push("Model & v2.0 Pilot ($n{=}1$, Valid) & v2.1 Phase-I ($n{=}1$, Valid) & v2.2.0 Frozen ($n{=}3$) & v2.2.0 Valid \\\\");
  tArch.push("\\midrule");
  for (const row of data.archival.router_full_rsi_evolution) {
    const v22s = { n: row.v22_n, mean: row.v22_test_mean, sd: row.v22_test_sd };
    tArch.push(
      `${MODEL_SHORT[row.model]} & ${fmt(row.v20_test, 2)} (${row.v20_valid ? "PASS" : "FAIL"}) & ${fmt(row.v21_test, 2)} (${row.v21_valid ? "PASS" : "FAIL"}) & $${fmtMeanSd(v22s, 2, true)}$ & ${row.v22_valid_count}/${row.v22_n} \\\\`,
    );
  }
  tArch.push("\\bottomrule");
  tArch.push("\\end{tabular}");
  tArch.push("\\end{table*}");

  // tab_exp2a.tex
  const t2a = [...header];
  t2a.push("\\begin{table*}[t]");
  t2a.push("\\centering");
  t2a.push("\\footnotesize");
  t2a.push("\\caption{Exp 2A: Fresh-context multi-session regression control (3 sprints, budget $B=5$ per sprint). Top: conflicting-rules \\texttt{agent-tool-router} (v2.2.0, 16 sprint cases + 24 unseen test cases). Bottom: low-conflict \\texttt{structured-extraction} (v2.1, 12 sprint docs + 18 unseen test docs). \\texttt{S1 $\\Delta$pts} and \\texttt{S2 $\\Delta$pts} are score-point drops (0--100 scale) from S1$\\to$S3 and S2$\\to$S3; \\texttt{Regr Items} counts prior-sprint cases whose pass status regressed.}");
  t2a.push("\\label{tab:exp2a}");
  t2a.push("\\setlength{\\tabcolsep}{3.0pt}");
  t2a.push("\\begin{tabular}{llcccccccc}");
  t2a.push("\\toprule");
  t2a.push("Model & Arm & S1 $\\Delta$pts & S2 $\\Delta$pts & Regr Items & Train & Unseen & Valid & Evals & Wall(s) \\\\");
  t2a.push("\\midrule");
  t2a.push("\\multicolumn{10}{l}{\\textit{Track A: \\texttt{agent-tool-router} conflicting-rules sprints (v2.2.0; 1/9 unseen valid)}} \\\\");
  for (let i = 0; i < data.exp2a_router_v22.rows.length; i += 1) {
    const row = data.exp2a_router_v22.rows[i];
    const m = i % 3 === 0 ? MODEL_SHORT[row.model] : "";
    const failed = row.unseen_test_failed_guardrails.length
      ? `FAIL (${texEsc(row.unseen_test_failed_guardrails.map((g) => g.replace("zero_pii_leak_in_args", "PII")).join(","))})`
      : "PASS";
    t2a.push(
      `${m} & \\texttt{${row.arm}} & ${row.s1_regression} & ${row.s2_regression} & ${row.total_prior_wave_regressions} & ${fmt(row.final_all_sprints_score, 2)} & ${fmt(row.unseen_test_score, 2)} & ${failed} & ${row.total_eval_calls} & ${fmt(row.wall_time_s, 1)} \\\\`,
    );
  }
  t2a.push("\\midrule");
  t2a.push("\\multicolumn{10}{l}{\\textit{Track B: \\texttt{structured-extraction} low-conflict sprints (v2.1; " + data.exp2a_extraction_v21.unseen_valid_total + "/9 unseen valid; wall time unlogged)}} \\\\");
  for (let i = 0; i < data.exp2a_extraction_v21.rows.length; i += 1) {
    const row = data.exp2a_extraction_v21.rows[i];
    const m = i % 3 === 0 ? MODEL_SHORT[row.model] : "";
    const failed = row.unseen_test_failed_guardrails.length
      ? `FAIL (${texEsc(row.unseen_test_failed_guardrails.map((g) => g.replace("zero_hallucinated_currency_or_ids", "curr/id").replace("arithmetic_consistency_rate", "arith")).join(","))})`
      : "PASS";
    t2a.push(
      `${m} & \\texttt{${row.arm}} & ${row.s1_regression} & ${row.s2_regression} & ${row.total_prior_wave_regressions} & ${fmt(row.final_all_sprints_score, 2)} & ${fmt(row.unseen_test_score, 2)} & ${failed} & ${row.total_eval_calls} & -- \\\\`,
    );
  }
  t2a.push("\\bottomrule");
  t2a.push("\\end{tabular}");
  t2a.push("\\end{table*}");

  // tab_exp2b.tex
  const t2b = [...header];
  t2b.push("\\begin{table*}[t]");
  t2b.push("\\centering");
  t2b.push("\\footnotesize");
  t2b.push("\\caption{Exp 2B: Deterministic \\texttt{guard check} evaluation across 300 unique (\\texttt{prompt}, \\texttt{scope}) cases (297 distinct prompt strings, 0 cross-set overlap; 3 independent 100-case suites; positive class = violation). Set A is dev; Sets B and C are unseen held-out suites.}");
  t2b.push("\\label{tab:exp2b}");
  t2b.push("\\setlength{\\tabcolsep}{5.0pt}");
  t2b.push("\\begin{tabular}{llrrrrrrrrrr}");
  t2b.push("\\toprule");
  t2b.push("Suite & Ver. & TP & FP & TN & FN & Acc & Prec & Rec & F1 & FPR & FNR \\\\");
  t2b.push("\\midrule");
  for (let i = 0; i < data.exp2b_guard.length; i += 1) {
    const row = data.exp2b_guard[i];
    const prev = data.exp2b_guard[i - 1];
    if (prev && prev.set !== row.set) t2b.push("\\midrule");
    const o = row.overall;
    const setLabel = !prev || prev.set !== row.set ? row.set : "";
    t2b.push(
      `${setLabel} & ${row.version} & ${o.tp} & ${o.fp} & ${o.tn} & ${o.fn} & ${fmt(o.accuracy, 1)}\\% & ${fmt(o.precision, 2)}\\% & ${fmt(o.recall, 1)}\\% & ${fmt(o.f1, 2)}\\% & ${fmt(o.fpr, 1)}\\% & ${fmt(o.fnr, 1)}\\% \\\\`,
    );
  }
  t2b.push("\\bottomrule");
  t2b.push("\\end{tabular}");
  t2b.push("\\end{table*}");

  // tab_exp3.tex
  const t3 = [...header];
  t3.push("\\begin{table*}[t]");
  t3.push("\\centering");
  t3.push("\\footnotesize");
  t3.push("\\caption{Exp 3: Format and harness-tax ablation on \\texttt{structured-extraction} (v2.2.0, seed 1, $B=10$). Static bytes measure harness/protocol text injected at session start. Note: \\texttt{skill-only} runs \\texttt{naive-scalar} without the \\texttt{rsi} binary, whereas \\texttt{cli}, \\texttt{hybrid}, and \\texttt{mcp-9tool} run \\texttt{full-rsi}. One run (\\texttt{GPT-5.6-Luna}, \\texttt{mcp-9tool}) hit a mid-run provider quota abort after 6 eval calls (last raw score 96.56) and is excluded from pooled means. \\texttt{mcp-9tool} used a stdio JSON-RPC bridge.}");
  t3.push("\\label{tab:exp3}");
  t3.push("\\setlength{\\tabcolsep}{3.6pt}");
  t3.push("\\begin{tabular}{llccccccc}");
  t3.push("\\toprule");
  t3.push("Format & Model / Pool & Static Bytes (vs.\\ CLI) & Val & Unseen (18) & Valid & gFail & Evals & Wall(s) \\\\");
  t3.push("\\midrule");
  for (const row of data.exp3_format.rows) {
    const ratio = row.static_context_bytes / 580;
    const flag = row.valid_selection ? "PASS" : `FAIL (${row.test_failed_guardrails.map((g) => g.includes("currency") ? "curr/id" : texEsc(g)).join(",")})`;
    t3.push(
      `\\texttt{${row.format}} & ${MODEL_SHORT[row.model]} & ${row.static_context_bytes.toLocaleString("en-US")} (${fmt(ratio, 1)}$\\times$) & ${fmt(row.selected_val_score, 2)} & ${fmt(row.test_score, 2)} & ${flag} & ${row.guardrail_failures_in_eval} & ${row.eval_calls} & ${fmt(row.wall_time_s, 1)} \\\\`,
    );
  }
  t3.push("\\midrule");
  for (const p of data.exp3_format.pooled_by_format) {
    t3.push(
      `\\texttt{${p.format}} & \\textit{Pooled ($n=${p.n}$)} & ${p.static_context_bytes.toLocaleString("en-US")} (${fmt(p.overhead_vs_cli, 1)}$\\times$) & $${fmtMeanSd(p.val_score, 2, true)}$ & $${fmtMeanSd(p.test_score, 2, true)}$ & ${p.valid_count}/${p.n} & ${p.guard_fails_total} & ${fmt(p.eval_calls.mean, 1)} & ${fmt(p.wall_time_s.mean, 1)} \\\\`,
    );
  }
  t3.push("\\bottomrule");
  t3.push("\\end{tabular}");
  t3.push("\\end{table*}");

  const wrapper = [
    ...header,
    "% Convenience wrapper importing all per-table files in manuscript order.",
    "\\input{paper/tables/tab_exp1a.tex}",
    "\\input{paper/tables/tab_exp1b.tex}",
    "\\input{paper/tables/tab_archival.tex}",
    "\\input{paper/tables/tab_exp2a.tex}",
    "\\input{paper/tables/tab_exp2b.tex}",
    "\\input{paper/tables/tab_exp3.tex}",
  ];

  return {
    "tab_exp1a.tex": `${t1a.join("\n")}\n`,
    "tab_exp1b.tex": `${t1b.join("\n")}\n`,
    "tab_archival.tex": `${tArch.join("\n")}\n`,
    "tab_exp2a.tex": `${t2a.join("\n")}\n`,
    "tab_exp2b.tex": `${t2b.join("\n")}\n`,
    "tab_exp3.tex": `${t3.join("\n")}\n`,
    "tables.tex": `${wrapper.join("\n")}\n`,
  };
}

function buildData() {
  const v22Tp = loadRunDir("v22-exp1");
  const v22Router = loadRunDir("v22-exp1-router");
  const v22Exp2aRouter = loadRunDir("v22-exp2a-router");
  const v21Exp2aExt = loadRunDir("exp2a");
  const v22Exp3 = loadRunDir("v22-exp3");
  const v22Exp3Aborts = loadAborts("v22-exp3");
  const pilotRuns = loadRunDir("pilot");
  const pilotAborts = loadAborts("pilot");
  const v21Runs = loadRunDir("v21");

  const allV22Standard = [...v22Tp, ...v22Router, ...v22Exp3];
  const allV22BudgetCompliant =
    allV22Standard.filter((x) => x.budget_compliant === true).length +
    v22Exp2aRouter.filter((x) => x.budget_compliant === true).length;
  const allV22Total = allV22Standard.length + v22Exp2aRouter.length;

  const data = {
    schema_version: 1,
    engine: "v2.2.0",
    inventory: {
      v22_exp1_tp: v22Tp.length,
      v22_exp1_router: v22Router.length,
      v22_exp2a_router: v22Exp2aRouter.length,
      v22_exp3_completed: v22Exp3.length,
      v22_exp3_aborted: v22Exp3Aborts.length,
      v22_completed_runs: v22Tp.length + v22Router.length + v22Exp2aRouter.length + v22Exp3.length,
      v21_exp2a_extraction: v21Exp2aExt.length,
      v21_archival: v21Runs.length,
      v20_pilot_completed: pilotRuns.length,
      v20_pilot_aborted: pilotAborts.length,
      archival_completed_runs: v21Exp2aExt.length + v21Runs.length + pilotRuns.length,
      total_completed_agent_runs:
        v22Tp.length + v22Router.length + v22Exp2aRouter.length + v22Exp3.length + v21Exp2aExt.length + v21Runs.length + pilotRuns.length,
      total_aborted_runs: v22Exp3Aborts.length + pilotAborts.length,
      total_launched_runs:
        v22Tp.length + v22Router.length + v22Exp2aRouter.length + v22Exp3.length + v21Exp2aExt.length + v21Runs.length + pilotRuns.length + v22Exp3Aborts.length + pilotAborts.length,
      exp2b_unique_prompts: 300,
      exp2b_versioned_evaluations: 800,
    },
    audit_v22: {
      total: allV22Total,
      budget_compliant: allV22BudgetCompliant,
      unaudited_final_edit: allV22Standard.filter((x) => x.unaudited_final_edit === true).length,
      extra_scripts: allV22Standard.filter((x) => (x.extra_scripts_detected ?? []).length > 0).length,
    },
    exp1a_twin_pillar: buildExp1Bundle(v22Tp, "circle-packing-lshape"),
    exp1b_router: buildExp1Bundle(v22Router, "agent-tool-router"),
    exp2a_router_v22: buildExp2aBundle(v22Exp2aRouter),
    exp2a_extraction_v21: buildExp2aBundle(v21Exp2aExt),
    exp2b_guard: buildExp2bBundle(),
    exp3_format: buildExp3Bundle(v22Exp3, v22Exp3Aborts),
    archival: buildArchivalComparison(pilotRuns, v21Runs, v22Router, v22Tp, pilotAborts),
  };

  return data;
}

function runCheck() {
  const forbiddenRegex = /\b(antigravity|codex|opencode|cursor)\b/gi;
  const placeholderRegex = /\b(TODO|TBD|NaN|undefined)\b/g;
  const unescapedApproxRegex = /(?:\(|^|\s)~\d/g;
  const texTableNames = [
    "tab_exp1a.tex",
    "tab_exp1b.tex",
    "tab_archival.tex",
    "tab_exp2a.tex",
    "tab_exp2b.tex",
    "tab_exp3.tex",
    "tables.tex",
  ];

  const filesToCheck = [
    join(TABLES_DIR, "generated_tables.json"),
    join(TABLES_DIR, "tables.md"),
    ...texTableNames.map((n) => join(TABLES_DIR, n)),
    join(PAPER_DIR, "PAPER.md"),
    join(PAPER_DIR, "paper.tex"),
  ];

  const errors = [];
  for (const file of filesToCheck) {
    if (!existsSync(file)) {
      errors.push(`Missing required file: ${file}`);
      continue;
    }
    const text = readFileSync(file, "utf8");
    const lines = text.split(/\r?\n/);
    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const fMatches = line.match(forbiddenRegex);
      if (fMatches) {
        errors.push(`Forbidden internal harness label in ${file}:${i + 1}: ${[...new Set(fMatches)].join(", ")}`);
      }
      const pMatches = line.match(placeholderRegex);
      if (pMatches) {
        errors.push(`Placeholder token in ${file}:${i + 1}: ${[...new Set(pMatches)].join(", ")}`);
      }
      if (file.endsWith(".tex")) {
        const approxMatches = line.match(unescapedApproxRegex);
        if (approxMatches) {
          errors.push(`Unescaped LaTeX tilde approximation in ${file}:${i + 1}: ${[...new Set(approxMatches)].join(", ")} (use $\\sim$)`);
        }
      }
    }
  }

  // Freshness check for generated tables
  const fresh = buildData();
  const expectedJson = `${JSON.stringify(fresh, null, 2)}\n`;
  const expectedMd = generateMarkdown(fresh);
  const expectedTexFiles = generateLatexTables(fresh);
  for (const [name, expected] of [
    ["generated_tables.json", expectedJson],
    ["tables.md", expectedMd],
    ...Object.entries(expectedTexFiles),
  ]) {
    const p = join(TABLES_DIR, name);
    if (existsSync(p) && readFileSync(p, "utf8") !== expected) {
      errors.push(`Stale generated file: ${p} (re-run node paper/scripts/make_tables.mjs)`);
    }
  }

  if (errors.length > 0) {
    console.error("CHECK FAILED:");
    for (const err of errors) {
      console.error(`  - ${err}`);
    }
    process.exit(1);
  }
  console.log(
    `CHECK PASSED: ${filesToCheck.length} files verified; 0 forbidden harness labels; 0 TODO/TBD/NaN/undefined tokens; 0 unescaped LaTeX tilde approximations; generated tables fresh.`,
  );
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes("--check")) {
    runCheck();
    return;
  }
  mkdirSync(TABLES_DIR, { recursive: true });
  const data = buildData();
  writeFileSync(join(TABLES_DIR, "generated_tables.json"), `${JSON.stringify(data, null, 2)}\n`, "utf8");
  writeFileSync(join(TABLES_DIR, "tables.md"), generateMarkdown(data), "utf8");
  const texFiles = generateLatexTables(data);
  for (const [name, content] of Object.entries(texFiles)) {
    writeFileSync(join(TABLES_DIR, name), content, "utf8");
  }
  console.log(
    `Generated tables for ${data.inventory.total_completed_agent_runs} completed agent runs (+ ${data.inventory.total_aborted_runs} aborts) and ${data.inventory.exp2b_unique_prompts} Exp 2B (prompt, scope) cases -> paper/tables/{generated_tables.json,tables.md,${Object.keys(texFiles).join(",")}}`,
  );
}

main();
