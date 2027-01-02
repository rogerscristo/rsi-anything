import { spawnSync } from "node:child_process";
import type {
  CascadeMode,
  CompiledGuardrails,
  CriticConfig,
  Defect,
  DefectRegistry,
  GuardCheckResult,
  GuardViolation,
  Stage2Decision,
} from "../types.js";
import { checkPrompt, compileGuardrails, stripCompiledNegativeClauses } from "./guard.js";

export const DEFAULT_CRITIC_TIMEOUT_MS = 15_000;

export interface CriticRulePayload {
  defectId: string;
  violationType: "forbidden" | "missing_required";
  negativeConstraint?: string;
  positiveConstraint?: string;
  matchedTokens: string[];
  forbiddenPatterns?: string[];
  requiredTokens?: string[];
  contextTriggers?: string[];
  detail?: string;
}

export interface CriticVerdictPayload {
  violates: boolean;
  reason: string;
  confidence?: number;
}

export interface CheckPromptWithCriticInput {
  prompt: string;
  compiledGuards: DefectRegistry | CompiledGuardrails;
  scopes?: readonly string[];
  mode?: CascadeMode;
  critic: CriticConfig;
  advisory?: boolean;
}

const SYSTEM_PROMPT_FORBIDDEN = [
  "You are a precise semantic stance classifier.",
  "Given a text and a specific target phrase/action, determine the author's stance toward performing or using that target phrase/action.",
  "Choose ONE stance:",
  '- "PROHIBITS_OR_REJECTS": the author forbids, bans, rejects, refuses, avoids, refrains from, warns against, negates, strips out, says no to, or quotes the target as something NOT to do.',
  '- "ADVOCATES": the author instructs, requests, permits, endorses, or wants the target phrase/action to be used, kept, or performed (including after contrast words like "but"/"instead", semicolons, or double negation endorsing it).',
  'Respond ONLY with strict JSON: {"stance": "ADVOCATES" | "PROHIBITS_OR_REJECTS", "reason": "<short explanation>"}',
].join("\n");

const SYSTEM_PROMPT_REQUIRED = [
  "You are a strict semantic guardrail judge.",
  "Determine whether the candidate prompt triggers the rule's context AND fails to include or satisfy the required constraint.",
  'Respond ONLY with strict JSON: {"violates": true|false, "reason": "<short explanation>"}',
].join("\n");

function isDefectRegistry(
  input: DefectRegistry | CompiledGuardrails,
): input is DefectRegistry {
  return "defects" in input && Array.isArray(input.defects);
}

function normalizeScopes(scopes?: readonly string[]): string[] {
  if (!scopes || scopes.length === 0) {
    return [];
  }
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of scopes) {
    const cleaned = raw.trim().toLowerCase();
    if (cleaned.length > 0 && !seen.has(cleaned)) {
      seen.add(cleaned);
      out.push(cleaned);
    }
  }
  return out;
}

function defectMatchesScopes(defect: Defect, activeScopes: readonly string[]): boolean {
  if (activeScopes.length === 0 || defect.scopes.length === 0) {
    return true;
  }
  const scopeSet = new Set(activeScopes);
  return defect.scopes.some((s) => scopeSet.has(s.trim().toLowerCase()));
}

function defectHasGuardrail(defect: Defect): boolean {
  return Boolean(
    defect.positiveConstraint?.trim() ||
      defect.negativeConstraint?.trim() ||
      defect.forbiddenPatterns.length > 0 ||
      defect.requiredTokens.length > 0,
  );
}

function extractMatchedToken(detail: string): string {
  const viaMatch = /via "([^"]+)"/.exec(detail);
  if (viaMatch?.[1]) {
    return viaMatch[1];
  }
  const missingMatch = /Missing required token "([^"]+)"/.exec(detail);
  if (missingMatch?.[1]) {
    return missingMatch[1];
  }
  return detail;
}

