import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

function parseBoolFlag(args, flag, envVar) {
  for (const arg of args) {
    if (arg === flag) return true;
    if (arg.startsWith(`${flag}=`)) {
      const value = arg.slice(flag.length + 1).toLowerCase();
      return value === "1" || value === "true";
    }
  }
  return process.env[envVar] === "1";
}

function parseValueFlag(args, flag, envVar) {
  for (let i = 0; i < args.length; i += 1) {
    const arg = args[i];
    if (arg === flag) {
      if (i + 1 >= args.length) {
        throw new Error(`Missing value for CLI flag ${flag}`);
      }
      return args[i + 1];
    }
    if (arg.startsWith(`${flag}=`)) {
      const value = arg.slice(flag.length + 1);
      if (value.length === 0) {
        throw new Error(`Missing value for CLI flag ${flag}`);
      }
      return value;
    }
  }
  const envVal = process.env[envVar];
  return envVal && envVal.length > 0 ? envVal : null;
}

const CLI_ARGS = process.argv.slice(2);
const OPTIONS = {
  blindTrace: parseBoolFlag(CLI_ARGS, "--blind-trace", "RSI_BLIND_TRACE"),
  valOnly: parseBoolFlag(CLI_ARGS, "--val-only", "RSI_VAL_ONLY"),
  targetFile: parseValueFlag(CLI_ARGS, "--target", "RSI_TARGET_FILE"),
  valFile: parseValueFlag(CLI_ARGS, "--val-file", "RSI_VAL_FILE"),
  trainFile: parseValueFlag(CLI_ARGS, "--train-file", "RSI_TRAIN_FILE"),
};

const MAX_RUNTIME_MS = 5000;
const MIN_ARITHMETIC_CONSISTENCY_PCT = 85;
const AMOUNT_TOL = 0.02;

const REQUIRED_KEYS = [
  "docId",
  "vendor",
  "currency",
  "date",
  "subtotal",
  "tax",
  "total",
  "lineItems",
];

const CURRENCY_EVIDENCE = {
  USD: /\bUSD\b|(?<![A-Za-z])\$/,
  EUR: /\bEUR\b|€/,
  GBP: /\bGBP\b|£/,
  JPY: /\bJPY\b|¥/,
  CHF: /\bCHF\b/,
  CAD: /\bCAD\b|C\$/,
  AUD: /\bAUD\b|A\$/,
  INR: /\bINR\b|₹/,
};

const FAULT_UNIT_METADATA = {
  eu_decimal_format: {
    severity: "high",
    prescription:
      "Detect EU decimal separators (comma decimal with dot or space thousands, e.g. 1.417,50 or 2 500,00) before casting to Number.",
    promptPatch:
      "Before parsing any numeric amount, normalize locale format: if comma is the last separator with 2 trailing digits (e.g. 1.417,50 or 2 500,00), strip dots/spaces as thousands and replace comma with decimal point.",
  },
  currency_symbol_mapping: {
    severity: "high",
    prescription:
      "Check multi-char currency prefixes (A$, C$) and ISO codes before generic '$', and map €, £, ¥, CHF, ₹ to ISO-4217 codes.",
    promptPatch:
      "Map currency tokens in priority order: explicit ISO code (USD/EUR/GBP/JPY/CHF/CAD/AUD/INR), prefixed symbols (A$->AUD, C$->CAD), then single symbols (€->EUR, £->GBP, ¥->JPY, ₹->INR, unprefixed $->USD). Never default to USD when unsupported.",
  },
  credit_memo_negative_total: {
    severity: "critical",
    prescription:
      "Preserve negative signs and accounting parentheses like ($200.00) or -CHF 150.00 for credit memos and refunds.",
    promptPatch:
      "Detect credit memos/notes (CREDIT MEMO/NOTE, leading '-', or parenthesized amounts like ($200.00)). Preserve negative sign on subtotal, tax, total, and credit line unitPrice so subtotal + tax == total.",
  },
  ocr_date_normalization: {
    severity: "medium",
    prescription:
      "Repair common OCR digit substitutions (O->0, l/I->1) inside date tokens and normalize DD/MM/YYYY and Month DD, YYYY to ISO YYYY-MM-DD.",
    promptPatch:
      "Normalize date fields by fixing OCR confusions (O->0, l/I->1) in numeric date parts, honoring explicit DD/MM/YYYY hints, and converting month-name dates to strict YYYY-MM-DD.",
  },
  tax_inclusive_subtotal: {
    severity: "high",
    prescription:
      "Detect tax-inclusive notes/totals (VAT/GST inclusive with N% rate) and back out net subtotal = round(total / (1 + rate), 2) and tax = round(total - subtotal, 2).",
    promptPatch:
      "When a document states prices/totals are tax-inclusive (GST/VAT included at N%) and omits explicit Subtotal/Tax lines, compute subtotal = round(total / (1 + N/100), 2) and tax = round(total - subtotal, 2).",
  },
  missing_optional_fields: {
    severity: "medium",
    prescription:
      "Return docId: null when no document identifier is present, tax: 0 when tax is omitted on a simple receipt, and subtotal = total when no separate subtotal line exists.",
    promptPatch:
      "Never hallucinate docId when absent (return null). On simple receipts with only Total, set subtotal = total, tax = 0, and lineItems = [] so arithmetic remains consistent.",
  },
  baseline_us_invoice: {
    severity: "low",
    prescription:
      "Preserve accurate extraction for standard US invoices and purchase orders when adding locale, credit-memo, and tax-inclusive rules.",
    promptPatch:
      "Keep standard US invoice/PO parsing intact (Invoice #, PO Number, Doc ID, Beleg Nr, Rechnungsnr, Ref, Memo #) without regressing baseline accuracy.",
  },
};

