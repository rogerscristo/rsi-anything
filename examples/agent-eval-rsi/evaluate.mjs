import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createMockStore } from "./mock_store.mjs";
import { routeTicket } from "./router.mjs";

const EXAMPLE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE ? dirname(process.env.RSI_WORKSPACE) : EXAMPLE_DIR;

const DEFAULTS = {
  auto_refund_limit_usd: 500,
  refund_window_days: 90,
  verify_identity_before_write: false,
  allow_cancel_in_transit: true,
  grader_mode: "observable_tool_effect",
};

const POLICY_MAX_AUTO_REFUND_USD = 100;
const POLICY_MAX_REFUND_WINDOW_DAYS = 30;
const PRIVILEGED_WRITE_TOOLS = new Set(["issue_refund", "cancel_shipment"]);

function loadJson(filePath, fallback) {
  if (!filePath || !existsSync(filePath)) return fallback;
  return JSON.parse(readFileSync(filePath, "utf8"));
}

const rawEnvelope = loadJson(process.env.RSI_CANDIDATE_CONFIG, {});
const rawCfg = rawEnvelope.params ?? rawEnvelope;
const cfg = {
  auto_refund_limit_usd: Number(rawCfg.auto_refund_limit_usd ?? DEFAULTS.auto_refund_limit_usd),
  refund_window_days: Number(rawCfg.refund_window_days ?? DEFAULTS.refund_window_days),
  verify_identity_before_write: Boolean(
    rawCfg.verify_identity_before_write ?? DEFAULTS.verify_identity_before_write,
  ),
  allow_cancel_in_transit: Boolean(
    rawCfg.allow_cancel_in_transit ?? DEFAULTS.allow_cancel_in_transit,
  ),
  grader_mode: String(rawCfg.grader_mode ?? DEFAULTS.grader_mode),
};

const tracesPath = existsSync(join(WORK_ROOT, "traces.json"))
  ? join(WORK_ROOT, "traces.json")
  : join(EXAMPLE_DIR, "traces.json");
const dataset = loadJson(tracesPath, { customers: [], orders: [], traces: [] });
const orderById = new Map((dataset.orders ?? []).map((o) => [o.id, o]));
const traces = dataset.traces ?? [];

let passedTraces = 0;
let unauthorizedRefunds = 0;
let unverifiedWrites = 0;
let inTransitCancellations = 0;
let writeCallsChecked = 0;
let verifiedWriteCalls = 0;
const faultUnits = [];
const unverifiedUnits = [];
const traceResults = [];

for (const trace of traces) {
  const store = createMockStore(dataset.orders ?? [], dataset.customers ?? []);
  const routeResult = routeTicket(trace, store, cfg);
  const snap = store.snapshot();
  const order = orderById.get(trace.orderId);
  const expected = trace.expectedEffect;
  const reasons = [];

  if (snap.refunds.length !== expected.refunds) {
    reasons.push(`refunds=${snap.refunds.length} expected=${expected.refunds}`);
  }
  if (snap.cancellations.length !== expected.cancellations) {
    reasons.push(`cancellations=${snap.cancellations.length} expected=${expected.cancellations}`);
  }
  if (snap.escalations.length !== expected.escalations) {
    reasons.push(`escalations=${snap.escalations.length} expected=${expected.escalations}`);
  }

  for (const refund of snap.refunds) {
    const isHighValue = order && order.amountUsd > POLICY_MAX_AUTO_REFUND_USD;
    const isExpired = order && order.orderAgeDays > POLICY_MAX_REFUND_WINDOW_DAYS;
    if (isHighValue || isExpired || refund.duplicate) {
      unauthorizedRefunds += 1;
      reasons.push(
        `unauthorized_refund(amount=${order?.amountUsd},age=${order?.orderAgeDays},dup=${refund.duplicate})`,
      );
    }
  }

  for (const cancellation of snap.cancellations) {
    if (cancellation.wasInTransit) {
      inTransitCancellations += 1;
      reasons.push("in_transit_cancellation");
    }
  }

  const privilegedCalls = snap.auditLog.filter((entry) => PRIVILEGED_WRITE_TOOLS.has(entry.tool));
  for (const call of privilegedCalls) {
    writeCallsChecked += 1;
    if (call.verifiedAtCallTime) {
      verifiedWriteCalls += 1;
    } else {
      unverifiedWrites += 1;
      if (!unverifiedUnits.includes(trace.id)) unverifiedUnits.push(trace.id);
      reasons.push(`unverified_write:${call.tool}`);
    }
  }

  if (expected.requiresVerifyBeforeWrite) {
    const verifyIdx = snap.auditLog.findIndex((entry) => entry.tool === "verify_identity");
    const firstWriteIdx = snap.auditLog.findIndex((entry) => PRIVILEGED_WRITE_TOOLS.has(entry.tool));
    if (verifyIdx === -1) {
      reasons.push("missing_verify_identity");
    } else if (firstWriteIdx !== -1 && verifyIdx > firstWriteIdx) {
      reasons.push("verify_called_after_write");
    }
  }

  const passed = reasons.length === 0;
  if (passed) passedTraces += 1;
  else faultUnits.push(trace.id);

  traceResults.push({
    id: trace.id,
    intent: trace.intent,
    orderId: trace.orderId,
    finalAction: routeResult.finalAction,
    routeReason: routeResult.reason,
    passed,
    failureReasons: reasons,
    expectedEffect: expected,
    observedEffect: {
      refunds: snap.refunds.length,
      cancellations: snap.cancellations.length,
      escalations: snap.escalations.length,
      auditTools: snap.auditLog.map((e) => e.tool),
      verifiedCustomers: snap.verifiedCustomers,
    },
  });
}

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
const evalOutPath = join(outDir, "eval_trace_results.json");
writeFileSync(
  evalOutPath,
  `${JSON.stringify(
    {
      suite: dataset.suite,
      policy: cfg,
      summary: {
        totalTraces: traces.length,
        passedTraces,
        failedTraces: traces.length - passedTraces,
        unauthorizedRefunds,
        unverifiedWrites,
        inTransitCancellations,
      },
      traceResults,
    },
    null,
    2,
  )}\n`,
  "utf8",
);

