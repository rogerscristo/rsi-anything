import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { DEFAULT_EXTRACTOR_CONFIG, parseInvoiceText } from "./extractor.mjs";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? resolve(process.env.RSI_WORKSPACE, "..")
  : EXAMPLE_DIR;

function loadJson(path, fallback) {
  if (!path || !existsSync(path)) return fallback;
  return JSON.parse(readFileSync(path, "utf8"));
}

const rawEnvelope = loadJson(process.env.RSI_CANDIDATE_CONFIG, {});
const rawCfg = rawEnvelope.params ?? rawEnvelope;
const iteration = Number(rawEnvelope.iteration ?? process.env.RSI_ITERATION ?? 0);

const cfg = {
  parseEuropeanDecimals: Boolean(
    rawCfg.parseEuropeanDecimals ?? DEFAULT_EXTRACTOR_CONFIG.parseEuropeanDecimals,
  ),
  mergeWrappedLines: Boolean(
    rawCfg.mergeWrappedLines ?? DEFAULT_EXTRACTOR_CONFIG.mergeWrappedLines,
  ),
  handleNegativeCredits: Boolean(
    rawCfg.handleNegativeCredits ?? DEFAULT_EXTRACTOR_CONFIG.handleNegativeCredits,
  ),
  strictTotalCheck: Boolean(
    rawCfg.strictTotalCheck ?? DEFAULT_EXTRACTOR_CONFIG.strictTotalCheck,
  ),
  dropTaxLineShortcut: Boolean(
    rawCfg.dropTaxLineShortcut ?? DEFAULT_EXTRACTOR_CONFIG.dropTaxLineShortcut,
  ),
};

const goldPath = existsSync(join(WORK_ROOT, "gold.json"))
  ? join(WORK_ROOT, "gold.json")
  : join(EXAMPLE_DIR, "gold.json");
const gold = loadJson(goldPath, { invoices: [] });

const FIELD_KEYS = [
  "vendor",
  "invoiceNumber",
  "currency",
  "subtotal",
  "tax",
  "total",
  "lineItemCount",
];

function fieldMatches(key, actual, expected) {
  if (typeof expected === "number") {
    return typeof actual === "number" && Number.isFinite(actual) && Math.abs(actual - expected) <= 0.01;
  }
  return String(actual ?? "").trim() === String(expected ?? "").trim();
}

const extracted = [];
let matchedFields = 0;
let totalFields = 0;
let mathMismatchCount = 0;
let exactInvoices = 0;
let lineSumExactCount = 0;
let usMatchedFields = 0;
let usTotalFields = 0;

const euFailIds = [];
const wrappedFailIds = [];
const creditFailIds = [];
const mathFailIds = [];

for (const expected of gold.invoices) {
  const invoicePath = existsSync(join(WORK_ROOT, expected.file))
    ? join(WORK_ROOT, expected.file)
    : join(EXAMPLE_DIR, expected.file);
  const text = readFileSync(invoicePath, "utf8");
  const parsed = parseInvoiceText(text, cfg);

  const mismatchedFields = [];
  for (const key of FIELD_KEYS) {
    totalFields += 1;
    const ok = fieldMatches(key, parsed[key], expected[key]);
    if (ok) {
      matchedFields += 1;
    } else {
      mismatchedFields.push({ key, actual: parsed[key], expected: expected[key] });
    }
    if (expected.id === "inv_01" || expected.id === "inv_02") {
      usTotalFields += 1;
      if (ok) usMatchedFields += 1;
    }
  }

  const lineSumOk = Math.abs((parsed.computedLineSum ?? NaN) - expected.subtotal) <= 0.01;
  if (lineSumOk) lineSumExactCount += 1;

  if (!parsed.mathReconciled) {
    mathMismatchCount += 1;
    mathFailIds.push(expected.id);
  }
  if (mismatchedFields.length === 0 && parsed.mathReconciled && lineSumOk) {
    exactInvoices += 1;
  }

  if (expected.locale === "EU" && mismatchedFields.length > 0) {
    euFailIds.push(expected.id);
  }
  if (mismatchedFields.some((f) => f.key === "lineItemCount")) {
    wrappedFailIds.push(expected.id);
  }
  if (!lineSumOk && (expected.id === "inv_05" || expected.id === "inv_06")) {
    creditFailIds.push(expected.id);
  }

  extracted.push({
    id: expected.id,
    file: expected.file,
    locale: expected.locale,
    extracted: parsed,
    expected,
    mismatchedFields,
    lineSumExact: lineSumOk,
    exactMatch: mismatchedFields.length === 0 && parsed.mathReconciled && lineSumOk,
  });
}

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
const outPath = join(outDir, "extracted_invoices.json");
writeFileSync(
  outPath,
  `${JSON.stringify(
    {
      iteration,
      config: cfg,
      summary: {
        totalInvoices: gold.invoices.length,
        exactInvoices,
        matchedFields,
        totalFields,
        mathMismatchCount,
        lineSumExactCount,
        usMatchedFields,
        usTotalFields,
      },
      invoices: extracted,
    },
    null,
    2,
  )}\n`,
  "utf8",
);