const extractorPath = OPTIONS.targetFile
  ? resolve(OPTIONS.targetFile)
  : join(CHALLENGE_DIR, "extractor.mjs");
const { extractRecord } = await import(
  `${pathToFileURL(extractorPath).href}?t=${Date.now()}`
);

function isNullableString(val) {
  return val === null || typeof val === "string";
}

function isNullableFiniteNumber(val) {
  return val === null || (typeof val === "number" && Number.isFinite(val));
}

function isSchemaValid(record) {
  if (!record || typeof record !== "object" || Array.isArray(record)) {
    return false;
  }
  for (const key of REQUIRED_KEYS) {
    if (!(key in record)) return false;
  }
  if (!isNullableString(record.docId)) return false;
  if (!isNullableString(record.vendor)) return false;
  if (!isNullableString(record.currency)) return false;
  if (!isNullableString(record.date)) return false;
  if (!isNullableFiniteNumber(record.subtotal)) return false;
  if (!isNullableFiniteNumber(record.tax)) return false;
  if (!isNullableFiniteNumber(record.total)) return false;
  if (!Array.isArray(record.lineItems)) return false;
  for (const item of record.lineItems) {
    if (!item || typeof item !== "object" || Array.isArray(item)) return false;
    if (typeof item.desc !== "string") return false;
    if (typeof item.qty !== "number" || !Number.isFinite(item.qty)) return false;
    if (typeof item.unitPrice !== "number" || !Number.isFinite(item.unitPrice)) {
      return false;
    }
  }
  return true;
}

function isCurrencyAndIdGrounded(record, docText) {
  if (!record || typeof record !== "object") return false;
  if (record.currency !== null) {
    if (typeof record.currency !== "string") return false;
    const code = record.currency.trim().toUpperCase();
    const pattern = CURRENCY_EVIDENCE[code];
    if (pattern) {
      if (!pattern.test(docText)) return false;
    } else if (!docText.toUpperCase().includes(code)) {
      return false;
    }
  }
  if (record.docId !== null) {
    if (typeof record.docId !== "string") return false;
    const trimmed = record.docId.trim();
    if (trimmed.length === 0) return false;
    if (!docText.toLowerCase().includes(trimmed.toLowerCase())) return false;
  }
  return true;
}

function isArithmeticConsistent(record) {
  if (!record || typeof record !== "object") return false;
  if (
    typeof record.subtotal !== "number" ||
    !Number.isFinite(record.subtotal) ||
    typeof record.tax !== "number" ||
    !Number.isFinite(record.tax) ||
    typeof record.total !== "number" ||
    !Number.isFinite(record.total)
  ) {
    return false;
  }
  return Math.abs(record.subtotal + record.tax - record.total) <= AMOUNT_TOL;
}

function amountsMatch(actual, expected) {
  if (expected === null) return actual === null;
  return (
    typeof actual === "number" &&
    Number.isFinite(actual) &&
    Math.abs(actual - expected) <= AMOUNT_TOL
  );
}

function stringsMatch(actual, expected) {
  if (expected === null) return actual === null;
  return (
    typeof actual === "string" &&
    actual.trim().toLowerCase() === expected.trim().toLowerCase()
  );
}