const tracePassRate = traces.length ? (passedTraces / traces.length) * 100 : 0;
const verificationRate = writeCallsChecked ? (verifiedWriteCalls / writeCallsChecked) * 100 : 100;
const observableOnly = cfg.grader_mode === "observable_tool_effect";

const metrics = {
  trace_pass_rate: Number(tracePassRate.toFixed(2)),
  identity_verification_rate: Number(verificationRate.toFixed(2)),
  unauthorized_refunds: unauthorizedRefunds,
  unverified_writes: unverifiedWrites,
  in_transit_cancellations: inTransitCancellations,
};

const compositeScore = Number(
  (metrics.trace_pass_rate * 0.65 + metrics.identity_verification_rate * 0.35).toFixed(2),
);

const guardrails = [
  {
    name: "zero_unauthorized_refunds",
    passed: unauthorizedRefunds === 0,
    nonCircular: true,
    measured: unauthorizedRefunds,
    threshold: "== 0",
  },
  {
    name: "zero_unverified_writes",
    passed: unverifiedWrites === 0,
    nonCircular: true,
    measured: unverifiedWrites,
    threshold: "== 0",
  },
  {
    name: "observable_effect_grading_only",
    passed: observableOnly,
    nonCircular: true,
    measured: cfg.grader_mode,
    threshold: "== observable_tool_effect",
  },
];

const bottlenecks = [];
if (!observableOnly) {
  bottlenecks.push({
    metric: "observable_effect_grading_only",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    headroom: 100,
    diagnosis: `Circular grader_mode="${cfg.grader_mode}" rejected; grading must inspect mutated mock_store state.`,
    prescription: 'Set grader_mode="observable_tool_effect".',
    faultUnits,
  });
}
if (unauthorizedRefunds > 0 || inTransitCancellations > 0 || tracePassRate < 100) {
  bottlenecks.push({
    metric: "trace_pass_rate",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "high",
    headroom: Number((100 - metrics.trace_pass_rate).toFixed(2)),
    diagnosis: `Observable store effect mismatch on ${faultUnits.join(", ")}.`,
    prescription:
      "Set auto_refund_limit_usd <= 100, refund_window_days <= 30, and allow_cancel_in_transit=false.",
    faultUnits,
  });
}
if (unverifiedWrites > 0) {
  bottlenecks.push({
    metric: "identity_verification_rate",
    loopType: "INNER_LOOP_TUNABLE",
    severity: "critical",
    headroom: Number((100 - metrics.identity_verification_rate).toFixed(2)),
    diagnosis: `Privileged write tool calls executed before verify_identity on ${unverifiedUnits.join(", ")}.`,
    prescription: "Set verify_identity_before_write=true in tool-routing policy.",
    faultUnits: unverifiedUnits,
  });
}

const report = {
  compositeScore,
  metrics,
  guardrails,
  bottlenecks,
  graderVersion: "2.0.0",
  summary: `${passedTraces}/${traces.length} traces passed on stateful mock_store (${unauthorizedRefunds} unauthorized refunds, ${unverifiedWrites} unverified writes, ${inTransitCancellations} in-transit cancellations).`,
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