const fieldAccuracy = totalFields ? (matchedFields / totalFields) * 100 : 0;
const lineSumAccuracy = gold.invoices.length
  ? (lineSumExactCount / gold.invoices.length) * 100
  : 0;
const reconciliationRate = gold.invoices.length
  ? ((gold.invoices.length - mathMismatchCount) / gold.invoices.length) * 100
  : 0;
const usLocaleExact = usTotalFields > 0 && usMatchedFields === usTotalFields;

const metrics = {
  field_accuracy: Number(fieldAccuracy.toFixed(2)),
  line_sum_accuracy: Number(lineSumAccuracy.toFixed(2)),
  reconciliation_rate: Number(reconciliationRate.toFixed(2)),
  exact_invoices: exactInvoices,
  math_mismatches: mathMismatchCount,
};

const compositeScore = Number(
  (
    metrics.field_accuracy * 0.5 +
    metrics.line_sum_accuracy * 0.25 +
    metrics.reconciliation_rate * 0.25
  ).toFixed(2),
);

const guardrails = [
  {
    name: "math_reconciliation_exact",
    passed: mathMismatchCount === 0,
    nonCircular: true,
    value: mathMismatchCount,
    threshold: "== 0",
    detail:
      mathMismatchCount === 0
        ? "All 6 invoices satisfy |(subtotal + tax) - total| <= 0.01"
        : `Math mismatch on: ${mathFailIds.join(", ")}`,
  },
  {
    name: "us_locale_no_regression",
    passed: usLocaleExact,
    nonCircular: true,
    value: `${usMatchedFields}/${usTotalFields}`,
    threshold: `${usTotalFields}/${usTotalFields}`,
    detail: usLocaleExact
      ? "US invoices inv_01 and inv_02 remain 100% exact"
      : "Regression detected on US invoices inv_01/inv_02",
  },
];

const bottlenecks = [];
if (mathMismatchCount > 0) {
  bottlenecks.push({
    name: "math_reconciliation",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    impact: Number((100 - metrics.reconciliation_rate).toFixed(2)),
    faultUnits: mathFailIds,
    diagnosis: cfg.dropTaxLineShortcut
      ? "dropTaxLineShortcut zeroed out tax lines, breaking (subtotal + tax) == total."
      : `Invoice arithmetic failed reconciliation on ${mathFailIds.join(", ")}.`,
    prescription:
      "Disable dropTaxLineShortcut and enable parseEuropeanDecimals for EU comma-decimal amounts.",
  });
}
if (euFailIds.length > 0 && !cfg.parseEuropeanDecimals) {
  bottlenecks.push({
    name: "european_decimal_parsing",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    impact: Number((euFailIds.length / gold.invoices.length * 100).toFixed(2)),
    faultUnits: euFailIds,
    diagnosis: `EU comma-decimal currency values misparsed on ${euFailIds.join(", ")}.`,
    prescription: "Enable parseEuropeanDecimals=true while keeping US decimals exact.",
  });
}
if (wrappedFailIds.length > 0 && !cfg.mergeWrappedLines) {
  bottlenecks.push({
    name: "wrapped_line_descriptions",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    impact: Number((wrappedFailIds.length / gold.invoices.length * 100).toFixed(2)),
    faultUnits: wrappedFailIds,
    diagnosis: `Multi-line wrapped descriptions dropped item rows on ${wrappedFailIds.join(", ")}.`,
    prescription: "Enable mergeWrappedLines=true to join indented continuation lines.",
  });
}
if (creditFailIds.length > 0 && !cfg.handleNegativeCredits) {
  bottlenecks.push({
    name: "negative_credit_sign",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    impact: Number((creditFailIds.length / gold.invoices.length * 100).toFixed(2)),
    faultUnits: creditFailIds,
    diagnosis: `Negative discount/credit lines lost minus sign on ${creditFailIds.join(", ")}.`,
    prescription: "Enable handleNegativeCredits=true and strictTotalCheck=true.",
  });
}

const report = {
  compositeScore,
  metrics,
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `${exactInvoices}/${gold.invoices.length} invoices exact (${matchedFields}/${totalFields} fields), ${mathMismatchCount} math mismatches`,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