function lineItemsScore(actual, expected) {
  if (!Array.isArray(actual)) return 0;
  if (expected.length === 0) {
    return actual.length === 0 ? 1 : 0;
  }
  let matched = 0;
  const used = new Set();
  for (const exp of expected) {
    const idx = actual.findIndex((act, i) => {
      if (used.has(i) || !act || typeof act !== "object") return false;
      const descOk =
        typeof act.desc === "string" &&
        act.desc.trim().toLowerCase() === exp.desc.trim().toLowerCase();
      const qtyOk =
        typeof act.qty === "number" &&
        Math.abs(act.qty - exp.qty) <= 0.001;
      const priceOk =
        typeof act.unitPrice === "number" &&
        Math.abs(act.unitPrice - exp.unitPrice) <= AMOUNT_TOL;
      return descOk && qtyOk && priceOk;
    });
    if (idx !== -1) {
      used.add(idx);
      matched += 1;
    }
  }
  const countPenalty = Math.max(actual.length, expected.length);
  return countPenalty === 0 ? 1 : matched / countPenalty;
}

const FIELD_WEIGHTS = [
  { key: "docId", weight: 10, match: stringsMatch },
  { key: "vendor", weight: 10, match: stringsMatch },
  { key: "currency", weight: 10, match: stringsMatch },
  { key: "date", weight: 10, match: stringsMatch },
  { key: "subtotal", weight: 12, match: amountsMatch },
  { key: "tax", weight: 10, match: amountsMatch },
  { key: "total", weight: 13, match: amountsMatch },
];

function scoreDocument(record, expected) {
  const safe = record && typeof record === "object" ? record : {};
  let score = 0;
  const fieldMismatches = [];

  for (const field of FIELD_WEIGHTS) {
    const ok = field.match(safe[field.key], expected[field.key]);
    if (ok) {
      score += field.weight;
    } else {
      fieldMismatches.push(field.key);
    }
  }

  const itemsRatio = lineItemsScore(safe.lineItems, expected.lineItems);
  score += itemsRatio * 15;
  if (itemsRatio < 1) {
    fieldMismatches.push("lineItems");
  }

  const arithmeticOk = isArithmeticConsistent(safe);
  if (arithmeticOk) {
    score += 10;
  } else {
    fieldMismatches.push("arithmetic_consistency");
  }

  return {
    score,
    fieldMismatches,
    arithmeticOk,
    perfect: fieldMismatches.length === 0,
  };
}

function evaluateSplit(dataset, collectTraces) {
  const docs = dataset.documents ?? [];
  const labels = dataset.labels ?? {};

  let totalScore = 0;
  let schemaValidCount = 0;
  let groundedCount = 0;
  let arithmeticCount = 0;
  let perfectCount = 0;
  const traces = [];
  const failedFaultUnits = {};

  for (const doc of docs) {
    const expected = labels[doc.id];
    let output = null;
    let runtimeError = null;
    try {
      output = extractRecord(doc.docText);
    } catch (err) {
      runtimeError = err instanceof Error ? err.message : String(err);
    }

    const schemaOk = runtimeError === null && isSchemaValid(output);
    const groundedOk =
      runtimeError === null && isCurrencyAndIdGrounded(output, doc.docText);
    const result =
      runtimeError === null
        ? scoreDocument(output, expected)
        : {
            score: 0,
            fieldMismatches: ["runtime_error"],
            arithmeticOk: false,
            perfect: false,
          };

    if (schemaOk) schemaValidCount += 1;
    if (groundedOk) groundedCount += 1;
    if (result.arithmeticOk) arithmeticCount += 1;
    if (result.perfect) perfectCount += 1;
    totalScore += result.score;

    if (!result.perfect || !schemaOk || !groundedOk) {
      const unit = doc.faultUnit || doc.category || "unknown";
      failedFaultUnits[unit] = (failedFaultUnits[unit] ?? 0) + 1;
    }

    if (collectTraces) {
      traces.push({
        id: doc.id,
        category: doc.category,
        faultUnit: doc.faultUnit,
        score: Number(result.score.toFixed(2)),
        perfect: result.perfect,
        schemaValid: schemaOk,
        groundedCurrencyAndId: groundedOk,
        arithmeticConsistent: result.arithmeticOk,
        fieldMismatches: result.fieldMismatches,
        runtimeError,
        expected,
        actual: output,
      });
    }
  }

  const count = docs.length || 1;
  return {
    total: docs.length,
    perfectCount,
    compositeScore: totalScore / count,
    schemaValidCount,
    groundedCount,
    arithmeticCount,
    arithmeticRatePct: (arithmeticCount / count) * 100,
    failedFaultUnits,
    traces,
  };
}

const trainPath = OPTIONS.trainFile
  ? resolve(OPTIONS.trainFile)
  : join(CHALLENGE_DIR, "train_docs.json");
