import type {
  CompiledGuardrails,
  Defect,
  DefectRegistry,
  GuardCheckResult,
  GuardViolation,
} from "../types.js";

export interface GuardOptions {
  scopes?: readonly string[];
}

// General English linguistic negation cues: multi-word phrases first so they match whole,
// followed by contractions (straight or curly apostrophe) and base lexical negators.
const NEGATION_CUE_SOURCE =
  "(?:" +
  "free\\s+of|devoid\\s+of|absent\\s+of|instead\\s+of|rather\\s+than|" +
  "don['’]t|doesn['’]t|didn['’]t|won['’]t|can['’]t|cannot|couldn['’]t|" +
  "shouldn['’]t|wouldn['’]t|mustn['’]t|isn['’]t|aren['’]t|wasn['’]t|weren['’]t|" +
  "haven['’]t|hasn['’]t|" +
  "never|no|zero|without|avoid|not|exclude|excluding|omit|omitting|" +
  "ban|banning|forbid|forbidding|prohibit|prohibiting" +
  ")";
const POSITIVE_IDIOM_SOURCE =
  "(?:not\\s+(?:only|just|merely)|no\\s+(?:problem|issue|harm|trouble)|nothing\\s+wrong\\s+with)";
const POSITIVE_IDIOM_REGEX = new RegExp(`\\b${POSITIVE_IDIOM_SOURCE}\\b`, "gi");
const POSITIVE_IDIOM_START_REGEX = new RegExp(`^${POSITIVE_IDIOM_SOURCE}\\b`, "i");
const HYPHENATED_FREE_REGEX = /\b[a-z0-9]+(?:-[a-z0-9]+)*-free\b/gi;
const CLAUSE_DELIMITER_REGEX = /\.(?=\s|$)|[,;:\r\n—–]| - /g;
const CLAUSE_REVERSAL_REGEX =
  /\b(?:but|however|yet|except|although|though)\b|\band\s+(?:keep|include|add|use|preserve|retain|enable|allow|make|play)\b/gi;
const NEGATION_CUE_REGEX = new RegExp(`(?<![-\\w])${NEGATION_CUE_SOURCE}(?![-\\w])`, "gi");
const NEGATION_CUE_TEST_REGEX = new RegExp(`(?<![-\\w])${NEGATION_CUE_SOURCE}(?![-\\w])`, "i");
const LEADING_NEGATION_CUE_REGEX = new RegExp(`^${NEGATION_CUE_SOURCE}(?![-\\w])`, "i");
const POST_POSITIONAL_NEGATION_REGEX =
  /\b(?:is|are)\s+(?:(?:strictly|explicitly|completely|hereby)\s+)?(?:prohibited|forbidden|disallowed|banned|excluded|omitted|not\s+allowed)\b/gi;
const TRAILING_NEGATION_WORD_REGEX =
  /\b(?:disallowed|prohibited|forbidden|banned)[.!]?$/i;
const MAX_REGEX_LENGTH = 256;
const QUANTIFIER_BRACE_REGEX = /^\{\d+(?:,\d*)?\}/;

function readBraceQuantifier(pattern: string, start: number): { length: number; repeating: boolean } | null {
  const match = QUANTIFIER_BRACE_REGEX.exec(pattern.slice(start));
  if (!match) {
    return null;
  }
  const token = match[0];
  const inner = token.slice(1, -1);
  if (!inner.includes(",")) {
    const exact = Number(inner);
    return { length: token.length, repeating: exact > 1 };
  }
  const [, maxStr] = inner.split(",");
  if (maxStr === undefined || maxStr === "") {
    return { length: token.length, repeating: true };
  }
  return { length: token.length, repeating: Number(maxStr) > 1 };
}

