#!/usr/bin/env node
/**
 * Aggregates standardized paper run JSON records from paper/results/runs/*.json
 * into Markdown and LaTeX (booktabs) summary tables grouped by:
 *   1. (task, model, condition)
 *   2. (task, harness, format)
 *
 * Zero external dependencies (Node >= 20).
 *
 * Usage:
 *   node paper/harness/aggregate.mjs [--dir <dir> | --runs-dir paper/results/runs] [--format both|markdown|latex|json] [--out <file>]
 */

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "../..");
const DEFAULT_RUNS_DIR = join(REPO_ROOT, "paper", "results", "runs");

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const t = argv[i];
    if (t.startsWith("--")) {
      const k = t.slice(2);
      const next = argv[i + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[k] = next;
        i += 1;
      } else {
        flags[k] = true;
      }
    }
  }
  return flags;
}

function stats(values) {
  const clean = values.filter((v) => typeof v === "number" && Number.isFinite(v));
  if (!clean.length) return { n: 0, mean: null, std: null };
  const m = clean.reduce((a, b) => a + b, 0) / clean.length;
  if (clean.length === 1) return { n: 1, mean: m, std: 0 };
  const variance = clean.reduce((s, v) => s + (v - m) ** 2, 0) / (clean.length - 1);
  return { n: clean.length, mean: m, std: Math.sqrt(variance) };
}

function fmtMeanStd(s, digits = 2, suffix = "") {
  if (s.mean === null) return "n/a";
  return `${s.mean.toFixed(digits)} ± ${s.std.toFixed(digits)}${suffix}`;
}

function fmtMeanStdTex(s, digits = 2, suffix = "") {
  if (s.mean === null) return "n/a";
  return `$${s.mean.toFixed(digits)} \\pm ${s.std.toFixed(digits)}${suffix}$`;
}

