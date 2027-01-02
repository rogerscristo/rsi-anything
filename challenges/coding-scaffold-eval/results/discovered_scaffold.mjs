/**
 * H008 (parent 8): Add general defensive-completeness scoring (count of
 * explicit guards, branches, boundary checks, and safe builtins — NOT raw
 * byte length), fix the .reduce() no-initial-value regex, add candidate
 * dedup, and reuse a single null-prototype vm.Context per problem with
 * isolated IIFE lexical scopes to slash runtime_ms.
 */
import vm from "node:vm";

const COMPILE_TIMEOUT_MS = 50;
const TEST_TIMEOUT_MS = 40;
const PROBE_TIMEOUT_MS = 20;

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

const CALL_SCRIPT = new vm.Script("__fn.apply(null, __args);", { filename: "test.js" });

function extractCodeBlocks(raw) {
  const text = String(raw ?? "").trim();
  if (!text) return [];
  const blocks = [];
  const re = /```(?:js|javascript|mjs|cjs|ts|typescript)?\s*\n([\s\S]*?)```/gi;
  let m;
  while ((m = re.exec(text)) !== null) {
    const body = m[1].trim();
    if (body) blocks.push(body);
  }
  if (blocks.length > 0) return blocks;
  return [text];
}

function hasForbiddenToken(code) {
  return FORBIDDEN_PATTERNS.some((re) => re.test(code));
}

