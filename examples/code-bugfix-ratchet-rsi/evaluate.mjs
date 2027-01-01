import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { parseCsv } from "./parser.mjs";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE ? dirname(process.env.RSI_WORKSPACE) : EXAMPLE_DIR;

const DEFAULTS = {
  handleEscapedQuotes: false,
  handleMultilineQuotedFields: false,
  enforceColumnCount: false,
  trimUnquotedOnly: false,
};

function loadJson(filePath, fallback) {
  if (!filePath || !existsSync(filePath)) return fallback;
  return JSON.parse(readFileSync(filePath, "utf8"));
}

const rawEnvelope = loadJson(process.env.RSI_CANDIDATE_CONFIG, {});
const rawCfg = rawEnvelope.params ?? rawEnvelope;
const cfg = {
  handleEscapedQuotes: Boolean(rawCfg.handleEscapedQuotes ?? DEFAULTS.handleEscapedQuotes),
  handleMultilineQuotedFields: Boolean(
    rawCfg.handleMultilineQuotedFields ?? DEFAULTS.handleMultilineQuotedFields,
  ),
  enforceColumnCount: Boolean(rawCfg.enforceColumnCount ?? DEFAULTS.enforceColumnCount),
  trimUnquotedOnly: Boolean(rawCfg.trimUnquotedOnly ?? DEFAULTS.trimUnquotedOnly),
};

const fixturesPath = existsSync(join(WORK_ROOT, "fixtures", "cases.json"))
  ? join(WORK_ROOT, "fixtures", "cases.json")
  : join(EXAMPLE_DIR, "fixtures", "cases.json");
const fixtureData = loadJson(fixturesPath, { cases: [] });
const cases = fixtureData.cases ?? [];

let passedCount = 0;
let basicTotal = 0;
let basicPassed = 0;
let strictValidationPassed = true;
const faultUnits = [];
const results = [];

for (const tc of cases) {
  if (tc.suite === "basic") basicTotal += 1;

  let passed = false;
  let actual = null;
  let errorDetail = null;

  try {
    actual = parseCsv(tc.input, cfg);
    if (tc.expectedError) {
      passed = false;
      errorDetail = `Expected error ${tc.expectedError.code}, but parser returned ${JSON.stringify(actual)}.`;
    } else {
      passed = JSON.stringify(actual) === JSON.stringify(tc.expected);
      if (!passed) {
        errorDetail = `expected=${JSON.stringify(tc.expected)} actual=${JSON.stringify(actual)}`;
      }
    }
  } catch (err) {
    if (tc.expectedError) {
      passed =
        err?.code === tc.expectedError.code &&
        err?.row === tc.expectedError.row &&
        err?.expected === tc.expectedError.expected &&
        err?.actual === tc.expectedError.actual;
      if (!passed) {
        errorDetail = `Unexpected error: code=${err?.code} row=${err?.row} expected=${err?.expected} actual=${err?.actual}`;
      }
    } else {
      passed = false;
      errorDetail = `Threw unexpected error: ${err?.message ?? String(err)}`;
    }
    actual = { error: err?.code ?? err?.name ?? "ERROR", message: err?.message ?? String(err) };
  }

  if (tc.id === "case_10") {
    strictValidationPassed = passed;
  }
  if (tc.suite === "basic" && passed) basicPassed += 1;
  if (passed) passedCount += 1;
  else faultUnits.push(tc.id);

  results.push({
    id: tc.id,
    name: tc.name,
    suite: tc.suite,
    passed,
    diff: errorDetail,
    actual,
  });
}

const passRatePct = cases.length ? (passedCount / cases.length) * 100 : 0;
const basicPassRatePct = basicTotal ? (basicPassed / basicTotal) * 100 : 100;
const compositeScore = Number(passRatePct.toFixed(2));

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "test_report.json");
writeFileSync(
  outPath,
  `${JSON.stringify(
    {
      suite: fixtureData.suite,
      flags: cfg,
      summary: {
        totalCases: cases.length,
        passedCases: passedCount,
        failedCases: cases.length - passedCount,
        basicPassed,
        basicTotal,
        strictValidationPassed,
        faultUnits,
      },
      results,
    },
    null,
    2,
  )}\n`,
  "utf8",
);

const guardrails = [
  {
    name: "basic_suite_no_regression",
    passed: basicPassed === basicTotal,
    nonCircular: true,
    measured: `${basicPassed}/${basicTotal}`,
    threshold: `== ${basicTotal}/${basicTotal}`,
  },
  {
    name: "strict_column_validation",
    passed: strictValidationPassed,
    nonCircular: true,
    measured: strictValidationPassed,
    threshold: "== true",
  },
];

const bottlenecks = [];
if (faultUnits.length > 0) {
  bottlenecks.push({
    metric: "pass_rate_pct",
    loopType: "INNER_LOOP_TUNABLE",
    severity: strictValidationPassed ? "high" : "critical",
    headroom: Number((100 - passRatePct).toFixed(2)),
    diagnosis: `CSV parser failed ${faultUnits.length}/${cases.length} fixture(s): ${faultUnits.join(", ")}.`,
    prescription:
      "Enable handleEscapedQuotes, handleMultilineQuotedFields, enforceColumnCount, and trimUnquotedOnly.",
    faultUnits,
  });
}

const report = {
  compositeScore,
  metrics: {
    pass_rate_pct: Number(passRatePct.toFixed(2)),
    basic_pass_rate_pct: Number(basicPassRatePct.toFixed(2)),
    passed_cases: passedCount,
    failed_cases: cases.length - passedCount,
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `${passedCount}/${cases.length} CSV fixtures passed (basic ${basicPassed}/${basicTotal}, strict_column_validation=${strictValidationPassed}).`,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