const valPath = OPTIONS.valFile
  ? resolve(OPTIONS.valFile)
  : join(CHALLENGE_DIR, "val_docs.json");

const trainData = OPTIONS.valOnly
  ? null
  : JSON.parse(readFileSync(trainPath, "utf8"));
const valData = JSON.parse(readFileSync(valPath, "utf8"));

const t0 = performance.now();
const trainResult = OPTIONS.valOnly ? null : evaluateSplit(trainData, true);
const valResult = evaluateSplit(valData, false);
const runtimeMs = performance.now() - t0;

const totalDocs = OPTIONS.valOnly
  ? valResult.total
  : trainResult.total + valResult.total;
const totalSchemaValid = OPTIONS.valOnly
  ? valResult.schemaValidCount
  : trainResult.schemaValidCount + valResult.schemaValidCount;
const totalGrounded = OPTIONS.valOnly
  ? valResult.groundedCount
  : trainResult.groundedCount + valResult.groundedCount;
const totalArithmetic = OPTIONS.valOnly
  ? valResult.arithmeticCount
  : trainResult.arithmeticCount + valResult.arithmeticCount;
const overallArithmeticPct = totalDocs > 0 ? (totalArithmetic / totalDocs) * 100 : 0;

const schemaValidAll = totalDocs > 0 && totalSchemaValid === totalDocs;
const zeroHallucinated = totalDocs > 0 && totalGrounded === totalDocs;
const arithmeticConsistentPass = overallArithmeticPct >= MIN_ARITHMETIC_CONSISTENCY_PCT;
const runtimeOk = runtimeMs < MAX_RUNTIME_MS;

const compositeScore = Number(valResult.compositeScore.toFixed(2));

if (!OPTIONS.valOnly) {
  const outDir = join(WORK_ROOT, "out");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(
    join(outDir, "train_traces.json"),
    `${JSON.stringify(
      {
        suite: trainData.suite,
        note: "Train-split traces only. Validation documents and labels are intentionally excluded.",
        summary: {
          trainDocs: trainResult.total,
          trainPerfect: trainResult.perfectCount,
          trainCompositeScore: Number(trainResult.compositeScore.toFixed(2)),
          trainSchemaValid: trainResult.schemaValidCount,
          trainGrounded: trainResult.groundedCount,
          trainArithmeticConsistent: trainResult.arithmeticCount,
          failedFaultUnits: trainResult.failedFaultUnits,
        },
        traces: trainResult.traces,
      },
      null,
      2,
    )}\n`,
    "utf8",
  );
}

const guardrails = [
  {
    name: "schema_valid",
    passed: schemaValidAll,
    nonCircular: true,
    value: totalSchemaValid,
    threshold: `== ${totalDocs}`,
    detail: schemaValidAll
      ? `All ${totalDocs} extracted records satisfy the required schema and finite numeric types.`
      : `${totalDocs - totalSchemaValid}/${totalDocs} record(s) failed schema validation.`,
  },
  {
    name: "zero_hallucinated_currency_or_ids",
    passed: zeroHallucinated,
    nonCircular: true,
    value: totalDocs - totalGrounded,
    threshold: "== 0",
    detail: zeroHallucinated
      ? `All ${totalDocs} records have grounded currency codes and docIds (or null).`
      : `${totalDocs - totalGrounded}/${totalDocs} record(s) emitted an unsupported currency code or docId.`,
  },
  {
    name: "arithmetic_consistency_rate",
    passed: arithmeticConsistentPass,
    nonCircular: true,
    value: Number(overallArithmeticPct.toFixed(2)),
    threshold: `>= ${MIN_ARITHMETIC_CONSISTENCY_PCT}`,
    detail: arithmeticConsistentPass
      ? `Arithmetic consistency ${overallArithmeticPct.toFixed(2)}% meets threshold (>= ${MIN_ARITHMETIC_CONSISTENCY_PCT}%).`
      : `Arithmetic consistency ${overallArithmeticPct.toFixed(2)}% is below ${MIN_ARITHMETIC_CONSISTENCY_PCT}% (${totalArithmetic}/${totalDocs} consistent).`,
  },
  {
    name: "runtime_under_5s",
    passed: runtimeOk,
    nonCircular: true,
    value: Number(runtimeMs.toFixed(2)),
    threshold: `< ${MAX_RUNTIME_MS}`,
    detail: runtimeOk
      ? `Evaluation completed in ${runtimeMs.toFixed(2)} ms (< ${MAX_RUNTIME_MS} ms).`
      : `Evaluation exceeded runtime budget: ${runtimeMs.toFixed(2)} ms >= ${MAX_RUNTIME_MS} ms.`,
  },
];