function texEscape(str) {
  return String(str).replace(/([_%&#$])/g, "\\$1");
}

function loadRuns(runsDir) {
  if (!existsSync(runsDir)) return [];
  const files = readdirSync(runsDir)
    .filter((f) => f.endsWith(".json"))
    .sort();
  return files.map((f) => {
    const data = JSON.parse(readFileSync(join(runsDir, f), "utf8"));
    return { __file: f, ...data };
  });
}

function groupRuns(runs, keyFields) {
  const map = new Map();
  for (const r of runs) {
    const keyParts = keyFields.map((k) => String(r[k] ?? "default"));
    const key = keyParts.join("\u0000");
    if (!map.has(key)) {
      const labels = {};
      for (const k of keyFields) labels[k] = String(r[k] ?? "default");
      map.set(key, { labels, runs: [] });
    }
    map.get(key).runs.push(r);
  }

  const rows = [];
  for (const { labels, runs: g } of map.values()) {
    const validCount = g.filter((r) => r.valid_selection === true).length;
    const budgetOkCount = g.filter((r) => r.budget_compliant !== false).length;
    const scorePer1k = g
      .filter((r) => typeof r.test_score === "number" && typeof r.tokens === "number" && r.tokens > 0)
      .map((r) => (r.test_score / r.tokens) * 1000);
    rows.push({
      ...labels,
      n: g.length,
      test_score: stats(g.map((r) => r.test_score)),
      pareto_hv: stats(g.map((r) => r.pareto_hypervolume_2d)),
      valid_rate_pct: Number(((validCount / g.length) * 100).toFixed(1)),
      budget_ok_pct: Number(((budgetOkCount / g.length) * 100).toFixed(1)),
      eval_calls: stats(g.map((r) => r.eval_calls)),
      tokens: stats(g.map((r) => r.tokens)),
      cost_usd: stats(g.map((r) => r.cost_usd)),
      score_per_1k_tokens: stats(scorePer1k),
    });
  }

  rows.sort((a, b) => {
    for (const k of keyFields) {
      const cmp = String(a[k]).localeCompare(String(b[k]));
      if (cmp !== 0) return cmp;
    }
    return 0;
  });
  return rows;
}

function renderMarkdownTable(title, keyCols, rows) {
  const lines = [`## ${title}`, ""];
  if (!rows.length) {
    lines.push("_No run records found._", "");
    return lines.join("\n");
  }
  const headers = [
    ...keyCols,
    "n",
    "test_score",
    "valid%",
    "HV_2D",
    "evals",
    "tokens",
    "cost_usd",
    "score/1k_tok",
  ];
  lines.push(`| ${headers.join(" | ")} |`);
  lines.push(`| ${headers.map((h, i) => (i < keyCols.length ? "---" : "---:")).join(" | ")} |`);
  for (const r of rows) {
    const vals = [
      ...keyCols.map((k) => r[k]),
      String(r.n),
      fmtMeanStd(r.test_score, 2),
      `${r.valid_rate_pct.toFixed(1)}%`,
      fmtMeanStd(r.pareto_hv, 3),
      fmtMeanStd(r.eval_calls, 1),
      r.tokens.mean === null ? "n/a" : fmtMeanStd(r.tokens, 0),
      r.cost_usd.mean === null ? "n/a" : `$${r.cost_usd.mean.toFixed(3)}±${r.cost_usd.std.toFixed(3)}`,
      fmtMeanStd(r.score_per_1k_tokens, 2),
    ];
    lines.push(`| ${vals.join(" | ")} |`);
  }
  lines.push("");
  return lines.join("\n");
}

function renderLatexTable(caption, label, keyCols, rows) {
  const colSpec = `${"l".repeat(keyCols.length)}rrrrrrrr`;
  const lines = [
    "\\begin{table}[t]",
    "\\centering",
    `\\caption{${texEscape(caption)}}`,
    `\\label{${label}}`,
    `\\begin{tabular}{${colSpec}}`,
    "\\toprule",
    `${[...keyCols.map(texEscape), "$n$", "Test Score", "Valid\\%", "HV$_{2\\mathrm{D}}$", "Evals", "Tokens", "Cost (\\$)", "Score/1k"].join(" & ")} \\\\`,
    "\\midrule",
  ];
  if (!rows.length) {
    lines.push(`\\multicolumn{${keyCols.length + 8}}{c}{No run records found.} \\\\`);
  } else {
    for (const r of rows) {
      const vals = [
        ...keyCols.map((k) => texEscape(r[k])),
        String(r.n),
        fmtMeanStdTex(r.test_score, 2),
        `${r.valid_rate_pct.toFixed(1)}\\%`,
        fmtMeanStdTex(r.pareto_hv, 3),
        fmtMeanStdTex(r.eval_calls, 1),
        r.tokens.mean === null ? "n/a" : fmtMeanStdTex(r.tokens, 0),
        r.cost_usd.mean === null ? "n/a" : fmtMeanStdTex(r.cost_usd, 3),
        fmtMeanStdTex(r.score_per_1k_tokens, 2),
      ];
      lines.push(`${vals.join(" & ")} \\\\`);
    }
  }
  lines.push("\\bottomrule", "\\end{tabular}", "\\end{table}", "");
  return lines.join("\n");
}

function main() {
  const flags = parseArgs(process.argv.slice(2));
  const dirFlag = flags.dir ?? flags["runs-dir"];
  const runsDir = dirFlag ? resolve(String(dirFlag)) : DEFAULT_RUNS_DIR;
  const format = String(flags.format ?? "both");
  const outPath = flags.out ? resolve(String(flags.out)) : null;

  const runs = loadRuns(runsDir);
  const byCondition = groupRuns(runs, ["task", "model", "condition"]);
  const byHarness = groupRuns(runs, ["task", "harness", "format"]);

  let output = "";
  if (format === "json") {
    output = `${JSON.stringify({ runsCount: runs.length, runsDir, byCondition, byHarness }, null, 2)}\n`;
  } else {
    const sections = [`# Paper Runs Summary (${runs.length} run records)`, ""];
    if (format === "markdown" || format === "both") {
      sections.push(renderMarkdownTable("Grouped by (task, model, condition)", ["task", "model", "condition"], byCondition));
      sections.push(renderMarkdownTable("Grouped by (task, harness, format)", ["task", "harness", "format"], byHarness));
    }
    if (format === "latex" || format === "both") {
      if (format === "both") sections.push("## LaTeX Tables (booktabs)", "");
      sections.push("```latex");
      sections.push(renderLatexTable("Core ablation grouped by (task, model, condition).", "tab:by-condition", ["task", "model", "condition"], byCondition).trimEnd());
      sections.push("");
      sections.push(renderLatexTable("Harness and format tax grouped by (task, harness, format).", "tab:by-harness", ["task", "harness", "format"], byHarness).trimEnd());
      sections.push("```", "");
    }
    output = sections.join("\n");
  }

  if (outPath) {
    mkdirSync(dirname(outPath), { recursive: true });
    writeFileSync(outPath, output, "utf8");
  }
  process.stdout.write(output);
}

main();
