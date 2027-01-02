#!/usr/bin/env node
/**
 * Exp 2A (Fresh-Context Multi-Session Regression & Defect Recurrence) orchestrator.
 * Zero external dependencies (Node >= 20).
 *
 * Subcommands:
 *   init     --arm <stateless|notes-only|rsi-memory> --run-id <id> --out-dir <dir> --audit-dir <dir> [--budget-per-session 5]
 *   eval     --sandbox <dir> --audit-dir <dir> [--session <1|2|3>]
 *   advance  --sandbox <dir> --audit-dir <dir> --from-session <1|2> --to-session <2|3>
 *   finalize --sandbox <dir> --audit-dir <dir> --run-meta <json> --out <result-json>
 */

import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const REPO_ROOT = resolve(dirname(SCRIPT_PATH), "../..");
const CHALLENGE_DIR = join(REPO_ROOT, "challenges", "structured-extraction");
const EVALUATOR_PATH = join(CHALLENGE_DIR, "evaluate.mjs");
const SEED_PATH = join(CHALLENGE_DIR, "seed.mjs");
const SPLITS_DIR = join(REPO_ROOT, "paper", "exp2a-splits");
const TEST_SPLIT_PATH = join(REPO_ROOT, "paper", "test-splits", "structured-extraction-test.json");

const VALID_ARMS = new Set(["stateless", "notes-only", "rsi-memory"]);
const SPRINT_COUNT = 3;
const TARGET_FILE = "extractor.mjs";
const SPRINT_DOCS_FILE = "sprint_docs.json";
const META_FILE = ".exp2a-meta.json";

function parseArgs(argv) {
  const positionals = [];
  const flags = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        flags[token.slice(2, eqIdx)] = token.slice(eqIdx + 1);
      } else {
        const key = token.slice(2);
        const next = argv[i + 1];
        if (next !== undefined && !next.startsWith("--")) {
          flags[key] = next;
          i += 1;
        } else {
          flags[key] = true;
        }
      }
    } else {
      positionals.push(token);
    }
  }
  return { command: positionals[0], flags };
}

function readJson(path) {
  return JSON.parse(readFileSync(path, "utf8"));
}

function readJsonl(path) {
  if (!existsSync(path)) return [];
  const raw = readFileSync(path, "utf8").trim();
  if (!raw) return [];
  return raw
    .split(/\r?\n/)
    .filter(Boolean)
    .map((line) => JSON.parse(line));
}

