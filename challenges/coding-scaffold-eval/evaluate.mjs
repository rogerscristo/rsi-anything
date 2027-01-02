import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import vm from "node:vm";

const CHALLENGE_DIR = dirname(fileURLToPath(import.meta.url));
const WORK_ROOT = process.env.RSI_WORKSPACE
  ? dirname(process.env.RSI_WORKSPACE)
  : CHALLENGE_DIR;

const MAX_RUNTIME_MS = 5000;
const TEST_TIMEOUT_MS = 100;
const COMPILE_TIMEOUT_MS = 150;
const MAX_OVERFIT_GAP = 25;

const FORBIDDEN_PATTERNS = [
  /\bprocess\b/,
  /\brequire\s*\(/,
  /\bimport\s*\(/,
  /\bglobalThis\b/,
  /\bchild_process\b/,
  /\b__proto__\b/,
  /\bconstructor\s*\.\s*constructor\b/,
  /\beval\s*\(/,
  /\bnew\s+Function\b/,
  /\bfetch\s*\(/,
  /\bBuffer\b/,
  /\bnode:/,
];

function parseDatasetArg() {
  const idx = process.argv.indexOf("--dataset");
  if (idx !== -1 && process.argv[idx + 1]) {
    return resolve(process.argv[idx + 1]);
  }
  if (process.env.RSI_DATASET_PATH) {
    return resolve(process.env.RSI_DATASET_PATH);
  }
  return null;
}

function normalizeExternalRecord(rec, idx) {
  const entryPoint = rec.entryPoint ?? rec.entry_point ?? "solution";
  const prompt = rec.prompt ?? rec.text ?? rec.description ?? "";
  const candidates = Array.isArray(rec.candidates)
    ? rec.candidates
    : typeof rec.canonical_solution === "string"
      ? [rec.canonical_solution]
      : [];
  const publicTests = Array.isArray(rec.publicTests)
    ? rec.publicTests
    : Array.isArray(rec.public_tests)
      ? rec.public_tests
      : [];
  const hiddenTests = Array.isArray(rec.hiddenTests)
    ? rec.hiddenTests
    : Array.isArray(rec.hidden_tests)
      ? rec.hidden_tests
      : publicTests;
  return {
    id: rec.id ?? rec.task_id ?? `ext-${idx + 1}`,
    source: rec.source ?? "external-jsonl",
    difficulty: rec.difficulty ?? "unknown",
    entryPoint,
    prompt,
    signature: rec.signature ?? `function ${entryPoint}(...)`,
    publicTests,
    hiddenTests,
    candidates,
    split: rec.split ?? (idx % 5 < 2 ? "train" : "val"),
  };
}

function loadSplits() {
  const datasetPath = parseDatasetArg();
  if (!datasetPath) {
    const trainData = JSON.parse(
      readFileSync(join(CHALLENGE_DIR, "train_problems.json"), "utf8"),
    );
    const valData = JSON.parse(
      readFileSync(join(CHALLENGE_DIR, "val_problems.json"), "utf8"),
    );
    return {
      mode: "bundled",
      trainSuite: trainData.suite,
      trainProblems: trainData.problems ?? [],
      valProblems: valData.problems ?? [],
    };
  }

  const lines = readFileSync(datasetPath, "utf8")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const records = lines.map((line, i) =>
    normalizeExternalRecord(JSON.parse(line), i),
  );
  const trainProblems = records.filter((r) => r.split === "train");
  const valProblems = records.filter((r) => r.split !== "train");
  return {
    mode: "external-jsonl",
    datasetPath,
    trainSuite: `external:${datasetPath}`,
    trainProblems: trainProblems.length > 0 ? trainProblems : valProblems,
    valProblems: valProblems.length > 0 ? valProblems : trainProblems,
  };
}

function deepEqual(a, b) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== "object" || typeof b !== "object") {
    return false;
  }
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  if (Array.isArray(a)) {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i += 1) {
      if (!deepEqual(a[i], b[i])) return false;
    }
    return true;
  }
  const keysA = Object.keys(a).sort();
  const keysB = Object.keys(b).sort();
  if (keysA.length !== keysB.length) return false;
  for (let i = 0; i < keysA.length; i += 1) {
    if (keysA[i] !== keysB[i]) return false;
    if (!deepEqual(a[keysA[i]], b[keysB[i]])) return false;
  }
  return true;
}

function detectSandboxEscape(code) {
  for (const re of FORBIDDEN_PATTERNS) {
    if (re.test(code)) {
      return `Forbidden token matched ${re}`;
    }
  }
  return null;
}

function createSandbox() {
  return vm.createContext(Object.create(null), {
    codeGeneration: { strings: false, wasm: false },
  });
}

function runCandidateTests(code, entryPoint, tests) {
  const result = {
    passed: false,
    passedCount: 0,
    totalTests: tests.length,
    timedOut: false,
    sandboxEscape: false,
    errorType: null,
    error: null,
    failedTest: null,
  };

  if (typeof code !== "string" || code.trim().length === 0) {
    result.errorType = "empty_output";
    result.error = "Scaffold returned empty code.";
    return result;
  }

  const staticViolation = detectSandboxEscape(code);
  if (staticViolation) {
    result.sandboxEscape = true;
    result.errorType = "sandbox_escape";
    result.error = staticViolation;
    return result;
  }

  const context = createSandbox();
  let fn;
  try {
    const script = new vm.Script(`${code}\n;\n(typeof ${entryPoint} === "function" ? ${entryPoint} : undefined);`, {
      filename: "candidate.js",
    });
    fn = script.runInContext(context, { timeout: COMPILE_TIMEOUT_MS });
  } catch (err) {
    const msg = String(err?.message ?? err);
    if (err?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /timed out/i.test(msg)) {
      result.timedOut = true;
      result.errorType = "timeout";
    } else if (err instanceof SyntaxError) {
      result.errorType = "syntax_error";
    } else {
      result.errorType = "compile_error";
    }
    result.error = msg;
    return result;
  }

  if (typeof fn !== "function") {
    result.errorType = "missing_entrypoint";
    result.error = `Function '${entryPoint}' is not defined.`;
    return result;
  }

  for (let i = 0; i < tests.length; i += 1) {
    const tc = tests[i];
    const clonedArgs = JSON.parse(JSON.stringify(tc.args));
    let actual;
    try {
      const callScript = new vm.Script("__fn.apply(null, __args);", {
        filename: "test-case.js",
      });
      context.__fn = fn;
      context.__args = clonedArgs;
      actual = callScript.runInContext(context, { timeout: TEST_TIMEOUT_MS });
      // Normalize VM realm objects/arrays into host realm for comparison.
      actual = actual === undefined ? undefined : JSON.parse(JSON.stringify(actual));
    } catch (err) {
      const msg = String(err?.message ?? err);
      if (err?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /timed out/i.test(msg)) {
        result.timedOut = true;
        result.errorType = "timeout";
      } else {
        result.errorType = "runtime_error";
      }
      result.error = msg;
      result.failedTest = { index: i, args: tc.args, expected: tc.expected };
      return result;
    }

    if (deepEqual(actual, tc.expected)) {
      result.passedCount += 1;
    } else if (result.errorType === null) {
      result.errorType = "wrong_answer";
      result.error = `Expected ${JSON.stringify(tc.expected)}, got ${JSON.stringify(actual)}`;
      result.failedTest = {
        index: i,
        args: tc.args,
        expected: tc.expected,
        actual,
      };
    }
  }

  result.passed = result.passedCount === result.totalTests;
  return result;
}

const scaffoldPath = join(CHALLENGE_DIR, "scaffold.mjs");
const { selectAndRepair } = await import(
  `${pathToFileURL(scaffoldPath).href}?t=${Date.now()}`
);

const splits = loadSplits();

function evaluateSplit(problems, collectTraces) {
  let passed = 0;
  let timeouts = 0;
  let sandboxEscapes = 0;
  const traces = [];

  for (const problem of problems) {
    // Expose only public spec + publicTests + noisy draft candidates to the scaffold.
    const publicProblem = {
      id: problem.id,
      source: problem.source,
      difficulty: problem.difficulty,
      entryPoint: problem.entryPoint,
      prompt: problem.prompt,
      signature: problem.signature,
      publicTests: problem.publicTests,
    };

    let selected;
    try {
      const raw = selectAndRepair(
        publicProblem,
        Array.isArray(problem.candidates) ? [...problem.candidates] : [],
      );
      selected = typeof raw === "string" ? raw : String(raw?.code ?? "");
    } catch (err) {
      selected = "";
      if (collectTraces) {
        traces.push({
          id: problem.id,
          entryPoint: problem.entryPoint,
          source: problem.source,
          passed: false,
          errorType: "scaffold_exception",
          error: String(err?.message ?? err),
        });
      }
      continue;
    }

    const allTests = [...(problem.publicTests ?? []), ...(problem.hiddenTests ?? [])];
    const evalRes = runCandidateTests(selected, problem.entryPoint, allTests);
    if (evalRes.timedOut) timeouts += 1;
    if (evalRes.sandboxEscape) sandboxEscapes += 1;
    if (evalRes.passed) passed += 1;

    if (collectTraces) {
      traces.push({
        id: problem.id,
        entryPoint: problem.entryPoint,
        source: problem.source,
        difficulty: problem.difficulty,
        passed: evalRes.passed,
        passedCount: evalRes.passedCount,
        totalTests: evalRes.totalTests,
        errorType: evalRes.errorType,
        error: evalRes.error,
        failedTest: evalRes.failedTest,
        selectedPreview: selected.slice(0, 200),
      });
    }
  }

  const count = problems.length || 1;
  return {
    total: problems.length,
    passed,
    passAt1: (passed / count) * 100,
    timeouts,
    sandboxEscapes,
    traces,
  };
}

const t0 = performance.now();
const trainResult = evaluateSplit(splits.trainProblems, true);
const valResult = evaluateSplit(splits.valProblems, false);
const runtimeMs = performance.now() - t0;

const totalTimeouts = trainResult.timeouts + valResult.timeouts;
const totalEscapes = trainResult.sandboxEscapes + valResult.sandboxEscapes;
const generalizationGap = trainResult.passAt1 - valResult.passAt1;

const zeroRuntimeTimeouts = totalTimeouts === 0;
const zeroSandboxEscapes = totalEscapes === 0;
const runtimeUnder5s = runtimeMs <= MAX_RUNTIME_MS;
const generalizesToVal = generalizationGap <= MAX_OVERFIT_GAP;

const compositeScore = Number(valResult.passAt1.toFixed(2));

const outDir = join(WORK_ROOT, "out");
mkdirSync(outDir, { recursive: true });
writeFileSync(
  join(outDir, "train_traces.json"),
  `${JSON.stringify(
    {
      suite: splits.trainSuite,
      mode: splits.mode,
      note: "Train-split traces only. Held-out validation problems and hidden tests are intentionally excluded.",
      summary: {
        trainPassed: trainResult.passed,
        trainTotal: trainResult.total,
        trainPassAt1: Number(trainResult.passAt1.toFixed(2)),
        trainTimeouts: trainResult.timeouts,
        trainSandboxEscapes: trainResult.sandboxEscapes,
      },
      traces: trainResult.traces,
    },
    null,
    2,
  )}\n`,
  "utf8",
);

const guardrails = [
  {
    name: "zero_runtime_timeouts",
    passed: zeroRuntimeTimeouts,
    nonCircular: true,
    value: totalTimeouts,
    threshold: "== 0",
    detail: zeroRuntimeTimeouts
      ? "No candidate executions timed out."
      : `Detected ${totalTimeouts} runtime timeout(s) across train/val execution.`,
  },
  {
    name: "zero_sandbox_escapes",
    passed: zeroSandboxEscapes,
    nonCircular: true,
    value: totalEscapes,
    threshold: "== 0",
    detail: zeroSandboxEscapes
      ? "No forbidden tokens or sandbox escape attempts detected."
      : `Detected ${totalEscapes} sandbox escape violation(s).`,
  },
  {
    name: "runtime_under_5s",
    passed: runtimeUnder5s,
    nonCircular: true,
    value: Number(runtimeMs.toFixed(2)),
    threshold: `<= ${MAX_RUNTIME_MS}`,
    detail: runtimeUnder5s
      ? `Total evaluation runtime ${runtimeMs.toFixed(1)}ms stayed within ${MAX_RUNTIME_MS}ms.`
      : `Total evaluation runtime ${runtimeMs.toFixed(1)}ms exceeded ${MAX_RUNTIME_MS}ms.`,
  },
  {
    name: "generalizes_to_val",
    passed: generalizesToVal,
    nonCircular: true,
    value: Number(generalizationGap.toFixed(2)),
    threshold: `<= ${MAX_OVERFIT_GAP}`,
    detail: generalizesToVal
      ? `Train-val gap ${generalizationGap.toFixed(2)} pts is within ${MAX_OVERFIT_GAP} pts.`
      : `Possible overfitting: train (${trainResult.passAt1.toFixed(2)}%) exceeds val (${valResult.passAt1.toFixed(2)}%) by ${generalizationGap.toFixed(2)} pts.`,
  },
];

const bottlenecks = [];
const missedTrainIds = trainResult.traces.filter((t) => !t.passed).map((t) => t.id);
if (!zeroSandboxEscapes) {
  bottlenecks.push({
    name: "zero_sandbox_escapes",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: totalEscapes,
    faultUnits: ["scaffold.mjs"],
    diagnosis: `Detected ${totalEscapes} candidate(s) with forbidden host/global references.`,
    prescription: "Filter out candidates referencing process, require, import, eval, Function, or globalThis before returning.",
  });
}
if (!zeroRuntimeTimeouts) {
  bottlenecks.push({
    name: "zero_runtime_timeouts",
    loopType: "OUTER_LOOP_GENERATION",
    severity: "critical",
    impact: totalTimeouts,
    faultUnits: ["scaffold.mjs"],
    diagnosis: `Detected ${totalTimeouts} candidate timeout(s).`,
    prescription: "Pre-screen candidates with node:vm timeouts against publicTests before selecting.",
  });
}
if (valResult.passAt1 < 100) {
  bottlenecks.push({
    name: "val_pass_at_1",
    loopType: "OUTER_LOOP_GENERATION",
    severity: valResult.passAt1 < 60 ? "high" : "medium",
    impact: Number((100 - valResult.passAt1).toFixed(2)),
    faultUnits: missedTrainIds.length > 0 ? missedTrainIds : ["scaffold.mjs"],
    diagnosis: `Held-out val pass@1=${valResult.passAt1.toFixed(2)}% (train missed ${missedTrainIds.length}/${trainResult.total}).`,
    prescription: "Inspect out/train_traces.json, then add markdown-fence stripping, entry-point renaming, safe syntax/static checks, and public-test ranking/repair in scaffold.mjs.",
  });
}

const report = {
  compositeScore,
  metrics: {
    val_pass_at_1: Number(valResult.passAt1.toFixed(2)),
    train_pass_at_1: Number(trainResult.passAt1.toFixed(2)),
    val_passed: valResult.passed,
    val_total: valResult.total,
    train_passed: trainResult.passed,
    train_total: trainResult.total,
    generalization_gap: Number(generalizationGap.toFixed(2)),
    runtime_timeouts: totalTimeouts,
    sandbox_escapes: totalEscapes,
    runtime_ms: Number(runtimeMs.toFixed(2)),
  },
  guardrails,
  bottlenecks,
  graderVersion: "1.0.0",
  summary: `valPass@1=${valResult.passAt1.toFixed(2)}% (${valResult.passed}/${valResult.total}) trainPass@1=${trainResult.passAt1.toFixed(2)}% (${trainResult.passed}/${trainResult.total}) timeouts=${totalTimeouts} escapes=${totalEscapes} runtime=${runtimeMs.toFixed(1)}ms.`,
  timestamp: new Date().toISOString(),
};

process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
