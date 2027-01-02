import type {
  CompiledGuardrails,
  Defect,
  DefectRegistry,
  GuardCheckResult,
  GuardVerdict,
  GuardViolation,
} from "../types.js";

export interface GuardOptions {
  scopes?: readonly string[];
  advisory?: boolean;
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

export function stripCompiledNegativeClauses(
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

const SENTENCE_SPLIT_REGEX = /(?:[.!?]+(?=\s|$)|\r?\n+)/g;
const QUOTE_SPAN_REGEX =
  /"[^"\r\n]+"|“[^”\r\n]+”|`[^`\r\n]+`|(?<!\w)'[^'\r\n]+'(?!\w)/g;
const CONTRAST_MARKER_REGEX =
  /\b(?:but|however|rather\s+than|instead\s+of|except|unless|although|though)\b/i;
const STRONG_EXCEPTION_MARKER_REGEX =
  /\b(?:rather\s+than|instead\s+of|except|unless|however|although|though)\b/i;
const DOUBLE_NEGATION_PREFIX_REGEX =
  /(?<![-\w])(?:don['’]t|doesn['’]t|didn['’]t|won['’]t|can['’]t|cannot|couldn['’]t|shouldn['’]t|wouldn['’]t|mustn['’]t|isn['’]t|aren['’]t|wasn['’]t|weren['’]t|haven['’]t|hasn['’]t|never|not|hardly|barely)\s+(?:really\s+|ever\s+|always\s+|completely\s+|entirely\s+|fully\s+)?(?:avoid|omit|exclude|forbid|prohibit|ban|not|never|free\s+of|devoid\s+of|absent\s+of|without)(?![-\w])/i;

function hasStackedDoubleNegationBeforeMatch(
  pattern: string,
  sourceText: string,
): { matchedText: string; index: number } | null {
  const regex = new RegExp(pattern, "gi");
  for (let m = regex.exec(sourceText); m !== null; m = regex.exec(sourceText)) {
    if (m[0].length === 0) {
      regex.lastIndex += 1;
      continue;
    }
    const { text: sentence, start: sentenceStart } = getContainingSentenceSpan(
      sourceText,
      m.index,
    );
    const localIdx = m.index - sentenceStart;
    const prefix = localIdx > 0 ? sentence.slice(0, localIdx) : "";
    const dn = DOUBLE_NEGATION_PREFIX_REGEX.exec(prefix);
    if (!dn) {
      continue;
    }
    // Skip if a clause delimiter splits the double negation from the match.
    const between = prefix.slice(dn.index + dn[0].length);
    CLAUSE_DELIMITER_REGEX.lastIndex = 0;
    if (CLAUSE_DELIMITER_REGEX.test(between)) {
      continue;
    }
    // Skip if the forbidden pattern itself contains a negation cue (e.g. "omit error handling").
    if (NEGATION_CUE_TEST_REGEX.test(m[0])) {
      continue;
    }
    return { matchedText: m[0], index: m.index };
  }
  return null;
}

function collectQuoteSpans(text: string): Array<[number, number]> {
  const spans: Array<[number, number]> = [];
  QUOTE_SPAN_REGEX.lastIndex = 0;
  for (let m = QUOTE_SPAN_REGEX.exec(text); m !== null; m = QUOTE_SPAN_REGEX.exec(text)) {
    spans.push([m.index, m.index + m[0].length]);
  }
  return spans;
}

function getContainingSentenceSpan(
  text: string,
  index: number,
): { text: string; start: number } {
  let start = 0;
  let end = text.length;
  SENTENCE_SPLIT_REGEX.lastIndex = 0;
  for (
    let m = SENTENCE_SPLIT_REGEX.exec(text);
    m !== null;
    m = SENTENCE_SPLIT_REGEX.exec(text)
  ) {
    const splitEnd = m.index + m[0].length;
    if (splitEnd <= index) {
      start = splitEnd;
    } else if (m.index >= index) {
      end = m.index;
      break;
    }
  }
  return { text: text.slice(start, end), start };
}

function getContainingSentence(text: string, index: number): string {
  return getContainingSentenceSpan(text, index).text;
}

function classifyForbiddenAmbiguity(
  pattern: string,
  affirmedText: string,
  sourceText: string,
): string[] {
  const reasons = new Set<string>();
  const globalRegex = new RegExp(pattern, "gi");
  const matches: Array<{ start: number; end: number; text: string }> = [];
  for (let m = globalRegex.exec(affirmedText); m !== null; m = globalRegex.exec(affirmedText)) {
    if (m[0].length === 0) {
      globalRegex.lastIndex += 1;
      continue;
    }
    matches.push({ start: m.index, end: m.index + m[0].length, text: m[0] });
  }
  if (matches.length === 0) {
    return [];
  }

  const quoteSpans = collectQuoteSpans(affirmedText);
  const allInsideQuotes = matches.every((m) =>
    quoteSpans.some(([qs, qe]) => m.start >= qs && m.end <= qe),
  );
  if (allInsideQuotes) {
    reasons.add("quoted_example");
    return [...reasons];
  }

  // Locate each unquoted match in the original sentence text for structural ambiguity signals.
  const sourceLower = sourceText.toLowerCase();
  const sentencesChecked = new Set<string>();
  let allSentencesAmbiguous = true;
  for (const m of matches) {
    const pos = sourceLower.indexOf(m.text.toLowerCase());
    const sentence = pos >= 0 ? getContainingSentence(sourceText, pos) : getContainingSentence(affirmedText, m.start);
    if (sentencesChecked.has(sentence)) {
      continue;
    }
    sentencesChecked.add(sentence);

    const maskedSentence = sentence.replace(POSITIVE_IDIOM_REGEX, " ");
    const negCueMatches = [...maskedSentence.matchAll(NEGATION_CUE_REGEX)];
    const postNegMatches = [...maskedSentence.matchAll(POST_POSITIONAL_NEGATION_REGEX)];
    const negCueCount = negCueMatches.length + postNegMatches.length;
    const hasContrast = CONTRAST_MARKER_REGEX.test(maskedSentence);
    const hasStrongException = STRONG_EXCEPTION_MARKER_REGEX.test(maskedSentence);

    let sentenceAmbiguous = false;
    if (hasContrast && negCueCount >= 1) {
      reasons.add("contrast_with_negation");
      sentenceAmbiguous = true;
    } else if (hasStrongException) {
      reasons.add("exception_clause");
      sentenceAmbiguous = true;
    }
    if (negCueCount >= 2) {
      reasons.add("double_negation");
      sentenceAmbiguous = true;
    }
    if (!sentenceAmbiguous) {
      allSentencesAmbiguous = false;
    }
  }

  return allSentencesAmbiguous ? [...reasons] : [];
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
  const reviewReasonSet = new Set<string>();
  let hasHardBlock = false;

  for (const defect of activeDefects) {
    for (const pattern of defect.forbiddenPatterns) {
      assertSafeRegexPattern(pattern, `forbiddenPattern on defect ${defect.id}`);
      const regex = new RegExp(pattern, "i");
      let effectiveAffirmed = affirmedText;
      let match = regex.exec(affirmedText);
      if (!match) {
        const rawMatch = regex.exec(withoutNegativeClauses);
        if (rawMatch && NEGATION_CUE_TEST_REGEX.test(rawMatch[0])) {
          effectiveAffirmed = buildAffirmedText(withoutNegativeClauses, pattern);
          match = regex.exec(effectiveAffirmed);
        }
      }
      if (match) {
        violations.push({
          defectId: defect.id,
          severity: defect.severity,
          rule: "forbidden_pattern",
          detail: `Matched forbidden pattern /${pattern}/i via "${match[0]}"`,
        });
        const ambiguityReasons = classifyForbiddenAmbiguity(
          pattern,
          effectiveAffirmed,
          withoutNegativeClauses,
        );
        if (ambiguityReasons.length > 0) {
          for (const r of ambiguityReasons) {
            reviewReasonSet.add(r);
          }
        } else {
          hasHardBlock = true;
        }
      } else {
        const dnMatch = hasStackedDoubleNegationBeforeMatch(
          pattern,
          withoutNegativeClauses,
        );
        if (dnMatch) {
          violations.push({
            defectId: defect.id,
            severity: defect.severity,
            rule: "forbidden_pattern",
            detail: `Matched forbidden pattern /${pattern}/i via "${dnMatch.matchedText}" (double negation)`,
          });
          reviewReasonSet.add("double_negation");
        }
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
            hasHardBlock = true;
          }
        }
      }
    }
  }

  let verdict: GuardVerdict;
  if (violations.length === 0) {
    verdict = "pass";
  } else if (hasHardBlock) {
    verdict = "block";
  } else {
    verdict = "needs_semantic_review";
  }
  const reviewReasons =
    reviewReasonSet.size > 0 ? [...reviewReasonSet] : undefined;
  const passed = options.advisory
    ? verdict !== "block"
    : verdict === "pass";

  return {
    passed,
    verdict,
    ...(reviewReasons ? { reviewReasons } : {}),
    violations,
    checkedDefects: activeDefects.length,
    scopes,
  };
}