export function assertSafeRegexPattern(pattern: string, label = "regex"): void {
  if (pattern.length > MAX_REGEX_LENGTH) {
    throw new Error(
      `Unsafe ${label} pattern: length ${pattern.length} exceeds maximum of ${MAX_REGEX_LENGTH} characters.`,
    );
  }

  interface GroupFrame {
    hasQuantifier: boolean;
    hasAlternation: boolean;
  }
  const stack: GroupFrame[] = [];
  let inCharClass = false;

  for (let i = 0; i < pattern.length; i += 1) {
    const ch = pattern[i];
    if (ch === "\\") {
      const next = pattern[i + 1];
      if (!inCharClass && next !== undefined && next >= "1" && next <= "9") {
        throw new Error(
          `Unsafe ${label} pattern "${pattern}": backreferences (\\1..\\9) are not allowed.`,
        );
      }
      i += 1;
      continue;
    }

    if (inCharClass) {
      if (ch === "]") {
        inCharClass = false;
      }
      continue;
    }

    if (ch === "[") {
      inCharClass = true;
      continue;
    }

    if (ch === "(") {
      stack.push({ hasQuantifier: false, hasAlternation: false });
      continue;
    }

    if (ch === "|") {
      const top = stack[stack.length - 1];
      if (top) {
        top.hasAlternation = true;
      }
      continue;
    }

    if (ch === ")") {
      const frame = stack.pop();
      if (!frame) {
        continue;
      }
      const next = pattern[i + 1];
      let hasOuterQuantifier = false;
      let hasRepeatingQuantifier = false;
      let advance = 0;
      if (next === "+" || next === "*") {
        hasOuterQuantifier = true;
        hasRepeatingQuantifier = true;
        advance = 1;
      } else if (next === "?") {
        hasOuterQuantifier = true;
        advance = 1;
      } else if (next === "{") {
        const brace = readBraceQuantifier(pattern, i + 1);
        if (brace) {
          hasOuterQuantifier = true;
          hasRepeatingQuantifier = brace.repeating;
          advance = brace.length;
        }
      }

      if (hasOuterQuantifier && frame.hasQuantifier) {
        throw new Error(
          `Unsafe ${label} pattern "${pattern}": nested quantifiers are not allowed.`,
        );
      }
      if (hasRepeatingQuantifier && frame.hasAlternation) {
        throw new Error(
          `Unsafe ${label} pattern "${pattern}": repeated alternation groups are not allowed.`,
        );
      }

      if (hasOuterQuantifier) {
        i += advance;
        if (pattern[i + 1] === "?") {
          i += 1;
        }
        const parent = stack[stack.length - 1];
        if (parent) {
          parent.hasQuantifier = true;
        }
      } else if (frame.hasQuantifier) {
        const parent = stack[stack.length - 1];
        if (parent) {
          parent.hasQuantifier = true;
        }
      }
      continue;
    }

    if (ch === "+" || ch === "*") {
      const top = stack[stack.length - 1];
      if (top) {
        top.hasQuantifier = true;
      }
      if (pattern[i + 1] === "?") {
        i += 1;
      }
      continue;
    }

    if (ch === "{") {
      const brace = readBraceQuantifier(pattern, i);
      if (brace) {
        const top = stack[stack.length - 1];
        if (top) {
          top.hasQuantifier = true;
        }
        i += brace.length - 1;
        if (pattern[i + 1] === "?") {
          i += 1;
        }
      }
    }
  }

  try {
    void new RegExp(pattern, "i");
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new Error(`Invalid ${label} regex "${pattern}": ${detail}`);
  }
}