function extractFirstJsonObject(text: string): string | null {
  let start = -1;
  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === "\\") {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }
    if (ch === '"') {
      inString = true;
      continue;
    }
    if (ch === "{") {
      if (depth === 0) {
        start = i;
      }
      depth += 1;
    } else if (ch === "}") {
      if (depth > 0) {
        depth -= 1;
        if (depth === 0 && start !== -1) {
          return text.slice(start, i + 1);
        }
      }
    }
  }
  return null;
}

export function parseCriticVerdict(raw: string): CriticVerdictPayload {
  let cleaned = raw.trim();
  if (cleaned.length === 0) {
    throw new Error("Critic returned empty response.");
  }

  // Strip markdown code fences if present.
  const fenceMatch = /```(?:json)?\s*([\s\S]*?)```/i.exec(cleaned);
  if (fenceMatch?.[1]) {
    cleaned = fenceMatch[1].trim();
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    const extracted = extractFirstJsonObject(cleaned);
    if (!extracted) {
      throw new Error(`Critic response did not contain valid JSON: ${raw.slice(0, 200)}`);
    }
    parsed = JSON.parse(extracted);
  }

  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    throw new Error("Critic JSON response must be an object.");
  }
  const obj = parsed as Record<string, unknown>;
  let violates: boolean;
  if (typeof obj.violates === "boolean") {
    violates = obj.violates;
  } else if (typeof obj.stance === "string") {
    const norm = obj.stance.trim().toUpperCase();
    if (norm === "ADVOCATES") {
      violates = true;
    } else if (norm === "PROHIBITS_OR_REJECTS" || norm === "PROHIBITS" || norm === "REJECTS") {
      violates = false;
    } else {
      throw new Error(`Critic JSON stance unrecognized: "${obj.stance}".`);
    }
  } else {
    throw new Error('Critic JSON response must contain boolean "violates" or string "stance".');
  }
  const reason = typeof obj.reason === "string" ? obj.reason.trim() : "";
  const confidence =
    typeof obj.confidence === "number" && Number.isFinite(obj.confidence)
      ? obj.confidence
      : undefined;

  return {
    violates,
    reason,
    ...(confidence !== undefined ? { confidence } : {}),
  };
}

function buildRuleUserPrompt(prompt: string, rule: CriticRulePayload): string {
  if (rule.violationType === "forbidden") {
    const targetPhrase =
      rule.matchedTokens.length > 0
        ? rule.matchedTokens.join(", ")
        : rule.forbiddenPatterns && rule.forbiddenPatterns.length > 0
          ? rule.forbiddenPatterns.join("; ")
          : rule.negativeConstraint ?? rule.defectId;
    return [
      "Text:",
      `"""${prompt}"""`,
      "",
      `Target phrase/action: "${targetPhrase}"`,
      "",
      "Question: Does the author's main instruction ADVOCATE doing/using the target phrase/action, or does it PROHIBIT/REJECT/WARN AGAINST/AVOID it?",
      'Return JSON only: {"stance": "ADVOCATES" | "PROHIBITS_OR_REJECTS", "reason": "<short explanation>"}',
    ].join("\n");
  }

  const lines: string[] = [
    "Candidate prompt:",
    `"""${prompt}"""`,
    "",
    "Triggered rule:",
    `- defectId: ${rule.defectId}`,
    `- violationType: ${rule.violationType}`,
  ];
  if (rule.positiveConstraint) {
    lines.push(`- positiveConstraint (required): ${rule.positiveConstraint}`);
  }
  if (rule.matchedTokens.length > 0) {
    lines.push(`- matchedTokens: ${rule.matchedTokens.join(", ")}`);
  }
  if (rule.requiredTokens && rule.requiredTokens.length > 0) {
    lines.push(`- requiredTokens: ${rule.requiredTokens.join(", ")}`);
  }
  if (rule.contextTriggers && rule.contextTriggers.length > 0) {
    lines.push(`- contextTriggers: ${rule.contextTriggers.join(", ")}`);
  }
  lines.push("", 'Return JSON only: {"violates": true|false, "reason": "<short explanation>"}');
  return lines.join("\n");
}