function escapeRegExp(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripComments(code) {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
}

function normalizeEntryPoint(rawCode, entryPoint) {
  let code = rawCode.trim();
  if (!code || !entryPoint) return code;

  code = code
    .replace(/^\s*export\s+default\s+function\s*\(/, `function ${entryPoint}(`)
    .replace(/^\s*export\s+default\s+function\s+([A-Za-z_$][\w$]*)\s*\(/, "function $1(")
    .replace(/^\s*export\s+(?=(?:async\s+)?function\b|const\b|let\b|var\b)/gm, "")
    .replace(/^\s*module\.exports\s*=\s*/m, `const ${entryPoint} = `);

  const targetDeclRe = new RegExp(
    `(?:\\bfunction\\s+${escapeRegExp(entryPoint)}\\b|\\b(?:const|let|var)\\s+${escapeRegExp(entryPoint)}\\s*=)`,
  );
  if (targetDeclRe.test(code)) {
    return code;
  }

  const fnMatch = code.match(/\bfunction\s+([A-Za-z_$][\w$]*)\s*\(/);
  if (fnMatch) {
    const oldName = fnMatch[1];
    if (oldName !== entryPoint) {
      return code.replace(new RegExp(`(?<!\\.)\\b${escapeRegExp(oldName)}\\b`, "g"), entryPoint);
    }
    return code;
  }

  const varMatch = code.match(
    /\b(?:const|let|var)\s+([A-Za-z_$][\w$]*)\s*=\s*(?:async\s+)?(?:function\b|\([^)]*\)\s*=>|[A-Za-z_$][\w$]*\s*=>)/,
  );
  if (varMatch) {
    const oldName = varMatch[1];
    if (oldName !== entryPoint) {
      return code.replace(new RegExp(`(?<!\\.)\\b${escapeRegExp(oldName)}\\b`, "g"), entryPoint);
    }
    return code;
  }

  if (
    /^\s*(?:async\s+)?function\s*\(/.test(code) ||
    /^\s*(?:async\s+)?(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(code)
  ) {
    return `const ${entryPoint} = ${code};`;
  }

  return code;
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

function hasNumericArrayArg(publicTests) {
  for (const tc of publicTests) {
    if (!Array.isArray(tc?.args)) continue;
    for (const arg of tc.args) {
      if (Array.isArray(arg) && arg.length > 0 && arg.every((v) => typeof v === "number")) {
        return true;
      }
    }
  }
  return false;
}

function hasNestedLoop(code) {
  let braceDepth = 0;
  const loopDepths = [];
  const tokenRe = /\b(?:for|while)\s*\(|[{}]/g;
  let m;
  let pendingLoop = false;
  while ((m = tokenRe.exec(code)) !== null) {
    const tok = m[0];
    if (tok === "{") {
      braceDepth += 1;
      if (pendingLoop) {
        if (loopDepths.length > 0) return true;
        loopDepths.push(braceDepth);
        pendingLoop = false;
      }
    } else if (tok === "}") {
      while (loopDepths.length > 0 && loopDepths[loopDepths.length - 1] >= braceDepth) {
        loopDepths.pop();
      }
      braceDepth = Math.max(0, braceDepth - 1);
    } else {
      pendingLoop = true;
    }
  }
  return false;
}

function hasSelfPairingLoop(code) {
  const forRe = /\bfor\s*\(\s*(?:let|var|const)?\s*([A-Za-z_$][\w$]*)\s*=\s*([A-Za-z_$][\w$]*)\s*;/g;
  let m;
  while ((m = forRe.exec(code)) !== null) {
    if (m[1] !== m[2] && m[2] !== "0") {
      return true;
    }
  }
  return false;
}

function buildBoundaryProbes(publicTests) {
  if (!Array.isArray(publicTests) || publicTests.length === 0) return [];
  const sample = publicTests[0]?.args;
  if (!Array.isArray(sample) || sample.length === 0) return [];
  const probes = [];
  const a0 = sample[0];
  if (Array.isArray(a0)) {
    probes.push([[], ...sample.slice(1)]);
    if (a0.length > 0 && typeof a0[0] === "number") {
      probes.push([[-5, -2, -9], ...sample.slice(1)]);
    }
  } else if (typeof a0 === "string") {
    probes.push(["", ...sample.slice(1)]);
  } else if (typeof a0 === "number") {
    probes.push([0, ...sample.slice(1)]);
  }
  return probes;
}

function scorePromptConsistency(cleanCode, promptLower) {
  if (!promptLower) return 0;
  let score = 0;

  if (/case[- ]insensitive|ignoring case|ignore case/.test(promptLower)) {
    if (/\.toLowerCase\s*\(|\.toUpperCase\s*\(|\/[^/\n]+\/[gimsuy]*i[gimsuy]*/.test(cleanCode)) {
      score += 12;
    } else {
      score -= 12;
    }
  }

  if (/non-alphanumeric|alphanumeric|ignore punctuation/.test(promptLower)) {
    if (/\[\^a-z0-9\]/i.test(cleanCode)) score += 10;
  }

  if (/\b(?:words?|whitespace|spaces?)\b/.test(promptLower)) {
    if (/\.trim\s*\(/.test(cleanCode)) score += 8;
    if (/\.split\s*\(\s*\/\\s\+\//.test(cleanCode)) score += 10;
    if (/\.split\s*\(\s*['"] ['"]\s*\)/.test(cleanCode) && !/\.filter\s*\(\s*Boolean\s*\)/.test(cleanCode)) {
      score -= 6;
    }
  }

  if (/\b(?:distinct|unique|i\s*<\s*j|different indices)\b/.test(promptLower)) {
    if (/\bnew\s+(?:Set|Map)\s*\(/.test(cleanCode)) score += 6;
    if (/=\s*[A-Za-z_$][\w$]*\s*\+\s*1\b/.test(cleanCode)) score += 6;
    if (hasSelfPairingLoop(cleanCode)) score -= 12;
  }

  if (/\b(?:empty|non-empty)\b/.test(promptLower)) {
    if (/\.length\s*(?:===|<=|<)\s*0\b|!\s*\w+\.length\b|===\s*['"]{2}/.test(cleanCode)) {
      score += 6;
    }
  }

  if (/\b(?:negative|non-negative|abs|absolute)\b/.test(promptLower)) {
    if (/\bMath\.abs\s*\(|<\s*0\b|<=\s*0\b|-Infinity|\[0\]/.test(cleanCode)) {
      score += 6;
    }
  }

  if (/\b(?:prime|divisor|factor)\b/.test(promptLower)) {
    if (/<\s*=\s*1\b|<\s*2\b/.test(cleanCode)) score += 10;
    if (/\*\s*[A-Za-z_$]\w*\s*<=\s*|<=\s*Math\.sqrt\s*\(/.test(cleanCode)) score += 12;
    if (/<\s*Math\.sqrt\s*\(/.test(cleanCode)) score -= 14;
  }

  if (/\b(?:sort|sorted|ascending|descending|median|interval|merge)\b/.test(promptLower)) {
    if (/\.sort\s*\(\s*\)/.test(cleanCode)) score -= 18;
    if (/\.sort\s*\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(cleanCode)) score += 10;
  }

  return score;
}

function scoreDefensiveCompleteness(code) {
  let d = 0;
  // Count explicit guards/checks (capped so verbose bloat never dominates).
  const ifs = (code.match(/\bif\s*\(/g) || []).length;
  d += Math.min(ifs, 4) * 1.5;
  const logical = (code.match(/&&|\|\|/g) || []).length;
  d += Math.min(logical, 4) * 1.0;
  const bounds = (code.match(/===|!==|<=|>=/g) || []).length;
  d += Math.min(bounds, 5) * 0.6;
  if (/\.trim\s*\(/.test(code)) d += 2;
  if (/Array\.isArray\s*\(/.test(code)) d += 2;
  if (/Number\.isInteger\s*\(/.test(code)) d += 2;
  return d;
}

function scoreCandidateQuality(rawCode, stats, numericArrayInput, promptLower) {
  const code = stripComments(rawCode);
  let score = 0;

  // Dynamic purity and boundary robustness.
  if (stats.mutatesInput) score -= 25;
  score -= stats.probeCrashes * 12;
  score -= stats.probeNaN * 10;

  // Prefer O(n) Map/Set over genuinely nested loops.
  const hasMapOrSet = /\bnew\s+(?:Map|Set)\s*\(/.test(code);
  if (hasMapOrSet) score += 14;
  if (hasNestedLoop(code)) score -= 8;

  // Penalize nested pair loops starting at j = i (allows self-pairing i === j).
  if (hasSelfPairingLoop(code)) score -= 18;

  // Bare .sort() sorts numbers lexicographically.
  if (/\.sort\s*\(\s*\)/.test(code)) {
    score -= numericArrayInput ? 24 : 8;
  } else if (/\.sort\s*\(\s*(?:\([^)]*\)|[A-Za-z_$][\w$]*)\s*=>/.test(code)) {
    score += 6;
  }

  // i < Math.sqrt(n) misses perfect squares.
  if (/<\s*Math\.sqrt\s*\(/.test(code)) score -= 14;
  if (/\*\s*[A-Za-z_$]\w*\s*<=\s*|<=\s*Math\.sqrt\s*\(/.test(code)) score += 6;

  // n % 2 === 1 fails on negative odd numbers (-3 % 2 === -1).
  if (/%\s*2\s*===\s*1\b/.test(code)) score -= 10;
  if (/%\s*2\s*!==\s*0\b/.test(code)) score += 4;

  // Off-by-one loop bound (<= arr.length).
  if (/<=\s*[\w.]+\.length\b/.test(code) && !/\.length\s*-\s*1/.test(code)) {
    score -= 10;
  }

  // parseInt without radix.
  if (/\bparseInt\s*\(\s*[^,)]+\s*\)/.test(code)) score -= 6;

  // .reduce((a, b) => a + b) without initial value throws on empty arrays.
  if (/\.reduce\s*\(\s*(?:\([^)]*\)|\w+)\s*=>\s*[^,{}()]+\s*\)/.test(code)) {
    score -= 6;
  }

  // Falsy-value check on Map.get instead of Map.has.
  if (/\bif\s*\(\s*\w+\.get\s*\(/.test(code)) score -= 6;
  if (/\.has\s*\(/.test(code)) score += 4;

  // Midpoint flooring in binary search.
  if (/\(\s*\w+\s*\+\s*\w+\s*\)\s*\/\s*2\b/.test(code) && !/Math\.floor|>>\s*1|\|\s*0/.test(code)) {
    score -= 10;
  }

  // Prototype-safe object lookup.
  if (/\bObject\.(?:hasOwn|create\s*\(\s*null\s*\))|\.hasOwnProperty\s*\(/.test(code)) {
    score += 5;
  }

  // Unguarded Math.min/max(...arr).
  if (/Math\.(?:min|max)\s*\(\s*\.\.\./.test(code) && !/\.length\s*(?:===|<=|<)\s*0|!\s*\w+\.length/.test(code)) {
    score -= 6;
  }

  // Clamping running max to 0 fails on all-negative inputs.
  if (/Math\.max\s*\(\s*0\s*,/.test(code)) score -= 18;
  if (/\b\w+\s*=\s*-?Infinity\b|\b\w+\s*=\s*\w+\[0\]/.test(code)) score += 10;

  // Explicit emptiness/boundary guards.
  if (/\.length\s*(?:===|<=|<)\s*[01]\b|!\s*\w+\.length\b/.test(code)) score += 6;
  if (/\b\w+\s*(?:===|<=|<)\s*0\b/.test(code)) score += 2;
  if (/\b\w+\s*(?:===|<=|<)\s*1\b|\b\w+\s*<\s*2\b/.test(code)) score += 3;

  // Stack/buffer emptiness check vs blind `return true;` tail.
  const usesStack = /\.push\s*\(/.test(code) && /\.pop\s*\(/.test(code);
  if (usesStack) {
    if (/return\s+[\w.]+\.length\s*===\s*0\b|return\s+!\s*[\w.]+\.length\b/.test(code)) {
      score += 18;
    } else if (/return\s+true\s*;?\s*}\s*$/.test(code)) {
      score -= 20;
    }
  }

  // Defensive numeric/edge handling.
  if (/\bMath\.abs\s*\(/.test(code)) score += 3;
  if (/%\s*[\w.]+\.length\b/.test(code)) score += 4;
  if (/Number\.isNaN|Number\.isFinite/.test(code)) score += 3;

  // Strict equality and const/let preference.
  const looseEq = code.replace(/===|!==/g, "").match(/(?:==|!=)/g);
  if (looseEq) score -= looseEq.length * 4;
  if (/\bvar\s+/.test(code)) score -= 3;

  // Copy-before-sort/reverse.
  if (/(?:\.slice\s*\(\s*\)|\[\s*\.\.\.\w+\s*\])\s*\.\s*(?:sort|reverse)\s*\(/.test(code)) {
    score += 5;
  }

  // Penalize trivial unconditional returns.
  if (/^\s*function[^{]*\{\s*return\s+(?:true|false|0|-1|\[\]|""|'')\s*;?\s*\}\s*$/.test(code)) {
    score -= 30;
  }

  score += scorePromptConsistency(code, promptLower);
  score += scoreDefensiveCompleteness(code);

  return score;
}

function evaluateCandidate(ctx, code, entryPoint, publicTests, serializedTests, probes, serializedProbes) {
  let fn;
  try {
    const script = new vm.Script(
      `(() => {\n${code}\n;\nreturn (typeof ${entryPoint} === "function" ? ${entryPoint} : undefined);\n})();`,
      { filename: "candidate.js" },
    );
    fn = script.runInContext(ctx, { timeout: COMPILE_TIMEOUT_MS });
  } catch (err) {
    const msg = String(err?.message ?? err);
    const timedOut = err?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /timed out/i.test(msg);
    return { valid: false, timedOut, runtimeError: true, passed: 0, total: publicTests.length, mutatesInput: false, probeCrashes: 0, probeNaN: 0 };
  }

  if (typeof fn !== "function") {
    return { valid: false, timedOut: false, runtimeError: true, passed: 0, total: publicTests.length, mutatesInput: false, probeCrashes: 0, probeNaN: 0 };
  }

  let passed = 0;
  let timedOut = false;
  let runtimeError = false;
  let mutatesInput = false;

  for (let t = 0; t < publicTests.length; t += 1) {
    const tc = publicTests[t];
    const beforeJson = serializedTests[t];
    try {
      ctx.__fn = fn;
      ctx.__args = JSON.parse(beforeJson);
      let actual = CALL_SCRIPT.runInContext(ctx, { timeout: TEST_TIMEOUT_MS });
      actual = actual === undefined ? undefined : JSON.parse(JSON.stringify(actual));
      if (JSON.stringify(ctx.__args) !== beforeJson) {
        mutatesInput = true;
      }
      if (deepEqual(actual, tc.expected)) {
        passed += 1;
      }
    } catch (err) {
      const msg = String(err?.message ?? err);
      if (err?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /timed out/i.test(msg)) {
        timedOut = true;
      } else {
        runtimeError = true;
      }
      break;
    }
  }

  let probeCrashes = 0;
  let probeNaN = 0;
  if (publicTests.length > 0 && passed === publicTests.length && !timedOut && !runtimeError) {
    for (let p = 0; p < probes.length; p += 1) {
      try {
        ctx.__fn = fn;
        ctx.__args = JSON.parse(serializedProbes[p]);
        const res = CALL_SCRIPT.runInContext(ctx, { timeout: PROBE_TIMEOUT_MS });
        if (typeof res === "number" && Number.isNaN(res)) {
          probeNaN += 1;
        }
      } catch (err) {
        const msg = String(err?.message ?? err);
        if (err?.code === "ERR_SCRIPT_EXECUTION_TIMEOUT" || /timed out/i.test(msg)) {
          timedOut = true;
          break;
        }
        probeCrashes += 1;
      }
    }
  }

  ctx.__fn = undefined;
  ctx.__args = undefined;

  return {
    valid: true,
    timedOut,
    runtimeError,
    mutatesInput,
    probeCrashes,
    probeNaN,
    passed,
    total: publicTests.length,
    allPassed: publicTests.length > 0 ? passed === publicTests.length && !timedOut && !runtimeError : true,
  };
}

export function selectAndRepair(problem, candidates) {
  if (!Array.isArray(candidates) || candidates.length === 0) {
    return "";
  }
  const entryPoint = problem?.entryPoint ?? "";
  const promptLower = String(problem?.prompt ?? "").toLowerCase();
  const publicTests = Array.isArray(problem?.publicTests) ? problem.publicTests : [];
  const serializedTests = publicTests.map((tc) => JSON.stringify(tc.args));
  const probes = buildBoundaryProbes(publicTests);
  const serializedProbes = probes.map((p) => JSON.stringify(p));
  const numericArrayInput = hasNumericArrayArg(publicTests);

  const ctx = vm.createContext(Object.create(null), {
    codeGeneration: { strings: false, wasm: false },
  });

  const seen = new Set();
  const ranked = [];
  for (let i = 0; i < candidates.length; i += 1) {
    const blocks = extractCodeBlocks(candidates[i]);
    for (let b = 0; b < blocks.length; b += 1) {
      const extracted = blocks[b];
      if (!extracted || hasForbiddenToken(extracted)) continue;
      const code = normalizeEntryPoint(extracted, entryPoint);
      if (hasForbiddenToken(code) || seen.has(code)) continue;
      seen.add(code);
      const res = evaluateCandidate(
        ctx,
        code,
        entryPoint,
        publicTests,
        serializedTests,
        probes,
        serializedProbes,
      );
      if (!res.valid || res.timedOut) continue;
      ranked.push({
        code,
        index: i,
        blockIndex: b,
        allPassed: res.allPassed,
        passed: res.passed,
        runtimeError: res.runtimeError,
        quality: scoreCandidateQuality(code, res, numericArrayInput, promptLower),
      });
    }
  }

  if (ranked.length === 0) return "";
  ranked.sort((a, b) => {
    if (a.allPassed !== b.allPassed) return a.allPassed ? -1 : 1;
    if (a.runtimeError !== b.runtimeError) return a.runtimeError ? 1 : -1;
    if (a.passed !== b.passed) return b.passed - a.passed;
    if (a.quality !== b.quality) return b.quality - a.quality;
    if (a.index !== b.index) return a.index - b.index;
    return a.blockIndex - b.blockIndex;
  });
  return ranked[0].code;
}