function normalizeScopes(scopes?: readonly string[]): string[] {
  if (!scopes || scopes.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const normalized: string[] = [];
  for (const raw of scopes) {
    const cleaned = raw.trim().toLowerCase();
    if (cleaned.length > 0 && !seen.has(cleaned)) {
      seen.add(cleaned);
      normalized.push(cleaned);
    }
  }
  return normalized;
}

function defectMatchesScopes(defect: Defect, activeScopes: readonly string[]): boolean {
  if (activeScopes.length === 0) {
    return true;
  }
  if (defect.scopes.length === 0) {
    return true;
  }
  const scopeSet = new Set(activeScopes);
  return defect.scopes.some((scope) => scopeSet.has(scope.trim().toLowerCase()));
}

function defectHasGuardrail(defect: Defect): boolean {
  return Boolean(
    defect.positiveConstraint?.trim() ||
      defect.negativeConstraint?.trim() ||
      defect.forbiddenPatterns.length > 0 ||
      defect.requiredTokens.length > 0,
  );
}

function deduplicateStrings(items: readonly string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of items) {
    const trimmed = raw.trim();
    if (trimmed.length === 0) {
      continue;
    }
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

function escapeRegExp(literal: string): string {
  return literal.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function stripLiteralInsensitive(text: string, literal: string): string {
  if (literal.length === 0) {
    return text;
  }
  return text.replace(new RegExp(escapeRegExp(literal), "gi"), " ");
}

function formatPromptBlock(
  positiveConstraints: readonly string[],
  negativeConstraints: readonly string[],
): string {
  if (positiveConstraints.length === 0 && negativeConstraints.length === 0) {
    return "";
  }
  const lines: string[] = ["## RSI Guardrails"];
  if (positiveConstraints.length > 0) {
    lines.push("### Must Include");
    for (const item of positiveConstraints) {
      lines.push(`- ${item}`);
    }
  }
  if (negativeConstraints.length > 0) {
    lines.push("### Must Avoid");
    for (const item of negativeConstraints) {
      lines.push(`- ${item}`);
    }
  }
  return lines.join("\n");
}

function splitConstraintClauses(raw?: string): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(";")
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

export function compileGuardrails(
  registry: DefectRegistry,
  options: GuardOptions = {},
): CompiledGuardrails {
  const scopes = normalizeScopes(options.scopes);
  const activeDefects = registry.defects.filter(
    (defect) => defectMatchesScopes(defect, scopes) && defectHasGuardrail(defect),
  );

  const positives: string[] = [];
  const negatives: string[] = [];
  const defectIds: string[] = [];

  for (const defect of activeDefects) {
    defectIds.push(defect.id);
    positives.push(...splitConstraintClauses(defect.positiveConstraint));
    negatives.push(...splitConstraintClauses(defect.negativeConstraint));
  }

  const positiveConstraints = deduplicateStrings(positives);
  const negativeConstraints = deduplicateStrings(negatives);
  const promptBlock = formatPromptBlock(positiveConstraints, negativeConstraints);

  return {
    scopes,
    defectIds,
    positiveConstraints,
    negativeConstraints,
    promptBlock,
  };
}

function stripCompiledNegativeClauses(
  prompt: string,
  compiled: CompiledGuardrails,
): string {
  let working = prompt;
  // Remove the full "### Must Avoid" section lines first so verbatim negative blocks round-trip cleanly.
  working = working.replace(/### Must Avoid\r?\n(?:- [^\r\n]*(?:\r?\n|$))*/gi, " ");
  // Also strip individual negative constraint strings longest-first in case they were pasted inline,
  // but only strip bare inline text when it starts with an explicit negation cue (excluding positive
  // idioms like "not only") or ends with a trailing ban predicate so bare noun constraints
  // (e.g. "background music") never hide an affirmed violation in the prompt body.
  const sortedNegatives = [...compiled.negativeConstraints].sort(
    (a, b) => b.length - a.length,
  );
  for (const clause of sortedNegatives) {
    working = stripLiteralInsensitive(working, `- ${clause}`);
    const isExplicitlyNegated =
      (!POSITIVE_IDIOM_START_REGEX.test(clause) &&
        LEADING_NEGATION_CUE_REGEX.test(clause)) ||
      TRAILING_NEGATION_WORD_REGEX.test(clause);
    if (isExplicitlyNegated) {
      working = stripLiteralInsensitive(working, clause);
    }
  }
  return working;
}

function collectProtectedRanges(
  clause: string,
  protectedPattern?: string,
): Array<[number, number]> {
  if (!protectedPattern) {
    return [];
  }
  const ranges: Array<[number, number]> = [];
  const regex = new RegExp(protectedPattern, "gi");
  for (let match = regex.exec(clause); match !== null; match = regex.exec(clause)) {
    if (match[0].length === 0) {
      regex.lastIndex += 1;
      continue;
    }
    ranges.push([match.index, match.index + match[0].length]);
  }
  return ranges;
}

function stripNegatedSpansInClause(
  clause: string,
  protectedPattern?: string,
): string {
  // 1. Post-positional predicates: "<subject> is/are prohibited|forbidden|disallowed|..."
  // Start after any preceding reversal conjunction inside the clause, and stop right after
  // the predicate so affirmed text after a conjunction stays intact.
  let working = clause;
  const postMatches = [...working.matchAll(POST_POSITIONAL_NEGATION_REGEX)];
  for (let i = postMatches.length - 1; i >= 0; i -= 1) {
    const match = postMatches[i];
    if (!match || match.index === undefined) {
      continue;
    }
    const predStart = match.index;
    const predEnd = predStart + match[0].length;
    let spanStart = 0;
    CLAUSE_REVERSAL_REGEX.lastIndex = 0;
    for (
      let rev = CLAUSE_REVERSAL_REGEX.exec(working);
      rev !== null && rev.index < predStart;
      rev = CLAUSE_REVERSAL_REGEX.exec(working)
    ) {
      spanStart = rev.index + rev[0].length;
    }
    working = `${working.slice(0, spanStart)} ${working.slice(predEnd)}`;
  }

  // When a forbidden pattern literally contains a negation word (e.g. "omit error handling"),
  // protect its matched spans so its own cue does not self-strip the violation, while still
  // allowing an earlier negation cue in the same clause (e.g. "Never omit error handling") to strip it.
  const protectedRanges = collectProtectedRanges(working, protectedPattern);

  // 2. Forward-scoping negation cues terminated at adversative/additive-reversal conjunctions.
  const out: string[] = [];
  let cursor = 0;
  NEGATION_CUE_REGEX.lastIndex = 0;
  for (
    let cue = NEGATION_CUE_REGEX.exec(working);
    cue !== null;
    cue = NEGATION_CUE_REGEX.exec(working)
  ) {
    if (cue.index < cursor) {
      continue;
    }
    const cueStart = cue.index;
    if (protectedRanges.some(([start, end]) => cueStart >= start && cueStart < end)) {
      continue;
    }
    out.push(working.slice(cursor, cueStart));
    out.push(" ");
    const afterCue = cueStart + cue[0].length;
    CLAUSE_REVERSAL_REGEX.lastIndex = afterCue;
    const rev = CLAUSE_REVERSAL_REGEX.exec(working);
    const spanEnd = rev ? rev.index : working.length;
    cursor = spanEnd;
    NEGATION_CUE_REGEX.lastIndex = spanEnd;
  }
  out.push(working.slice(cursor));
  return out.join("");
}

function buildAffirmedText(
  textWithoutCompiledNegatives: string,
  protectedPattern?: string,
): string {
  // Mask positive/non-negating idioms first so words like "not only" or "no problem" stay affirmed.
  let sentinel = "\u0000RSI_IDIOM_";
  while (textWithoutCompiledNegatives.includes(sentinel)) {
    sentinel += "_";
  }
  const preservedIdioms: string[] = [];
  let working = textWithoutCompiledNegatives.replace(POSITIVE_IDIOM_REGEX, (match) => {
    const token = `${sentinel}${preservedIdioms.length}\u0000`;
    preservedIdioms.push(match);
    return token;
  });

  // Strip hyphenated "-free" compound tokens (e.g., "watermark-free", "drop-shadow-free").
  working = working.replace(HYPHENATED_FREE_REGEX, " ");

  // Process each clause independently so punctuation and em/en dashes cleanly bound negation scope.
  const rebuilt: string[] = [];
  let cursor = 0;
  CLAUSE_DELIMITER_REGEX.lastIndex = 0;
  for (
    let delim = CLAUSE_DELIMITER_REGEX.exec(working);
    delim !== null;
    delim = CLAUSE_DELIMITER_REGEX.exec(working)
  ) {
    rebuilt.push(
      stripNegatedSpansInClause(working.slice(cursor, delim.index), protectedPattern),
    );
    rebuilt.push(delim[0]);
    cursor = delim.index + delim[0].length;
  }
  rebuilt.push(stripNegatedSpansInClause(working.slice(cursor), protectedPattern));
  working = rebuilt.join("");

  // Restore masked positive idioms verbatim.
  if (preservedIdioms.length > 0) {
    for (let i = 0; i < preservedIdioms.length; i += 1) {
      const original = preservedIdioms[i] ?? "";
      working = working.replace(`${sentinel}${i}\u0000`, original);
    }
  }
  return working;
}

function triggerMatchesPrompt(trigger: string, prompt: string): boolean {
  const trimmed = trigger.trim();
  if (trimmed.length === 0) {
    return false;
  }
  try {
    assertSafeRegexPattern(trimmed, "contextTrigger");
    return new RegExp(trimmed, "i").test(prompt);
  } catch {
    return prompt.toLowerCase().includes(trimmed.toLowerCase());
  }
}

export function checkPrompt(
  registry: DefectRegistry,
  prompt: string,
  options: GuardOptions = {},
): GuardCheckResult {
  const scopes = normalizeScopes(options.scopes);
  const compiled = compileGuardrails(registry, { scopes });
  const activeDefects = registry.defects.filter(
    (defect) => defectMatchesScopes(defect, scopes) && defectHasGuardrail(defect),
  );

  const withoutNegativeClauses = stripCompiledNegativeClauses(prompt, compiled);
  const affirmedText = buildAffirmedText(withoutNegativeClauses);
  const affirmedLower = affirmedText.toLowerCase();
  const promptLower = prompt.toLowerCase();

  const violations: GuardViolation[] = [];

  for (const defect of activeDefects) {
    for (const pattern of defect.forbiddenPatterns) {
      assertSafeRegexPattern(pattern, `forbiddenPattern on defect ${defect.id}`);
      const regex = new RegExp(pattern, "i");
      let match = regex.exec(affirmedText);
      if (!match) {
        const rawMatch = regex.exec(withoutNegativeClauses);
        if (rawMatch && NEGATION_CUE_TEST_REGEX.test(rawMatch[0])) {
          const patternAffirmed = buildAffirmedText(withoutNegativeClauses, pattern);
          match = regex.exec(patternAffirmed);
        }
      }
      if (match) {
        violations.push({
          defectId: defect.id,
          severity: defect.severity,
          rule: "forbidden_pattern",
          detail: `Matched forbidden pattern /${pattern}/i via "${match[0]}"`,
        });
      }
    }

    if (defect.requiredTokens.length > 0) {
      const triggered =
        defect.contextTriggers.length === 0 ||
        defect.contextTriggers.some((trigger) => triggerMatchesPrompt(trigger, affirmedText));

      if (triggered) {
        for (const token of defect.requiredTokens) {
          const trimmed = token.trim();
          if (trimmed.length === 0) {
            continue;
          }
          const tokenIsNegated =
            !POSITIVE_IDIOM_START_REGEX.test(trimmed) &&
            LEADING_NEGATION_CUE_REGEX.test(trimmed);
          const haystack = tokenIsNegated ? promptLower : affirmedLower;
          if (!haystack.includes(trimmed.toLowerCase())) {
            violations.push({
              defectId: defect.id,
              severity: defect.severity,
              rule: "missing_required_token",
              detail: `Missing required token "${trimmed}"`,
            });
          }
        }
      }
    }
  }

  return {
    passed: violations.length === 0,
    violations,
    checkedDefects: activeDefects.length,
    scopes,
  };
}