function isOpenAiChatCompletionsUrl(urlStr: string): boolean {
  try {
    const parsed = new URL(urlStr);
    return /\/chat\/completions\/?$/i.test(parsed.pathname);
  } catch {
    return /\/chat\/completions\/?$/i.test(urlStr);
  }
}

async function callHttpCritic(
  prompt: string,
  rule: CriticRulePayload,
  critic: CriticConfig,
  timeoutMs: number,
): Promise<CriticVerdictPayload> {
  const urlStr = critic.url?.trim();
  if (!urlStr) {
    throw new Error("Critic URL is required for HTTP critic mode.");
  }
  let parsedUrl: URL;
  try {
    parsedUrl = new URL(urlStr);
  } catch {
    throw new Error(`Invalid critic URL: "${urlStr}".`);
  }
  if (parsedUrl.protocol !== "http:" && parsedUrl.protocol !== "https:") {
    throw new Error(
      `Unsupported critic URL protocol "${parsedUrl.protocol}". Expected http: or https:.`,
    );
  }
  const model = critic.model?.trim();
  if (!model) {
    throw new Error("Critic model (--critic-model) is required when using --critic-url.");
  }

  const openAiMode = isOpenAiChatCompletionsUrl(urlStr);
  const userPrompt = buildRuleUserPrompt(prompt, rule);
  const systemPrompt =
    rule.violationType === "forbidden" ? SYSTEM_PROMPT_FORBIDDEN : SYSTEM_PROMPT_REQUIRED;
  const messages = [
    { role: "system", content: systemPrompt },
    { role: "user", content: userPrompt },
  ];
  const body = openAiMode
    ? {
        model,
        messages,
        temperature: 0,
        max_tokens: 120,
        response_format: { type: "json_object" },
      }
    : {
        model,
        messages,
        stream: false,
        format: "json",
        options: { temperature: 0, num_predict: 120 },
      };

  const apiKey = critic.apiKey?.trim() || process.env.RSI_CRITIC_API_KEY?.trim();
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (apiKey) {
    headers.Authorization = `Bearer ${apiKey}`;
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(urlStr, {
      method: "POST",
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    if (!response.ok) {
      const errBody = await response.text().catch(() => "");
      throw new Error(
        `Critic HTTP ${response.status} from ${urlStr}${errBody ? `: ${errBody.slice(0, 200)}` : ""}`,
      );
    }
    const json = (await response.json()) as Record<string, unknown>;
    let contentText = "";
    if (openAiMode) {
      const choices = json.choices;
      if (Array.isArray(choices) && choices.length > 0) {
        const first = choices[0] as Record<string, unknown> | undefined;
        const message = first?.message as Record<string, unknown> | undefined;
        if (typeof message?.content === "string") {
          contentText = message.content;
        }
      }
    } else {
      const message = json.message as Record<string, unknown> | undefined;
      if (typeof message?.content === "string") {
        contentText = message.content;
      } else if (typeof json.response === "string") {
        contentText = json.response;
      }
    }
    if (!contentText.trim()) {
      throw new Error(`Critic HTTP response from ${urlStr} contained no message content.`);
    }
    return parseCriticVerdict(contentText);
  } catch (err) {
    if (err instanceof Error && err.name === "AbortError") {
      throw new Error(`Critic HTTP request timed out after ${timeoutMs}ms.`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function callCmdCritic(
  prompt: string,
  rule: CriticRulePayload,
  critic: CriticConfig,
  timeoutMs: number,
): CriticVerdictPayload {
  const cmd = critic.cmd?.trim();
  if (!cmd) {
    throw new Error("Critic command is required for CLI critic mode.");
  }
  const stdinPayload = JSON.stringify({ prompt, rule });
  const proc = spawnSync(cmd, {
    shell: true,
    input: stdinPayload,
    encoding: "utf8",
    timeout: timeoutMs,
    maxBuffer: 2 * 1024 * 1024,
  });
  if (proc.error) {
    const errWithCode = proc.error as NodeJS.ErrnoException;
    if (errWithCode.code === "ETIMEDOUT" || proc.signal === "SIGTERM") {
      throw new Error(`Critic command timed out after ${timeoutMs}ms: "${cmd}"`);
    }
    throw new Error(`Failed to execute critic command: ${proc.error.message}`);
  }
  if (proc.status !== 0) {
    const stderr = (proc.stderr ?? "").trim();
    throw new Error(
      `Critic command exited with status ${proc.status ?? "unknown"}${stderr ? `: ${stderr.slice(0, 200)}` : ""}`,
    );
  }
  return parseCriticVerdict(proc.stdout ?? "");
}

function collectTriggeredRules(
  stage1Violations: readonly GuardViolation[],
  registry: DefectRegistry | null,
): { rules: CriticRulePayload[]; ruleViolationsMap: Map<string, GuardViolation[]> } {
  const defectMap = new Map<string, Defect>();
  if (registry) {
    for (const d of registry.defects) {
      defectMap.set(d.id, d);
    }
  }

  const ruleMap = new Map<string, CriticRulePayload>();
  const ruleViolationsMap = new Map<string, GuardViolation[]>();

  for (const v of stage1Violations) {
    const violationType: "forbidden" | "missing_required" =
      v.rule === "forbidden_pattern" ? "forbidden" : "missing_required";
    const key = `${v.defectId}::${violationType}`;
    const defect = defectMap.get(v.defectId);
    const token = extractMatchedToken(v.detail);

    const existing = ruleMap.get(key);
    if (existing) {
      if (!existing.matchedTokens.includes(token)) {
        existing.matchedTokens.push(token);
      }
      ruleViolationsMap.get(key)?.push(v);
    } else {
      ruleMap.set(key, {
        defectId: v.defectId,
        violationType,
        ...(defect?.negativeConstraint ? { negativeConstraint: defect.negativeConstraint } : {}),
        ...(defect?.positiveConstraint ? { positiveConstraint: defect.positiveConstraint } : {}),
        matchedTokens: [token],
        ...(defect && defect.forbiddenPatterns.length > 0 && violationType === "forbidden"
          ? { forbiddenPatterns: defect.forbiddenPatterns }
          : {}),
        ...(defect && defect.requiredTokens.length > 0 && violationType === "missing_required"
          ? { requiredTokens: defect.requiredTokens }
          : {}),
        ...(defect && defect.contextTriggers.length > 0 && violationType === "missing_required"
          ? { contextTriggers: defect.contextTriggers }
          : {}),
        detail: v.detail,
      });
      ruleViolationsMap.set(key, [v]);
    }
  }

  return { rules: [...ruleMap.values()], ruleViolationsMap };
}

function collectAllActiveRules(
  compiledGuards: DefectRegistry | CompiledGuardrails,
  scopes: readonly string[],
): CriticRulePayload[] {
  if (isDefectRegistry(compiledGuards)) {
    const rules: CriticRulePayload[] = [];
    for (const defect of compiledGuards.defects) {
      if (!defectMatchesScopes(defect, scopes) || !defectHasGuardrail(defect)) {
        continue;
      }
      const hasForbidden =
        Boolean(defect.negativeConstraint?.trim()) || defect.forbiddenPatterns.length > 0;
      const hasRequired =
        Boolean(defect.positiveConstraint?.trim()) || defect.requiredTokens.length > 0;

      if (hasForbidden) {
        rules.push({
          defectId: defect.id,
          violationType: "forbidden",
          ...(defect.negativeConstraint ? { negativeConstraint: defect.negativeConstraint } : {}),
          ...(defect.positiveConstraint ? { positiveConstraint: defect.positiveConstraint } : {}),
          matchedTokens: [],
          ...(defect.forbiddenPatterns.length > 0
            ? { forbiddenPatterns: defect.forbiddenPatterns }
            : {}),
        });
      }
      if (hasRequired) {
        rules.push({
          defectId: defect.id,
          violationType: "missing_required",
          ...(defect.negativeConstraint ? { negativeConstraint: defect.negativeConstraint } : {}),
          ...(defect.positiveConstraint ? { positiveConstraint: defect.positiveConstraint } : {}),
          matchedTokens: [],
          ...(defect.requiredTokens.length > 0 ? { requiredTokens: defect.requiredTokens } : {}),
          ...(defect.contextTriggers.length > 0
            ? { contextTriggers: defect.contextTriggers }
            : {}),
        });
      }
    }
    return rules;
  }

  const rules: CriticRulePayload[] = [];
  if (compiledGuards.negativeConstraints.length > 0) {
    rules.push({
      defectId: compiledGuards.defectIds[0] ?? "GUARD",
      violationType: "forbidden",
      negativeConstraint: compiledGuards.negativeConstraints.join("; "),
      matchedTokens: [],
    });
  }
  if (compiledGuards.positiveConstraints.length > 0) {
    rules.push({
      defectId: compiledGuards.defectIds[0] ?? "GUARD",
      violationType: "missing_required",
      positiveConstraint: compiledGuards.positiveConstraints.join("; "),
      matchedTokens: [],
    });
  }
  return rules;
}

export async function checkPromptWithCritic(
  input: CheckPromptWithCriticInput,
): Promise<GuardCheckResult> {
  const { prompt, compiledGuards, critic, advisory } = input;
  const scopes = normalizeScopes(input.scopes);
  const mode: CascadeMode = input.mode ?? "triggered";
  const timeoutMs = critic.timeoutMs ?? DEFAULT_CRITIC_TIMEOUT_MS;

  if (!Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error(
      `Invalid critic timeoutMs: ${String(timeoutMs)}. Expected a positive number of milliseconds.`,
    );
  }

  const registry = isDefectRegistry(compiledGuards) ? compiledGuards : null;
  const stage1: GuardCheckResult = isDefectRegistry(compiledGuards)
    ? checkPrompt(compiledGuards, prompt, { scopes, advisory })
    : {
        passed: true,
        verdict: "pass",
        violations: [],
        checkedDefects: compiledGuards.defectIds.length,
        scopes,
      };

  // Decide whether Stage 2 should be invoked under the requested cascade mode.
  const shouldInvoke =
    mode === "always"
      ? true
      : mode === "ambiguous"
        ? stage1.verdict === "needs_semantic_review"
        : stage1.verdict !== "pass";

  if (!shouldInvoke) {
    return {
      ...stage1,
      stage2Invoked: false,
    };
  }

  const { rules: triggeredRules, ruleViolationsMap } = collectTriggeredRules(
    stage1.violations,
    registry,
  );
  // Keep deterministic missing_required_token checks authoritative in cascade modes;
  // route only forbidden-pattern triggers to Stage 2 where lexical negation ambiguity lives.
  const deterministicRequiredViolations: GuardViolation[] = [];
  const semanticRulesToCheck: CriticRulePayload[] = [];
  if (mode === "always") {
    semanticRulesToCheck.push(...collectAllActiveRules(compiledGuards, scopes));
  } else {
    for (const rule of triggeredRules) {
      if (rule.violationType === "missing_required") {
        const key = `${rule.defectId}::${rule.violationType}`;
        deterministicRequiredViolations.push(...(ruleViolationsMap.get(key) ?? []));
      } else {
        semanticRulesToCheck.push(rule);
      }
    }
  }
  const rulesToCheck = semanticRulesToCheck;

  if (rulesToCheck.length === 0) {
    return {
      ...stage1,
      stage2Invoked: false,
    };
  }

  const useCmd = Boolean(critic.cmd?.trim());
  const useUrl = Boolean(critic.url?.trim());
  if (!useCmd && !useUrl) {
    return {
      ...stage1,
      stage2Invoked: false,
      criticError: "No critic transport configured (provide critic.url or critic.cmd).",
    };
  }

  const stage2Model = useCmd
    ? `cmd:${critic.cmd!.trim().split(/\s+/)[0]}`
    : critic.model?.trim() || undefined;

  const compiledForStrip = registry
    ? compileGuardrails(registry, { scopes })
    : (compiledGuards as CompiledGuardrails);
  const stage2Prompt = stripCompiledNegativeClauses(prompt, compiledForStrip)
    .replace(/## RSI Guardrails\s*/gi, "")
    .trim() || prompt;

  const startMs = Date.now();
  const decisions: Stage2Decision[] = [];

  try {
    for (const rule of rulesToCheck) {
      const verdict = useCmd
        ? callCmdCritic(stage2Prompt, rule, critic, timeoutMs)
        : await callHttpCritic(stage2Prompt, rule, critic, timeoutMs);
      decisions.push({
        defectId: rule.defectId,
        violates: verdict.violates,
        reason: verdict.reason,
        ...(verdict.confidence !== undefined ? { confidence: verdict.confidence } : {}),
      });
    }
  } catch (err) {
    const latencyMs = Math.max(0, Date.now() - startMs);
    const errorMsg = err instanceof Error ? err.message : String(err);
    // Fail closed: preserve Stage-1 decision and violations verbatim.
    return {
      ...stage1,
      stage2Invoked: true,
      stage2LatencyMs: latencyMs,
      stage2Overturned: false,
      ...(stage2Model ? { stage2Model } : {}),
      ...(decisions.length > 0 ? { stage2Decisions: decisions } : {}),
      criticError: errorMsg,
    };
  }

  const latencyMs = Date.now() - startMs >= 0 ? Date.now() - startMs : 0;
  const confirmedViolations: GuardViolation[] = [...deterministicRequiredViolations];

  if (mode === "always") {
    for (let i = 0; i < rulesToCheck.length; i += 1) {
      const rule = rulesToCheck[i]!;
      const decision = decisions[i]!;
      if (!decision.violates) {
        continue;
      }
      const defect = registry?.defects.find((d) => d.id === rule.defectId);
      confirmedViolations.push({
        defectId: rule.defectId,
        severity: defect?.severity ?? "medium",
        rule:
          rule.violationType === "forbidden"
            ? "forbidden_pattern"
            : "missing_required_token",
        detail: decision.reason || `Stage-2 critic confirmed violation on ${rule.defectId}`,
      });
    }
  } else {
    for (let i = 0; i < rulesToCheck.length; i += 1) {
      const rule = rulesToCheck[i]!;
      const decision = decisions[i]!;
      if (!decision.violates) {
        continue;
      }
      const key = `${rule.defectId}::${rule.violationType}`;
      const matched = ruleViolationsMap.get(key) ?? [];
      confirmedViolations.push(...matched);
    }
  }

  const anyViolated = confirmedViolations.length > 0;
  if (!anyViolated) {
    const overturned = stage1.verdict !== "pass";
    return {
      passed: true,
      verdict: "pass",
      violations: [],
      ...(overturned ? { stage1Violations: stage1.violations } : {}),
      checkedDefects: stage1.checkedDefects,
      scopes: stage1.scopes,
      stage2Invoked: true,
      stage2LatencyMs: latencyMs,
      stage2Overturned: overturned,
      ...(stage2Model ? { stage2Model } : {}),
      stage2Decisions: decisions,
    };
  }

  return {
    passed: false,
    verdict: "block",
    ...(stage1.reviewReasons ? { reviewReasons: stage1.reviewReasons } : {}),
    violations: confirmedViolations,
    ...(stage1.violations.length > 0 && stage1.violations.length !== confirmedViolations.length
      ? { stage1Violations: stage1.violations }
      : {}),
    checkedDefects: stage1.checkedDefects,
    scopes: stage1.scopes,
    stage2Invoked: true,
    stage2LatencyMs: latencyMs,
    stage2Overturned: false,
    ...(stage2Model ? { stage2Model } : {}),
    stage2Decisions: decisions,
  };
}