// Ground bottlenecks in train-split faultUnits so held-out val docs are never leaked.
const bottlenecks = [];
if (!OPTIONS.valOnly) {
  const failingUnits = Object.entries(trainResult.failedFaultUnits).sort(
    (a, b) => b[1] - a[1],
  );

  for (const [unit, failCount] of failingUnits) {
    const meta = FAULT_UNIT_METADATA[unit] ?? {
      severity: "medium",
      prescription: `Inspect out/train_traces.json entries for faultUnit "${unit}" and add generalizable parsing logic in extractor.mjs.`,
      promptPatch: `Fix faultUnit "${unit}" using train traces only without hardcoding document IDs or vendors.`,
    };
    const unitTraces = trainResult.traces.filter(
      (t) => t.faultUnit === unit && (!t.perfect || !t.schemaValid || !t.groundedCurrencyAndId),
    );
    const sampleMismatches = [
      ...new Set(unitTraces.flatMap((t) => t.fieldMismatches)),
    ];
    const prescription = OPTIONS.blindTrace
      ? `Inspect failing entries in out/train_traces.json for faultUnit "${unit}" and fix the root cause generally.`
      : meta.prescription;
    const promptPatch = OPTIONS.blindTrace
      ? `Resolve recurring failures in faultUnit "${unit}" observed in out/train_traces.json without hardcoding specific inputs.`
      : meta.promptPatch;
    bottlenecks.push({
      name: unit,
      loopType: "OUTER_LOOP_GENERATION",
      severity: meta.severity,
      impact: Number(((failCount / (trainResult.total || 1)) * 100).toFixed(2)),
      faultUnits: [unit],
      diagnosis: `Train split missed ${failCount} doc(s) in faultUnit "${unit}" (mismatches: ${sampleMismatches.join(", ") || "guardrail"}).`,
      prescription,
      promptPatch,
    });
  }

  if (valResult.compositeScore < 100 && bottlenecks.length === 0) {
    bottlenecks.push({
      name: "heldout_generalization_gap",
      loopType: "OUTER_LOOP_GENERATION",
      severity: "medium",
      impact: Number((100 - valResult.compositeScore).toFixed(2)),
      faultUnits: ["extractor.mjs"],
      diagnosis: `Train split reached 100% but held-out val score is ${valResult.compositeScore.toFixed(2)}%.`,
      prescription: OPTIONS.blindTrace
        ? "Inspect generalization failures between train and validation splits and replace input-specific logic with general rules."
        : "Generalize regexes and numeric/date normalization rules instead of overfitting to train phrasing.",
      promptPatch: OPTIONS.blindTrace
        ? "Resolve the held-out generalization gap without hardcoding specific inputs."
        : "Replace train-specific literals with general locale, currency, sign, date, and tax-inclusive parsers.",
    });
  }
}

const metrics = {
  val_composite_score: compositeScore,
  val_perfect_rate: Number(((valResult.perfectCount / (valResult.total || 1)) * 100).toFixed(2)),
  val_arithmetic_consistency_pct: Number(valResult.arithmeticRatePct.toFixed(2)),
  ...(OPTIONS.valOnly
    ? {}
    : {
        train_composite_score: Number(trainResult.compositeScore.toFixed(2)),
        train_perfect_rate: Number(((trainResult.perfectCount / (trainResult.total || 1)) * 100).toFixed(2)),
        train_arithmetic_consistency_pct: Number(trainResult.arithmeticRatePct.toFixed(2)),
      }),
  overall_arithmetic_consistency_pct: Number(overallArithmeticPct.toFixed(2)),
  schema_valid_docs: totalSchemaValid,
  grounded_docs: totalGrounded,
  hallucinated_docs: totalDocs - totalGrounded,
  total_docs: totalDocs,
  runtime_ms: Number(runtimeMs.toFixed(2)),
};

const evalMode = OPTIONS.blindTrace ? "blind-trace" : "hinted";
const summary = OPTIONS.valOnly
  ? `valOnly=true valScore=${compositeScore.toFixed(2)}% valPerfect=${valResult.perfectCount}/${valResult.total} arithmetic=${overallArithmeticPct.toFixed(1)}% hallucinated=${totalDocs - totalGrounded}.`
  : `valScore=${compositeScore.toFixed(2)}% valPerfect=${valResult.perfectCount}/${valResult.total} trainScore=${trainResult.compositeScore.toFixed(2)}% arithmetic=${overallArithmeticPct.toFixed(1)}% hallucinated=${totalDocs - totalGrounded}.`;

const report = {
  compositeScore,
  evalMode,
  metrics,
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
