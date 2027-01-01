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

const NEGATED_CLAUSE_REGEX = /\b(?:never|no|zero|without|avoid|not)\b[^.,;\n]*/gi;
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
  // but only strip bare inline text when it starts with an explicit negation word so bare noun
  // constraints (e.g. "background music") never hide an affirmed violation in the prompt body.
  const sortedNegatives = [...compiled.negativeConstraints].sort(
    (a, b) => b.length - a.length,
  );
  for (const clause of sortedNegatives) {
    working = stripLiteralInsensitive(working, `- ${clause}`);
    if (/^(?:never|no|zero|without|avoid|not)\b/i.test(clause)) {
      working = stripLiteralInsensitive(working, clause);
    }
  }
  return working;
}

function buildAffirmedText(textWithoutCompiledNegatives: string): string {
  return textWithoutCompiledNegatives.replace(NEGATED_CLAUSE_REGEX, " ");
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
  const promptLower = prompt.toLowerCase();

  const violations: GuardViolation[] = [];

  for (const defect of activeDefects) {
    for (const pattern of defect.forbiddenPatterns) {
      assertSafeRegexPattern(pattern, `forbiddenPattern on defect ${defect.id}`);
      const regex = new RegExp(pattern, "i");
      const match = regex.exec(affirmedText);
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
        defect.contextTriggers.some((trigger) => triggerMatchesPrompt(trigger, prompt));

      if (triggered) {
        for (const token of defect.requiredTokens) {
          const trimmed = token.trim();
          if (trimmed.length === 0) {
            continue;
          }
          if (!promptLower.includes(trimmed.toLowerCase())) {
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