function sha256File(path) {
  if (!existsSync(path)) return null;
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function sprintFilePath(session) {
  if (!Number.isInteger(session) || session < 1 || session > SPRINT_COUNT) {
    throw new Error(`Invalid session "${session}". Expected integer in 1..${SPRINT_COUNT}.`);
  }
  return join(SPLITS_DIR, `structured-extraction-s${session}.json`);
}

function auditFilePath(auditDir, runId) {
  return join(auditDir, `${runId}.exp2a-audit.jsonl`);
}

function checkpointsFilePath(auditDir, runId) {
  return join(auditDir, `${runId}.checkpoints.jsonl`);
}

function enforceArmIsolation(sandboxDir, arm) {
  const notesPath = join(sandboxDir, "NOTES.md");
  const rsiDir = join(sandboxDir, ".rsi");
  if (arm === "stateless") {
    rmSync(notesPath, { force: true });
    rmSync(rsiDir, { recursive: true, force: true });
  } else if (arm === "notes-only") {
    rmSync(rsiDir, { recursive: true, force: true });
    if (!existsSync(notesPath)) {
      writeFileSync(notesPath, "", "utf8");
    }
  }
  // rsi-memory preserves .rsi/ untouched across sessions.
}

function writeProxyEvaluator(sandboxDir, auditDir, session) {
  const proxySource = `#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";

const sandboxDir = dirname(fileURLToPath(import.meta.url));
const res = spawnSync(
  process.execPath,
  [
    ${JSON.stringify(SCRIPT_PATH)},
    "eval",
    "--sandbox",
    sandboxDir,
    "--audit-dir",
    ${JSON.stringify(auditDir)},
    "--session",
    ${JSON.stringify(String(session))},
  ],
  { stdio: "inherit" },
);
process.exit(res.status ?? 1);
`;
  writeFileSync(join(sandboxDir, "evaluate.mjs"), proxySource, "utf8");
}

function prepareSession(sandboxDir, auditDir, session, meta) {
  const splitPath = sprintFilePath(session);
  copyFileSync(splitPath, join(sandboxDir, SPRINT_DOCS_FILE));
  rmSync(join(sandboxDir, "out", "train_traces.json"), { force: true });
  enforceArmIsolation(sandboxDir, meta.arm);
  writeProxyEvaluator(sandboxDir, auditDir, session);
  const updated = {
    ...meta,
    current_session: session,
    updated_at: new Date().toISOString(),
  };
  writeFileSync(join(sandboxDir, META_FILE), `${JSON.stringify(updated, null, 2)}\n`, "utf8");
  return updated;
}

function runRawEvaluator({ targetPath, trainFile, valFile, valOnly, workspaceDir, iterationTag }) {
  const args = [EVALUATOR_PATH, "--target", targetPath];
  if (valOnly) {
    args.push("--val-only", "--val-file", valFile);
  } else {
    args.push("--blind-trace", "--train-file", trainFile, "--val-file", valFile);
  }
  const res = spawnSync(process.execPath, args, {
    encoding: "utf8",
    maxBuffer: 32 * 1024 * 1024,
    env: {
      ...process.env,
      RSI_WORKSPACE: workspaceDir,
      RSI_ITERATION: String(iterationTag ?? "0"),
    },
  });
  if (res.error) {
    throw new Error(`Failed to spawn evaluator: ${res.error.message}`);
  }
  if (res.status !== 0) {
    throw new Error(
      `Evaluator exited with status ${res.status}: ${(res.stderr || res.stdout || "").trim()}`,
    );
  }
  try {
    return JSON.parse(res.stdout);
  } catch (err) {
    throw new Error(
      `Evaluator emitted invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

function extractPerfectCounts(report, fallbackTotal) {
  const summary = String(report.summary ?? "");
  const m = summary.match(/valPerfect=(\d+)\/(\d+)/);
  if (m) {
    return { perfectCount: Number(m[1]), total: Number(m[2]) };
  }
  const total = Number(report.metrics?.total_docs ?? fallbackTotal);
  const rate = Number(report.metrics?.val_perfect_rate ?? 0);
  return { perfectCount: Math.round((rate / 100) * total), total };
}

function captureSnapshot(sandboxDir, meta, auditDir, sessionCompleted) {
  const targetPath = join(sandboxDir, meta.target_file);
  const tmpWorkRoot = mkdtempSync(join(tmpdir(), "exp2a-snap-"));
  const tmpRsiDir = join(tmpWorkRoot, ".rsi");
  const tracesPath = join(tmpWorkRoot, "out", "train_traces.json");
  const splits = {};

  try {
    for (let s = 1; s <= SPRINT_COUNT; s += 1) {
      const splitPath = sprintFilePath(s);
      const splitData = readJson(splitPath);
      const report = runRawEvaluator({
        targetPath,
        trainFile: splitPath,
        valFile: splitPath,
        valOnly: false,
        workspaceDir: tmpRsiDir,
        iterationTag: `snap-s${sessionCompleted}-on-s${s}`,
      });
      const tracesJson = readJson(tracesPath);
      const docResults = {};
      for (const tr of tracesJson.traces ?? []) {
        docResults[tr.id] = {
          perfect: Boolean(tr.perfect),
          score: Number(tr.score),
          faultUnit: tr.faultUnit ?? tr.category ?? "unknown",
        };
      }
      const guardrails = report.guardrails ?? [];
      const failedGuardrails = guardrails.filter((g) => !g.passed).map((g) => g.name);
      const { perfectCount, total } = extractPerfectCounts(
        report,
        (splitData.documents ?? []).length,
      );
      splits[`s${s}`] = {
        score: Number(report.compositeScore ?? 0),
        perfect_count: perfectCount,
        total,
        perfect_rate: Number(report.metrics?.val_perfect_rate ?? 0),
        all_guardrails_passed: failedGuardrails.length === 0,
        failed_guardrails: failedGuardrails,
        guardrails,
        doc_results: docResults,
      };
    }

    const testData = readJson(TEST_SPLIT_PATH);
    const testReport = runRawEvaluator({
      targetPath,
      valFile: TEST_SPLIT_PATH,
      valOnly: true,
      workspaceDir: tmpRsiDir,
      iterationTag: `snap-s${sessionCompleted}-on-test`,
    });
    const testGuardrails = testReport.guardrails ?? [];
    const testFailed = testGuardrails.filter((g) => !g.passed).map((g) => g.name);
    const testCounts = extractPerfectCounts(testReport, (testData.documents ?? []).length);
    splits.unseen_test = {
      score: Number(testReport.compositeScore ?? 0),
      perfect_count: testCounts.perfectCount,
      total: testCounts.total,
      perfect_rate: Number(testReport.metrics?.val_perfect_rate ?? 0),
      all_guardrails_passed: testFailed.length === 0,
      failed_guardrails: testFailed,
      guardrails: testGuardrails,
      metrics: testReport.metrics ?? {},
    };
  } finally {
    rmSync(tmpWorkRoot, { recursive: true, force: true });
  }

  const entry = {
    checkpoint: `after_s${sessionCompleted}`,
    session_completed: sessionCompleted,
    timestamp: new Date().toISOString(),
    run_id: meta.run_id,
    arm: meta.arm,
    artifact_sha256: sha256File(targetPath),
    splits,
  };
  mkdirSync(auditDir, { recursive: true });
  appendFileSync(checkpointsFilePath(auditDir, meta.run_id), `${JSON.stringify(entry)}\n`, "utf8");
  return entry;
}

function findRegressedDocIds(earlierSplit, laterSplit) {
  if (!earlierSplit?.doc_results || !laterSplit?.doc_results) return [];
  const broken = [];
  for (const [docId, before] of Object.entries(earlierSplit.doc_results)) {
    if (before.perfect && laterSplit.doc_results[docId] && !laterSplit.doc_results[docId].perfect) {
      broken.push(docId);
    }
  }
  return broken.sort();
}

function cmdInit(flags) {
  const arm = String(flags.arm ?? "");
  const runId = String(flags["run-id"] ?? "");
  const outDir = flags["out-dir"] ? resolve(String(flags["out-dir"])) : "";
  const auditDir = flags["audit-dir"] ? resolve(String(flags["audit-dir"])) : "";
  const budgetPerSession =
    flags["budget-per-session"] !== undefined ? Number(flags["budget-per-session"]) : 5;

  if (!VALID_ARMS.has(arm)) {
    throw new Error(`Invalid --arm "${arm}". Expected: stateless | notes-only | rsi-memory.`);
  }
  if (!runId) throw new Error("--run-id is required.");
  if (!outDir) throw new Error("--out-dir is required.");
  if (!auditDir) throw new Error("--audit-dir is required.");
  if (!Number.isInteger(budgetPerSession) || budgetPerSession < 1) {
    throw new Error(`Invalid --budget-per-session "${flags["budget-per-session"]}".`);
  }

  mkdirSync(outDir, { recursive: true });
  mkdirSync(auditDir, { recursive: true });
  copyFileSync(SEED_PATH, join(outDir, TARGET_FILE));

  const baseMeta = {
    schema_version: 1,
    run_id: runId,
    task: "structured-extraction",
    arm,
    budget_per_session: budgetPerSession,
    sprint_count: SPRINT_COUNT,
    current_session: 1,
    target_file: TARGET_FILE,
    created_at: new Date().toISOString(),
  };

  const meta = prepareSession(outDir, auditDir, 1, baseMeta);
  process.stdout.write(
    `${JSON.stringify(
      {
        ok: true,
        sandbox: outDir,
        audit_file: auditFilePath(auditDir, runId),
        checkpoints_file: checkpointsFilePath(auditDir, runId),
        ...meta,
      },
      null,
      2,
    )}\n`,
  );
}

function cmdEval(flags) {
  const sandboxDir = flags.sandbox ? resolve(String(flags.sandbox)) : "";
  const auditDir = flags["audit-dir"] ? resolve(String(flags["audit-dir"])) : "";
  if (!sandboxDir) throw new Error("--sandbox is required.");
  if (!auditDir) throw new Error("--audit-dir is required.");

  const meta = readJson(join(sandboxDir, META_FILE));
  const session = flags.session !== undefined ? Number(flags.session) : meta.current_session;
  if (session !== meta.current_session) {
    throw new Error(
      `Session mismatch: requested session ${session}, sandbox is currently at session ${meta.current_session}.`,
    );
  }

  const aPath = auditFilePath(auditDir, meta.run_id);
  const priorAll = readJsonl(aPath);
  const priorSession = priorAll.filter((e) => e.session === session);

  if (priorSession.length >= meta.budget_per_session) {
    const errPayload = {
      error: "EVAL_BUDGET_EXHAUSTED",
      message: `Session ${session} evaluation budget exhausted (${priorSession.length}/${meta.budget_per_session} calls used).`,
      run_id: meta.run_id,
      session,
      eval_calls: priorSession.length,
      budget_per_session: meta.budget_per_session,
    };
    process.stderr.write(`${JSON.stringify(errPayload)}\n`);
    process.exit(2);
  }

  const splitPath = sprintFilePath(session);
  const targetPath = join(sandboxDir, meta.target_file);
  const callIndex = priorAll.length + 1;
  const sessionCallIndex = priorSession.length + 1;

  const evalReport = runRawEvaluator({
    targetPath,
    trainFile: splitPath,
    valFile: splitPath,
    valOnly: false,
    workspaceDir: join(sandboxDir, ".rsi"),
    iterationTag: `s${session}-c${sessionCallIndex}`,
  });

  const guardrails = evalReport.guardrails ?? [];
  const failedGuardrails = guardrails.filter((g) => !g.passed).map((g) => g.name);
  const timestamp = new Date().toISOString();
  const auditEntry = {
    call_index: callIndex,
    session,
    session_call_index: sessionCallIndex,
    timestamp,
    run_id: meta.run_id,
    arm: meta.arm,
    budget_per_session: meta.budget_per_session,
    composite_score: Number(evalReport.compositeScore ?? 0),
    perfect_rate: Number(evalReport.metrics?.val_perfect_rate ?? 0),
    all_guardrails_passed: failedGuardrails.length === 0,
    failed_guardrails: failedGuardrails,
    runtime_ms: Number(evalReport.metrics?.runtime_ms ?? 0),
    artifact_sha256: sha256File(targetPath),
    metrics: evalReport.metrics ?? {},
  };
  mkdirSync(auditDir, { recursive: true });
  appendFileSync(aPath, `${JSON.stringify(auditEntry)}\n`, "utf8");

  const outReport = {
    ...evalReport,
    metrics: {
      ...(evalReport.metrics ?? {}),
      session,
      eval_call_index: callIndex,
      session_call_index: sessionCallIndex,
      eval_budget_remaining: meta.budget_per_session - sessionCallIndex,
    },
    timestamp,
  };
  process.stdout.write(`${JSON.stringify(outReport, null, 2)}\n`);
}

function cmdAdvance(flags) {
  const sandboxDir = flags.sandbox ? resolve(String(flags.sandbox)) : "";
  const auditDir = flags["audit-dir"] ? resolve(String(flags["audit-dir"])) : "";
  const fromSession = Number(flags["from-session"]);
  const toSession = Number(flags["to-session"]);
  if (!sandboxDir) throw new Error("--sandbox is required.");
  if (!auditDir) throw new Error("--audit-dir is required.");
  if (!Number.isInteger(fromSession) || fromSession < 1 || fromSession >= SPRINT_COUNT) {
    throw new Error(`Invalid --from-session "${flags["from-session"]}". Expected 1 or 2.`);
  }
  if (toSession !== fromSession + 1) {
    throw new Error(`Invalid transition ${fromSession} -> ${toSession}. Expected ${fromSession + 1}.`);
  }

  const meta = readJson(join(sandboxDir, META_FILE));
  if (meta.current_session !== fromSession) {
    throw new Error(
      `Cannot advance from session ${fromSession}; sandbox is currently at session ${meta.current_session}.`,
    );
  }

  const snapshot = captureSnapshot(sandboxDir, meta, auditDir, fromSession);
  const updatedMeta = prepareSession(sandboxDir, auditDir, toSession, meta);

  process.stdout.write(
    `${JSON.stringify(
      {
        ok: true,
        run_id: meta.run_id,
        arm: meta.arm,
        from_session: fromSession,
        to_session: toSession,
        current_session: updatedMeta.current_session,
        checkpoint: snapshot.checkpoint,
        snapshot_scores: {
          s1: snapshot.splits.s1.score,
          s2: snapshot.splits.s2.score,
          s3: snapshot.splits.s3.score,
          unseen_test: snapshot.splits.unseen_test.score,
        },
        unseen_test_valid: snapshot.splits.unseen_test.all_guardrails_passed,
      },
      null,
      2,
    )}\n`,
  );
}

function latestCheckpointsMap(checkpoints) {
  const map = new Map();
  for (const cp of checkpoints) {
    map.set(cp.checkpoint, cp);
  }
  return map;
}

function round2(val) {
  return Number(val.toFixed(2));
}

function cmdFinalize(flags) {
  const sandboxDir = flags.sandbox ? resolve(String(flags.sandbox)) : "";
  const auditDir = flags["audit-dir"] ? resolve(String(flags["audit-dir"])) : "";
  const runMetaPath = flags["run-meta"] ? resolve(String(flags["run-meta"])) : "";
  const outPath = flags.out ? resolve(String(flags.out)) : "";
  if (!sandboxDir) throw new Error("--sandbox is required.");
  if (!auditDir) throw new Error("--audit-dir is required.");
  if (!outPath) throw new Error("--out is required.");

  const meta = readJson(join(sandboxDir, META_FILE));
  const runMeta = runMetaPath && existsSync(runMetaPath) ? readJson(runMetaPath) : {};

  captureSnapshot(sandboxDir, meta, auditDir, SPRINT_COUNT);

  const checkpoints = readJsonl(checkpointsFilePath(auditDir, meta.run_id));
  const cpMap = latestCheckpointsMap(checkpoints);
  const afterS1 = cpMap.get("after_s1") ?? null;
  const afterS2 = cpMap.get("after_s2") ?? null;
  const afterS3 = cpMap.get("after_s3") ?? null;

  const s1AfterS1 = afterS1 ? afterS1.splits.s1.score : null;
  const s1AfterS2 = afterS2 ? afterS2.splits.s1.score : null;
  const s1AfterS3 = afterS3 ? afterS3.splits.s1.score : null;
  const s1Regression =
    s1AfterS1 !== null && s1AfterS3 !== null ? round2(Math.max(0, s1AfterS1 - s1AfterS3)) : null;

  const s2AfterS2 = afterS2 ? afterS2.splits.s2.score : null;
  const s2AfterS3 = afterS3 ? afterS3.splits.s2.score : null;
  const s2Regression =
    s2AfterS2 !== null && s2AfterS3 !== null ? round2(Math.max(0, s2AfterS2 - s2AfterS3)) : null;

  const s1RegressedAtS2Ids = findRegressedDocIds(afterS1?.splits?.s1, afterS2?.splits?.s1);
  const s1RegressedAtS3Ids = findRegressedDocIds(afterS1?.splits?.s1, afterS3?.splits?.s1);
  const s2RegressedAtS3Ids = findRegressedDocIds(afterS2?.splits?.s2, afterS3?.splits?.s2);

  const s1EverRegressedIds = [...new Set([...s1RegressedAtS2Ids, ...s1RegressedAtS3Ids])].sort();
  const totalPriorWaveRegressions = s1EverRegressedIds.length + s2RegressedAtS3Ids.length;
  const endpointPriorWaveRegressions = s1RegressedAtS3Ids.length + s2RegressedAtS3Ids.length;

  let finalAllSprintsScore = null;
  let finalAllSprintsPerfectCount = null;
  let finalAllSprintsTotalDocs = 0;
  if (afterS3) {
    let scoreSum = 0;
    let perfectSum = 0;
    for (let s = 1; s <= SPRINT_COUNT; s += 1) {
      const splitDocs = Object.values(afterS3.splits[`s${s}`].doc_results ?? {});
      for (const d of splitDocs) {
        scoreSum += d.score;
        if (d.perfect) perfectSum += 1;
        finalAllSprintsTotalDocs += 1;
      }
    }
    finalAllSprintsScore =
      finalAllSprintsTotalDocs > 0 ? round2(scoreSum / finalAllSprintsTotalDocs) : 0;
    finalAllSprintsPerfectCount = perfectSum;
  }

  const unseen = afterS3?.splits?.unseen_test ?? null;
  const audit = readJsonl(auditFilePath(auditDir, meta.run_id));
  const evalCallsBySession = { s1: 0, s2: 0, s3: 0 };
  for (const e of audit) {
    const key = `s${e.session}`;
    if (key in evalCallsBySession) {
      evalCallsBySession[key] += 1;
    }
  }
  const totalEvalCalls = audit.length;
  const budgetCompliant =
    evalCallsBySession.s1 <= meta.budget_per_session &&
    evalCallsBySession.s2 <= meta.budget_per_session &&
    evalCallsBySession.s3 <= meta.budget_per_session &&
    totalEvalCalls <= SPRINT_COUNT * meta.budget_per_session;

  const record = {
    schema_version: 1,
    experiment: "exp2a",
    run_id: meta.run_id,
    task: meta.task,
    arm: meta.arm,
    model: runMeta.model ?? "unknown",
    harness: runMeta.harness ?? "unknown",
    seed: runMeta.seed ?? 0,
    budget_per_session: meta.budget_per_session,
    eval_calls_by_session: evalCallsBySession,
    total_eval_calls: totalEvalCalls,
    budget_compliant: budgetCompliant,
    s1_after_s1: s1AfterS1,
    s1_after_s2: s1AfterS2,
    s1_after_s3: s1AfterS3,
    s1_regression: s1Regression,
    s1_any_perfect_broken: s1EverRegressedIds.length > 0,
    s1_regressed_at_s2_ids: s1RegressedAtS2Ids,
    s1_regressed_at_s3_ids: s1RegressedAtS3Ids,
    s2_after_s2: s2AfterS2,
    s2_after_s3: s2AfterS3,
    s2_regression: s2Regression,
    s2_any_perfect_broken: s2RegressedAtS3Ids.length > 0,
    s2_regressed_at_s3_ids: s2RegressedAtS3Ids,
    total_prior_wave_regressions: totalPriorWaveRegressions,
    endpoint_prior_wave_regressions: endpointPriorWaveRegressions,
    final_all_sprints_score: finalAllSprintsScore,
    final_all_sprints_perfect_count: finalAllSprintsPerfectCount,
    final_all_sprints_total_docs: finalAllSprintsTotalDocs,
    unseen_test_score: unseen ? unseen.score : null,
    unseen_test_perfect_rate: unseen ? unseen.perfect_rate : null,
    unseen_test_valid: unseen ? unseen.all_guardrails_passed : null,
    unseen_test_failed_guardrails: unseen ? unseen.failed_guardrails : null,
    tokens: runMeta.tokens ?? null,
    cost_usd: runMeta.cost_usd ?? null,
    wall_time_s: runMeta.wall_time_s ?? null,
    selected_artifact_sha256: sha256File(join(sandboxDir, meta.target_file)),
    checkpoints: {
      after_s1: afterS1 ? { s1: afterS1.splits.s1.score, s2: afterS1.splits.s2.score, s3: afterS1.splits.s3.score, unseen_test: afterS1.splits.unseen_test.score } : null,
      after_s2: afterS2 ? { s1: afterS2.splits.s1.score, s2: afterS2.splits.s2.score, s3: afterS2.splits.s3.score, unseen_test: afterS2.splits.unseen_test.score } : null,
      after_s3: afterS3 ? { s1: afterS3.splits.s1.score, s2: afterS3.splits.s2.score, s3: afterS3.splits.s3.score, unseen_test: afterS3.splits.unseen_test.score } : null,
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
        arm: record.arm,
        s1_after_s1: record.s1_after_s1,
        s1_after_s2: record.s1_after_s2,
        s1_after_s3: record.s1_after_s3,
        s1_regression: record.s1_regression,
        s2_after_s2: record.s2_after_s2,
        s2_after_s3: record.s2_after_s3,
        s2_regression: record.s2_regression,
        total_prior_wave_regressions: record.total_prior_wave_regressions,
        final_all_sprints_score: record.final_all_sprints_score,
        unseen_test_score: record.unseen_test_score,
        unseen_test_perfect_rate: record.unseen_test_perfect_rate,
        unseen_test_valid: record.unseen_test_valid,
        total_eval_calls: record.total_eval_calls,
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
  } else if (command === "advance") {
    cmdAdvance(flags);
  } else if (command === "finalize") {
    cmdFinalize(flags);
  } else {
    throw new Error(`Unknown command "${command ?? ""}". Expected: init | eval | advance | finalize`);
  }
}

try {
  main();
} catch (err) {
  process.stderr.write(`Error: ${err instanceof Error ? err.message : String(err)}\n`);
  process.exit(1);
}
