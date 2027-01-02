#!/usr/bin/env node
import fs from "node:fs";
import path from "node:path";
import {
  CASCADE_MODES,
  DEFECT_SEVERITIES,
  DEFECT_STAGES,
  HARNESS_NAMES,
  LOOP_TYPES,
  TEMPLATE_NAMES,
  type CascadeMode,
  type DefectSeverity,
  type DefectStage,
  type LoopType,
  type TemplateName,
  type TieBreakDirection,
  type TieBreakRule,
} from "./types.js";
import { getConnectSnippet } from "./core/connect.js";
import { checkPromptWithCritic } from "./core/critic.js";
import {
  advanceDefect,
  captureDefect,
  listDefects,
  loadDefectRegistry,
  saveDefectRegistry,
  verifyDefect,
} from "./core/defects.js";
import { distillWorkspace } from "./core/distill.js";
import { runDoctor } from "./core/doctor.js";
import {
  checkoutIsland,
  evolveStatus,
  initIslands,
  selectCrossoverParents,
} from "./core/evolve.js";
import { getWorkspaceFrontier, type FrontierEntry } from "./core/frontier.js";
import { checkPrompt, compileGuardrails } from "./core/guard.js";
import { plotWorkspace } from "./core/plot.js";
import { listReviews, submitReview } from "./core/review.js";
import { checkoutIteration, runIteration } from "./core/runner.js";
import { getWorkspaceStatus } from "./core/status.js";
import {
  assertWorkspaceInitialized,
  atomicWriteJson,
  getWorkspacePaths,
  isPlainObject,
  normalizeTrackedFiles,
  resolveWorkspaceRoot,
} from "./core/storage.js";
import { initWorkspace } from "./core/templates.js";
import { startMcpStdioServer } from "./mcp/server.js";
import { VERSION } from "./version.js";

const BOOLEAN_FLAGS = new Set([
  "json",
  "force",
  "baseline",
  "help",
  "h",
  "version",
  "v",
  "npx",
  "global",
  "no-superseded",
  "include-invalid",
  "select-diverse",
  "advisory",
  "auto-defect",
  "no-auto-revert",
]);

interface ParsedArgs {
  positionals: string[];
  flags: Map<string, string[]>;
  booleans: Set<string>;
}

class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const positionals: string[] = [];
  const flags = new Map<string, string[]>();
  const booleans = new Set<string>();

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] ?? "";
    if (token === "--") {
      positionals.push(...argv.slice(i + 1));
      break;
    }
    if (token.startsWith("--")) {
      const eqIdx = token.indexOf("=");
      if (eqIdx !== -1) {
        const key = token.slice(2, eqIdx);
        const value = token.slice(eqIdx + 1);
        const list = flags.get(key) ?? [];
        list.push(value);
        flags.set(key, list);
        continue;
      }
      const key = token.slice(2);
      if (BOOLEAN_FLAGS.has(key)) {
        booleans.add(key);
        continue;
      }
      if (key === "non-circular") {
        const next = argv[i + 1];
        if (
          next !== undefined &&
          /^(?:true|false|1|0|yes|no)$/i.test(next.trim())
        ) {
          i += 1;
          const list = flags.get(key) ?? [];
          list.push(next);
          flags.set(key, list);
        } else {
          const list = flags.get(key) ?? [];
          list.push("true");
          flags.set(key, list);
        }
        continue;
      }
      const next = argv[i + 1];
      if (next === undefined) {
        throw new UsageError(`Flag --${key} requires a value.`);
      }
      i += 1;
      const list = flags.get(key) ?? [];
      list.push(next);
      flags.set(key, list);
      continue;
    }
    if (token.startsWith("-") && token.length === 2) {
      const short = token.slice(1);
      if (BOOLEAN_FLAGS.has(short)) {
        booleans.add(short);
        continue;
      }
      throw new UsageError(`Unknown short flag: ${token}`);
    }
    positionals.push(token);
  }

  return { positionals, flags, booleans };
}

function getFlag(parsed: ParsedArgs, name: string): string | undefined {
  const values = parsed.flags.get(name);
  return values && values.length > 0 ? values[values.length - 1] : undefined;
}

function getMultiFlag(parsed: ParsedArgs, name: string): string[] {
  const values = parsed.flags.get(name);
  if (!values) {
    return [];
  }
  const out: string[] = [];
  for (const val of values) {
    out.push(val);
  }
  return out;
}

function getCsvMultiFlag(parsed: ParsedArgs, ...names: string[]): string[] {
  const out: string[] = [];
  for (const name of names) {
    for (const entry of getMultiFlag(parsed, name)) {
      for (const part of entry.split(",")) {
        const trimmed = part.trim();
        if (trimmed.length > 0) {
          out.push(trimmed);
        }
      }
    }
  }
  return out;
}

function getSemicolonMultiFlag(parsed: ParsedArgs, ...names: string[]): string[] {
  const out: string[] = [];
  for (const name of names) {
    for (const entry of getMultiFlag(parsed, name)) {
      for (const part of entry.split(";")) {
        const trimmed = part.trim();
        if (trimmed.length > 0) {
          out.push(trimmed);
        }
      }
    }
  }
  return out;
}

function composeDefectDescription(parsed: ParsedArgs): string | undefined {
  const explicit = getFlag(parsed, "description")?.trim();
  if (explicit) {
    return explicit;
  }
  const category = getFlag(parsed, "category")?.trim();
  const rootCause = getFlag(parsed, "root-cause")?.trim();
  if (category && rootCause) {
    return `[${category}] ${rootCause}`;
  }
  if (rootCause) {
    return rootCause;
  }
  if (category) {
    return `[${category}]`;
  }
  return undefined;
}

function composeRunLabel(parsed: ParsedArgs): string | undefined {
  const explicit = getFlag(parsed, "label")?.trim();
  if (explicit) {
    return explicit;
  }
  const hypothesis = getFlag(parsed, "hypothesis")?.trim();
  const title = getFlag(parsed, "title")?.trim();
  const rationale = getFlag(parsed, "rationale")?.trim();
  const targetMetric = getFlag(parsed, "target-metric")?.trim();
  const costUsd = getFlag(parsed, "cost-usd")?.trim();

  const parts: string[] = [];
  if (hypothesis) {
    parts.push(`[${hypothesis}]`);
  }
  if (title) {
    parts.push(title);
  }
  const meta: string[] = [];
  if (targetMetric) {
    meta.push(`target: ${targetMetric}`);
  }
  if (costUsd) {
    meta.push(`$${costUsd}`);
  }
  if (meta.length > 0) {
    parts.push(`(${meta.join(", ")})`);
  }
  let label = parts.join(" ");
  if (rationale) {
    label = label ? `${label} — ${rationale}` : rationale;
  }
  return label.length > 0 ? label : undefined;
}

function composeReviewNotes(parsed: ParsedArgs): string | undefined {
  const parts: string[] = [];
  const notes = getFlag(parsed, "notes")?.trim();
  const gap = getFlag(parsed, "gap")?.trim();
  const blindWinner = getFlag(parsed, "blind-winner")?.trim();
  const evidence = getFlag(parsed, "evidence")?.trim();
  if (notes) {
    parts.push(notes);
  }
  if (gap && gap !== notes) {
    parts.push(gap);
  }
  if (blindWinner) {
    parts.push(`blind winner: ${blindWinner}`);
  }
  if (evidence) {
    parts.push(`evidence: ${evidence}`);
  }
  return parts.length > 0 ? parts.join(" | ") : undefined;
}

function parseOptionalBoolean(value: string | undefined, flagName: string): boolean | undefined {
  if (value === undefined) {
    return undefined;
  }
  const lowered = value.trim().toLowerCase();
  if (lowered === "true" || lowered === "1" || lowered === "yes") {
    return true;
  }
  if (lowered === "false" || lowered === "0" || lowered === "no") {
    return false;
  }
  throw new UsageError(`Invalid boolean for --${flagName}: "${value}". Use true or false.`);
}

function parseJsonObjectFlag(
  raw: string | undefined,
  flagName: string,
): Record<string, unknown> | undefined {
  if (raw === undefined) {
    return undefined;
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    const detail = err instanceof Error ? err.message : String(err);
    throw new UsageError(`Invalid JSON for --${flagName}: ${detail}`);
  }
  if (!isPlainObject(parsed)) {
    throw new UsageError(`Flag --${flagName} must be a JSON object.`);
  }
  return parsed;
}

function parseDirectionFlag(
  raw: string | undefined,
  flagName: string,
): TieBreakDirection | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const normalized = raw.trim().toLowerCase();
  if (normalized === "min" || normalized === "max") {
    return normalized;
  }
  throw new UsageError(
    `Invalid direction for --${flagName}: "${raw}". Expected "min" or "max".`,
  );
}

function parseNonNegativeNumberFlag(
  raw: string | undefined,
  flagName: string,
): number | undefined {
  if (raw === undefined) {
    return undefined;
  }
  const num = Number(raw);
  if (!Number.isFinite(num) || num < 0) {
    throw new UsageError(
      `Invalid non-negative number for --${flagName}: "${raw}".`,
    );
  }
  return num;
}

function parseTieBreakFlags(parsed: ParsedArgs): {
  metric?: string;
  direction?: TieBreakDirection;
  minDelta?: number;
} {
  const hasMin = parsed.flags.has("tie-break-min");
  const hasMax = parsed.flags.has("tie-break-max");
  if (hasMin && hasMax) {
    throw new UsageError(
      "Cannot specify both --tie-break-min and --tie-break-max.",
    );
  }
  const minDelta = parseNonNegativeNumberFlag(
    getFlag(parsed, "tie-break-delta"),
    "tie-break-delta",
  );
  if (hasMin) {
    const metric = getFlag(parsed, "tie-break-min")?.trim();
    if (!metric) {
      throw new UsageError("Flag --tie-break-min requires a non-empty metric name.");
    }
    return { metric, direction: "min", minDelta };
  }
  if (hasMax) {
    const metric = getFlag(parsed, "tie-break-max")?.trim();
    if (!metric) {
      throw new UsageError("Flag --tie-break-max requires a non-empty metric name.");
    }
    return { metric, direction: "max", minDelta };
  }
  return { minDelta };
}

function formatMetricCell(value: number | null): string {
  if (value === null) {
    return "-";
  }
  return Number.isInteger(value) ? String(value) : value.toFixed(4);
}

function formatFrontierTable(
  entries: readonly FrontierEntry[],
  xMetric: string,
  yMetric: string,
  showParent: boolean,
): string[] {
  if (entries.length === 0) {
    return ["  (none)"];
  }
  const includeScoreCol = yMetric !== "compositeScore";
  const headers = [
    "iter",
    ...(showParent ? ["parent"] : []),
    "decision",
    ...(includeScoreCol ? ["score"] : []),
    yMetric,
    xMetric,
    "label",
  ];
  const rows = entries.map((e) => [
    String(e.iteration),
    ...(showParent ? [e.parentIteration !== undefined ? String(e.parentIteration) : "-"] : []),
    e.decision,
    ...(includeScoreCol ? [formatMetricCell(e.compositeScore)] : []),
    formatMetricCell(e.yValue),
    formatMetricCell(e.xValue),
    e.label ?? "",
  ]);
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)),
  );
  const fmt = (cols: string[]) =>
    `  ${cols.map((c, i) => (i === cols.length - 1 ? c : c.padEnd(widths[i] ?? 0))).join("  ")}`;
  return [fmt(headers), ...rows.map(fmt)];
}

function printOutput(data: unknown, text: string, asJson: boolean): void {
  if (asJson) {
    process.stdout.write(`${JSON.stringify(data, null, 2)}\n`);
  } else {
    process.stdout.write(`${text.trimEnd()}\n`);
  }
}

function renderHelp(): string {
  return [
    `rsi-anything v${VERSION} — Closed-loop RSI engine, CLI, and MCP server`,
    "",
    "Usage:",
    "  rsi <command> [options]",
    "",
    "Commands:",
    "  init [--template <name>] [--name <name>] [--min-delta <n>] [--force]",
    "       [--tie-break-min <metric> | --tie-break-max <metric>] [--tie-break-delta <n>]",
    "       [--track <paths>] [--auto-defect]",
    "  status",
    "  guard compile [--scope|--scopes <scope,...>]",
    "  guard check (--prompt <text> | --prompt-file|--file <path>) [--scope|--scopes <scope,...>] [--advisory]",
    "              [--critic-url <url> --critic-model <model> | --critic-cmd <cmd>]",
    "              [--critic-api-key <key>] [--cascade-mode <triggered|ambiguous|always>] [--critic-timeout-ms <ms>]",
    "  defect add --title <text> [--description <text>] [--category <cat>] [--root-cause <text>]",
    "             [--severity <level>] [--scope|--scopes <scope,...>] [--loop-type <type>]",
    "             [--positive <text>] [--negative <text>] [--forbid <regex;...>]",
    "             [--require <token,...>] [--trigger|--triggers <expr,...>]",
    "             [--fault-unit|--units <id,...>] [--gate|--gate-name <text>] [--note <text>]",
    "  defect advance <id> (<stage> | --stage <stage>) [--note <text>] [--evidence <text>]",
    "             [--sweep-scope|--units <text>] [--gate-name|--gate <text>] [--non-circular <bool>]",
    "             [--verification-evidence|--reviewer <text>]",
    "  defect verify <id> [--gate <name>] [--sweep-scope <scope>] [--non-circular] [--evidence <text>]",
    "             [--positive <text>] [--negative <text>] [--forbid <regex;...>]",
    "             [--require <token,...>] [--trigger|--triggers <expr,...>] [--fault-unit <id,...>]",
    "             [--note <text>]",
    "  defect list [--stage <stage>] [--severity <level>] [--scope <scope>]",
    "  run [--exec <cmd>] [--score-file <path>] [--param-patch|--patch <json>]",
    "      [--label <text>] [--hypothesis <id>] [--title <text>] [--rationale <text>]",
    "      [--target-metric <name>] [--cost-usd <num>] [--baseline] [--force]",
    "      [--timeout-ms <ms>] [--parent <iter>] [--from-iter <iter|best|repair>] [--min-delta <n>]",
    "      [--tie-break-min <metric> | --tie-break-max <metric>] [--tie-break-delta <n>]",
    "      [--track <paths>] [--no-auto-revert] [--auto-defect] [--island <id>]",
    "  evolve init [--islands <K>] [--labels \"l1;l2;...\"] [--strategies \"s1;s2;...\"] [--track <paths>] [--force]",
    "  evolve status",
    "  evolve select [--count <N>]",
    "  evolve checkout <islandId>",
    "  checkout <iter|best|repair>",
    "  frontier|archive [--x <metric>] [--x-dir <min|max>] [--y <metric>] [--y-dir <min|max>]",
    "                   [--top <k>] [--include-invalid] [--select-diverse]",
    "  review submit --unit <id> --artifact <path> --generator <id> --reviewer <id>",
    "                --verdict <PASS|FAIL|SUPERSEDED> [--notes|--gap <text>]",
    "                [--blind-winner <id>] [--evidence <text>] [--defect-found <id>...]",
    "  review list [--unit <id>] [--no-superseded]",
    "  plot [--out <path>] [--title <text>] [--metric-label <text>]",
    "  distill",
    "  doctor",
    `  connect [${HARNESS_NAMES.join("|")}] [--global] [--npx]`,
    "  mcp",
    "",
    "Global Options:",
    "  --dir <path>    Workspace root directory (default: current directory)",
    "  --json          Emit machine-readable JSON output",
    "  -h, --help      Show help",
    "  -v, --version   Show version",
    "",
    `Templates: ${TEMPLATE_NAMES.join(", ")}`,
    `Defect Stages: ${DEFECT_STAGES.join(" -> ")}`,
    `Severities: ${DEFECT_SEVERITIES.join(", ")}`,
    `Loop Types: ${LOOP_TYPES.join(", ")}`,
    "",
    "Exit Codes:",
    "  0  Pass / success",
    "  1  Guardrail, doctor, review, or candidate check failure",
    "  2  Usage or runtime error",
  ].join("\n");
}

async function runCli(argv: readonly string[]): Promise<number> {
  const parsed = parseArgs(argv);
  const asJson = parsed.booleans.has("json");
  const dir = getFlag(parsed, "dir");

  if (parsed.booleans.has("version") || parsed.booleans.has("v")) {
    printOutput({ version: VERSION }, `rsi-anything v${VERSION}`, asJson);
    return 0;
  }

  if (
    parsed.booleans.has("help") ||
    parsed.booleans.has("h") ||
    parsed.positionals.length === 0
  ) {
    process.stdout.write(`${renderHelp()}\n`);
    return 0;
  }

  const [command, subcommand, ...rest] = parsed.positionals;

  switch (command) {
    case "init": {
      const templateRaw = getFlag(parsed, "template") ?? "general";
      if (!TEMPLATE_NAMES.includes(templateRaw as TemplateName)) {
        throw new UsageError(
          `Unknown template "${templateRaw}". Expected one of: ${TEMPLATE_NAMES.join(", ")}.`,
        );
      }
      const minImprovementDelta = parseNonNegativeNumberFlag(
        getFlag(parsed, "min-delta"),
        "min-delta",
      );
      const tieBreakFlags = parseTieBreakFlags(parsed);
      const trackedFiles = parsed.flags.has("track")
        ? normalizeTrackedFiles(
            resolveWorkspaceRoot(dir),
            getCsvMultiFlag(parsed, "track"),
          )
        : undefined;
      const autoCaptureDefects = parsed.booleans.has("auto-defect")
        ? true
        : undefined;
      const result = initWorkspace(dir, {
        template: templateRaw as TemplateName,
        name: getFlag(parsed, "name"),
        force: parsed.booleans.has("force"),
        minImprovementDelta,
        tieBreakMetric: tieBreakFlags.metric,
        tieBreakDirection: tieBreakFlags.direction,
        tieBreakMinDelta: tieBreakFlags.minDelta,
        evalCommand: getFlag(parsed, "exec"),
        scoreFile: getFlag(parsed, "score-file"),
      });
      if (trackedFiles !== undefined || autoCaptureDefects !== undefined) {
        if (trackedFiles !== undefined) {
          result.config.trackedFiles = trackedFiles;
        }
        if (autoCaptureDefects !== undefined) {
          result.config.autoCaptureDefects = autoCaptureDefects;
        }
        atomicWriteJson(result.paths.configPath, result.config);
      }
      printOutput(
        {
          created: result.created,
          workspaceDir: result.paths.rsiDir,
          config: result.config,
        },
        `Initialized RSI workspace at ${result.paths.rsiDir} (template: ${result.config.template}).`,
        asJson,
      );
      return 0;
    }

    case "status": {
      const status = getWorkspaceStatus(dir);
      const lines = status.initialized
        ? [
            `Workspace: ${status.workspaceDir}`,
            `Project: ${status.config?.name ?? "unknown"} (${status.config?.template ?? "general"})`,
            `Iterations: ${status.iterations}`,
            `Best Score: ${
              status.bestConfig
                ? `${status.bestConfig.compositeScore.toFixed(4)} (iter ${status.bestConfig.iteration})`
                : status.bestRepair
                  ? `none (repair: ${status.bestRepair.failedGuardrailCount} failed guardrail(s), score ${status.bestRepair.compositeScore.toFixed(4)}, iter ${status.bestRepair.iteration})`
                  : "none"
            }`,
            `Defects: ${status.defects.total} (unverified critical: ${status.defects.unverifiedCritical})`,
            `Reviews: ${status.reviews.activePass} PASS, ${status.reviews.activeFail} FAIL, ${status.reviews.superseded} superseded, ${status.reviews.stale} stale`,
            `Outer-Loop Patches: ${status.outerLoopPatches}`,
            `Stagnation: ${status.stagnationCount}`,
            `Fingerprint: ${status.currentFingerprint.slice(0, 16)}`,
          ]
        : [`Workspace not initialized at ${status.workspaceDir}. Run "rsi init" first.`];
      printOutput(status, lines.join("\n"), asJson);
      return status.initialized ? 0 : 1;
    }

    case "guard": {
      const paths = getWorkspacePaths(dir);
      assertWorkspaceInitialized(paths);
      const registry = loadDefectRegistry(paths);
      const scopes = getCsvMultiFlag(parsed, "scope", "scopes");

      if (subcommand === "compile") {
        const compiled = compileGuardrails(registry, { scopes });
        const text =
          compiled.promptBlock || "No active guardrails matched the selected scopes.";
        printOutput(compiled, text, asJson);
        return 0;
      }

      if (subcommand === "check") {
        const promptFile = getFlag(parsed, "prompt-file") ?? getFlag(parsed, "file");
        let prompt = getFlag(parsed, "prompt");
        if (promptFile) {
          const resolved = path.isAbsolute(promptFile)
            ? promptFile
            : path.resolve(paths.rootDir, promptFile);
          if (!fs.existsSync(resolved)) {
            throw new UsageError(`Prompt file not found: ${promptFile}`);
          }
          prompt = fs.readFileSync(resolved, "utf8");
        }
        if (prompt === undefined) {
          throw new UsageError(
            "guard check requires --prompt <text> or --prompt-file/--file <path>.",
          );
        }
        const advisory = parsed.booleans.has("advisory");
        const criticUrl = getFlag(parsed, "critic-url");
        const criticModel = getFlag(parsed, "critic-model");
        const criticApiKey = getFlag(parsed, "critic-api-key");
        const criticCmd = getFlag(parsed, "critic-cmd");
        const cascadeModeRaw = getFlag(parsed, "cascade-mode");
        const criticTimeoutRaw = getFlag(parsed, "critic-timeout-ms");

        if (cascadeModeRaw !== undefined && !CASCADE_MODES.includes(cascadeModeRaw as CascadeMode)) {
          throw new UsageError(
            `Invalid --cascade-mode "${cascadeModeRaw}". Expected one of: ${CASCADE_MODES.join(", ")}.`,
          );
        }
        let criticTimeoutMs: number | undefined;
        if (criticTimeoutRaw !== undefined) {
          criticTimeoutMs = Number(criticTimeoutRaw);
          if (!Number.isFinite(criticTimeoutMs) || criticTimeoutMs <= 0) {
            throw new UsageError(
              `Invalid positive number for --critic-timeout-ms: "${criticTimeoutRaw}".`,
            );
          }
        }

        const useCritic = Boolean(criticUrl?.trim() || criticCmd?.trim());
        const result = useCritic
          ? await checkPromptWithCritic({
              prompt,
              compiledGuards: registry,
              scopes,
              mode: (cascadeModeRaw as CascadeMode | undefined) ?? "triggered",
              advisory,
              critic: {
                url: criticUrl,
                model: criticModel,
                apiKey: criticApiKey,
                cmd: criticCmd,
                timeoutMs: criticTimeoutMs,
              },
            })
          : checkPrompt(registry, prompt, { scopes, advisory });

        const verdictLabel =
          result.verdict === "pass"
            ? "PASS"
            : result.verdict === "needs_semantic_review"
              ? advisory
                ? "NEEDS_SEMANTIC_REVIEW (advisory pass)"
                : "NEEDS_SEMANTIC_REVIEW"
              : "BLOCK";
        const reasonsSuffix =
          result.reviewReasons && result.reviewReasons.length > 0
            ? `; reasons: ${result.reviewReasons.join(", ")}`
            : "";
        const stage2Suffix = result.stage2Invoked
          ? ` [stage2: ${result.criticError ? `error=${result.criticError}` : result.stage2Overturned ? "overturned" : "confirmed"}, ${result.stage2LatencyMs ?? 0}ms]`
          : useCritic
            ? " [stage2: skipped]"
            : "";
        const textLines =
          result.verdict === "pass"
            ? [`${verdictLabel} (${result.checkedDefects} defect guard(s) checked)${stage2Suffix}`]
            : [
                `${verdictLabel} (${result.violations.length} violation(s) across ${result.checkedDefects} defect guard(s)${reasonsSuffix})${stage2Suffix}`,
                ...result.violations.map(
                  (v) => `- [${v.severity}] ${v.defectId} (${v.rule}): ${v.detail}`,
                ),
              ];
        printOutput(result, textLines.join("\n"), asJson);
        return result.passed ? 0 : 1;
      }

      throw new UsageError(`Unknown guard subcommand "${subcommand ?? ""}". Expected "compile" or "check".`);
    }

    case "defect": {
      const paths = getWorkspacePaths(dir);
      assertWorkspaceInitialized(paths);
      const registry = loadDefectRegistry(paths);

      if (subcommand === "add") {
        const title = getFlag(parsed, "title") ?? rest.join(" ");
        if (!title.trim()) {
          throw new UsageError("defect add requires --title <text>.");
        }
        const severity = getFlag(parsed, "severity") as DefectSeverity | undefined;
        const loopType = getFlag(parsed, "loop-type") as LoopType | undefined;
        const { registry: updated, defect } = captureDefect(registry, {
          title,
          description: composeDefectDescription(parsed),
          severity,
          scopes: getCsvMultiFlag(parsed, "scope", "scopes"),
          loopType,
          positiveConstraint: getFlag(parsed, "positive"),
          negativeConstraint: getFlag(parsed, "negative"),
          forbiddenPatterns: getSemicolonMultiFlag(parsed, "forbid"),
          requiredTokens: getCsvMultiFlag(parsed, "require"),
          contextTriggers: getCsvMultiFlag(parsed, "trigger", "triggers"),
          gateName: getFlag(parsed, "gate-name") ?? getFlag(parsed, "gate"),
          faultUnits: getCsvMultiFlag(parsed, "fault-unit", "units"),
          note: getFlag(parsed, "note"),
        });
        saveDefectRegistry(paths, updated);
        printOutput(
          defect,
          `Captured ${defect.id} [${defect.severity}/${defect.stage}]: ${defect.title}`,
          asJson,
        );
        return 0;
      }

      if (subcommand === "advance") {
        const id = rest[0] ?? getFlag(parsed, "id");
        const stageRaw = rest[1] ?? getFlag(parsed, "stage");
        if (!id || !stageRaw) {
          throw new UsageError("Usage: rsi defect advance <id> <stage> [options]");
        }
        const { registry: updated, defect } = advanceDefect(
          registry,
          id,
          stageRaw as DefectStage,
          {
            note: getFlag(parsed, "note"),
            evidence: getFlag(parsed, "evidence"),
            sweepScope: getFlag(parsed, "sweep-scope") ?? getFlag(parsed, "units"),
            gateName: getFlag(parsed, "gate-name") ?? getFlag(parsed, "gate"),
            nonCircular: parseOptionalBoolean(
              getFlag(parsed, "non-circular"),
              "non-circular",
            ),
            verificationEvidence:
              getFlag(parsed, "verification-evidence") ?? getFlag(parsed, "reviewer"),
            positiveConstraint: getFlag(parsed, "positive"),
            negativeConstraint: getFlag(parsed, "negative"),
            forbiddenPatterns: parsed.flags.has("forbid")
              ? getSemicolonMultiFlag(parsed, "forbid")
              : undefined,
            requiredTokens: parsed.flags.has("require")
              ? getCsvMultiFlag(parsed, "require")
              : undefined,
            contextTriggers:
              parsed.flags.has("trigger") || parsed.flags.has("triggers")
                ? getCsvMultiFlag(parsed, "trigger", "triggers")
                : undefined,
          },
        );
        saveDefectRegistry(paths, updated);
        printOutput(
          defect,
          `Advanced ${defect.id} to stage "${defect.stage}".`,
          asJson,
        );
        return 0;
      }

      if (subcommand === "verify") {
        const id = rest[0] ?? getFlag(parsed, "id");
        if (!id) {
          throw new UsageError("Usage: rsi defect verify <id> [options]");
        }
        const { registry: updated, defect, alreadyVerified } = verifyDefect(
          registry,
          id,
          {
            gateName: getFlag(parsed, "gate-name") ?? getFlag(parsed, "gate"),
            sweepScope: getFlag(parsed, "sweep-scope") ?? getFlag(parsed, "units"),
            nonCircular: parseOptionalBoolean(
              getFlag(parsed, "non-circular"),
              "non-circular",
            ),
            evidence: getFlag(parsed, "evidence"),
            note: getFlag(parsed, "note"),
            verificationEvidence:
              getFlag(parsed, "verification-evidence") ?? getFlag(parsed, "reviewer"),
            positiveConstraint: getFlag(parsed, "positive"),
            negativeConstraint: getFlag(parsed, "negative"),
            forbiddenPatterns: parsed.flags.has("forbid")
              ? getSemicolonMultiFlag(parsed, "forbid")
              : undefined,
            requiredTokens: parsed.flags.has("require")
              ? getCsvMultiFlag(parsed, "require")
              : undefined,
            contextTriggers:
              parsed.flags.has("trigger") || parsed.flags.has("triggers")
                ? getCsvMultiFlag(parsed, "trigger", "triggers")
                : undefined,
            faultUnits: parsed.flags.has("fault-unit")
              ? getCsvMultiFlag(parsed, "fault-unit")
              : undefined,
          },
        );
        if (!alreadyVerified) {
          saveDefectRegistry(paths, updated);
        }
        printOutput(
          { ...defect, alreadyVerified },
          alreadyVerified
            ? `${defect.id} is already verified.`
            : `Verified ${defect.id} (stage: "${defect.stage}").`,
          asJson,
        );
        return 0;
      }

      if (subcommand === "list") {
        const defects = listDefects(registry, {
          stage: getFlag(parsed, "stage") as DefectStage | undefined,
          severity: getFlag(parsed, "severity") as DefectSeverity | undefined,
          scope: getFlag(parsed, "scope"),
          loopType: getFlag(parsed, "loop-type") as LoopType | undefined,
        });
        const text =
          defects.length === 0
            ? "No defects found."
            : defects
                .map(
                  (d) =>
                    `${d.id}\t${d.severity}\t${d.stage}\t${d.loopType}\t${d.title}`,
                )
                .join("\n");
        printOutput(defects, text, asJson);
        return 0;
      }

      throw new UsageError(
        `Unknown defect subcommand "${subcommand ?? ""}". Expected "add", "advance", "verify", or "list".`,
      );
    }

    case "run": {
      const rawPatchFlag = getFlag(parsed, "param-patch") ?? getFlag(parsed, "patch");
      const patchFlagName = parsed.flags.has("param-patch") ? "param-patch" : "patch";
      const paramPatch = parseJsonObjectFlag(rawPatchFlag, patchFlagName);
      const timeoutMsRaw = getFlag(parsed, "timeout-ms");
      const timeoutMs = timeoutMsRaw !== undefined ? Number(timeoutMsRaw) : undefined;
      if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
        throw new UsageError(
          `Invalid positive number for --timeout-ms: "${timeoutMsRaw}".`,
        );
      }
      const minImprovementDelta = parseNonNegativeNumberFlag(
        getFlag(parsed, "min-delta"),
        "min-delta",
      );
      const parentRaw = getFlag(parsed, "parent");
      const parentIteration = parentRaw !== undefined ? Number(parentRaw) : undefined;
      if (
        parentIteration !== undefined &&
        (!Number.isInteger(parentIteration) || parentIteration < 1)
      ) {
        throw new UsageError(
          `Invalid integer for --parent: "${parentRaw}". Expected an integer >= 1.`,
        );
      }
      const fromIterRaw = getFlag(parsed, "from-iter");
      let fromIter: number | "best" | "repair" | undefined;
      if (fromIterRaw !== undefined) {
        if (fromIterRaw === "best" || fromIterRaw === "repair") {
          fromIter = fromIterRaw;
        } else if (/^\d+$/.test(fromIterRaw) && Number(fromIterRaw) >= 1) {
          fromIter = Number(fromIterRaw);
        } else {
          throw new UsageError(
            `Invalid value for --from-iter: "${fromIterRaw}". Expected a positive integer, "best", or "repair".`,
          );
        }
      }
      const tieBreakFlags = parseTieBreakFlags(parsed);
      let tieBreak: TieBreakRule | undefined;
      if (tieBreakFlags.metric && tieBreakFlags.direction) {
        tieBreak = {
          metric: tieBreakFlags.metric,
          direction: tieBreakFlags.direction,
          ...(tieBreakFlags.minDelta !== undefined
            ? { minDelta: tieBreakFlags.minDelta }
            : {}),
        };
      } else if (tieBreakFlags.minDelta !== undefined) {
        throw new UsageError(
          "--tie-break-delta requires --tie-break-min or --tie-break-max.",
        );
      }
      const result = runIteration({
        dir,
        exec: getFlag(parsed, "exec"),
        scoreFile: getFlag(parsed, "score-file"),
        paramPatch,
        label: composeRunLabel(parsed),
        isBaseline: parsed.booleans.has("baseline") ? true : undefined,
        force: parsed.booleans.has("force") ? true : undefined,
        timeoutMs,
        parentIteration,
        fromIter,
        minImprovementDelta,
        tieBreak,
        trackedFiles: parsed.flags.has("track")
          ? getCsvMultiFlag(parsed, "track")
          : undefined,
        noAutoRevert: parsed.booleans.has("no-auto-revert") ? true : undefined,
        autoDefect: parsed.booleans.has("auto-defect") ? true : undefined,
        island: getFlag(parsed, "island"),
      });
      const textLines = [
        `Iter ${result.entry.iteration}: ${result.outcome.decision} (score ${result.entry.compositeScore.toFixed(4)})`,
        `Reason: ${result.outcome.reason}`,
      ];
      if (result.island) {
        const islandTag = result.island.improved ? "IMPROVED" : "KEPT_PRIOR";
        textLines.push(
          `Island ${result.island.island.id}: ${islandTag} (eval #${result.island.island.evalCount}, best=${result.island.island.bestScore?.toFixed(4) ?? "n/a"}, status=${result.island.island.status})`,
        );
      }
      if (result.paretoSnapshotSaved) {
        textLines.push(`Snapshot saved: iter_${result.entry.iteration} (Pareto elite)`);
      } else if (result.snapshotSaved) {
        textLines.push(`Snapshot saved: best + iter_${result.entry.iteration}`);
      }
      if (result.revertedFiles.length > 0) {
        textLines.push(`Auto-reverted: ${result.revertedFiles.join(", ")}`);
      }
      if (result.autoCapturedDefects.length > 0) {
        textLines.push(
          `Auto-captured defects: ${result.autoCapturedDefects.join(", ")}`,
        );
      }
      if (result.reopenedDefects.length > 0) {
        textLines.push(
          `Reopened defects: ${result.reopenedDefects.join(", ")}`,
        );
      }
      if (result.nextGenPatchesPath) {
        textLines.push(
          `Outer-loop patches written to ${result.nextGenPatchesPath} (${result.outcome.outerLoopPatches.length} patch(es)).`,
        );
      }
      if (!asJson) {
        const status = getWorkspaceStatus(dir);
        const paths = getWorkspacePaths(dir);
        const registry = loadDefectRegistry(paths);
        const openDefects = registry.defects.filter((d) => d.stage !== "verified").length;
        const paretoFront = getWorkspaceFrontier({ dir }).paretoFront.length;
        const bestLabel = result.bestConfig
          ? result.bestConfig.compositeScore.toFixed(4)
          : result.bestRepair
            ? `none(repair:${result.bestRepair.failedGuardrailCount}_failed)`
            : "none";
        if (result.repairProgress && result.bestRepair) {
          const magLabel =
            result.bestRepair.violationMagnitude !== undefined
              ? `, magnitude ${result.bestRepair.violationMagnitude.toFixed(4)}`
              : "";
          textLines.push(
            `Repair progress: ${result.bestRepair.failedGuardrailCount} failed guardrail(s)${magLabel} (saved repair + iter_${result.entry.iteration})`,
          );
        }
        textLines.push(
          `State: best=${bestLabel} | open_defects=${openDefects} | pareto_front=${paretoFront} | stagnation=${status.stagnationCount}`,
        );
        if (status.stagnationCount >= 3) {
          textLines.push(
            "Hint: 3+ non-improving runs — consider branching from a frontier elite (--from-iter) or trying a structural outer-loop change.",
          );
        }
      }
      printOutput(result, textLines.join("\n"), asJson);
      return result.outcome.decision === "BASELINE" || result.outcome.decision === "KEEP"
        ? 0
        : 1;
    }

    case "checkout": {
      if (!subcommand) {
        throw new UsageError(
          "Usage: rsi checkout <iter|best|repair> [--dir <path>] [--json]",
        );
      }
      let iteration: number | "best" | "repair";
      if (subcommand === "best" || subcommand === "repair") {
        iteration = subcommand;
      } else if (/^\d+$/.test(subcommand) && Number(subcommand) >= 1) {
        iteration = Number(subcommand);
      } else {
        throw new UsageError(
          `Invalid checkout target "${subcommand}". Expected a positive integer iteration, "best", or "repair".`,
        );
      }
      const result = checkoutIteration({ dir, iteration });
      const text =
        result.restoredFiles.length === 0
          ? `Snapshot ${result.source} contained no files to restore.`
          : `Restored ${result.restoredFiles.length} file(s) from ${result.source}: ${result.restoredFiles.join(", ")}`;
      printOutput(result, text, asJson);
      return 0;
    }

    case "frontier":
    case "archive": {
      const topRaw = getFlag(parsed, "top");
      const topK = topRaw !== undefined ? Number(topRaw) : undefined;
      if (topK !== undefined && (!Number.isInteger(topK) || topK < 0)) {
        throw new UsageError(
          `Invalid non-negative integer for --top: "${topRaw}".`,
        );
      }
      const frontier = getWorkspaceFrontier({
        dir,
        xMetric: getFlag(parsed, "x"),
        xDirection: parseDirectionFlag(getFlag(parsed, "x-dir"), "x-dir"),
        yMetric: getFlag(parsed, "y"),
        yDirection: parseDirectionFlag(getFlag(parsed, "y-dir"), "y-dir"),
        topK,
        includeInvalid: parsed.booleans.has("include-invalid"),
      });
      const showParent =
        frontier.paretoFront.some((e) => e.parentIteration !== undefined) ||
        frontier.topCandidates.some((e) => e.parentIteration !== undefined);
      const selectDiverse = parsed.booleans.has("select-diverse");
      const diverse = frontier.diverseCandidates ?? [];
      const textLines = [
        `Frontier: ${frontier.yMetric} (${frontier.yDirection}) vs ${frontier.xMetric} (${frontier.xDirection}) | ${frontier.eligibleEntries}/${frontier.totalEntries} eligible`,
        "",
        `Pareto Front (${frontier.paretoFront.length}):`,
        ...formatFrontierTable(
          frontier.paretoFront,
          frontier.xMetric,
          frontier.yMetric,
          showParent,
        ),
        "",
        `Top Candidates (${frontier.topCandidates.length}):`,
        ...formatFrontierTable(
          frontier.topCandidates,
          frontier.xMetric,
          frontier.yMetric,
          showParent,
        ),
      ];
      if (selectDiverse) {
        textLines.push("", `Diverse Candidates (${diverse.length}):`);
        if (diverse.length === 0) {
          textLines.push("  (none)");
        } else {
          for (const candidate of diverse) {
            const snapTag = candidate.snapshotAvailable ? "snapshot" : "no-snapshot";
            textLines.push(
              `  iter ${candidate.iteration} [${snapTag}] ${frontier.yMetric}=${formatMetricCell(candidate.yValue)} ${frontier.xMetric}=${formatMetricCell(candidate.xValue)}${candidate.label ? ` — ${candidate.label}` : ""} (rsi checkout ${candidate.iteration})`,
            );
          }
        }
      }
      printOutput(frontier, textLines.join("\n"), asJson);
      return 0;
    }

    case "review": {
      const paths = getWorkspacePaths(dir);
      assertWorkspaceInitialized(paths);

      if (subcommand === "submit") {
        const unit = getFlag(parsed, "unit");
        const artifactPath = getFlag(parsed, "artifact");
        const generator = getFlag(parsed, "generator");
        const reviewer = getFlag(parsed, "reviewer");
        const verdict = getFlag(parsed, "verdict")?.toUpperCase();
        if (!unit || !artifactPath || !generator || !reviewer || !verdict) {
          throw new UsageError(
            "review submit requires --unit, --artifact, --generator, --reviewer, and --verdict <PASS|FAIL|SUPERSEDED>.",
          );
        }
        if (verdict !== "PASS" && verdict !== "FAIL" && verdict !== "SUPERSEDED") {
          throw new UsageError(
            `Invalid --verdict "${verdict}". Expected PASS, FAIL, or SUPERSEDED.`,
          );
        }
        const result = submitReview(paths, {
          unit,
          artifactPath,
          generator,
          reviewer,
          verdict,
          notes: composeReviewNotes(parsed),
          defectsFound: getCsvMultiFlag(parsed, "defect-found"),
        });
        const lines = [
          `Recorded ${result.review.id} (${result.review.verdict}) for unit "${result.review.unit}" [sha256: ${result.review.artifactSha256.slice(0, 12)}]`,
        ];
        if (result.supersededIds.length > 0) {
          lines.push(`Superseded: ${result.supersededIds.join(", ")}`);
        }
        printOutput(result, lines.join("\n"), asJson);
        return result.review.verdict === "FAIL" ? 1 : 0;
      }

      if (subcommand === "list") {
        const reviews = listReviews(paths, {
          unit: getFlag(parsed, "unit"),
          includeSuperseded: !parsed.booleans.has("no-superseded"),
        });
        const text =
          reviews.length === 0
            ? "No reviews recorded."
            : reviews
                .map((r) => {
                  const flag = r.missingArtifact ? "MISSING" : r.stale ? "STALE" : "FRESH";
                  return `${r.id}\t${r.verdict}\t${flag}\t${r.unit}\t${r.reviewer}\t${r.artifactSha256.slice(0, 12)}`;
                })
                .join("\n");
        printOutput(reviews, text, asJson);
        return 0;
      }

      throw new UsageError(
        `Unknown review subcommand "${subcommand ?? ""}". Expected "submit" or "list".`,
      );
    }

    case "plot": {
      const paths = getWorkspacePaths(dir);
      const result = plotWorkspace(paths, {
        outPath: getFlag(parsed, "out"),
        title: getFlag(parsed, "title"),
        metricLabel: getFlag(parsed, "metric-label"),
      });
      const textLines = [
        `Wrote staircase SVG to ${result.svgPath}`,
        `Iterations: ${result.iterations} (${result.keptCount} kept, ${result.revertedCount} reverted/vetoed)`,
        `Baseline: ${result.baselineScore ?? "none"} | Best: ${result.bestScore ?? "none"} | Delta: ${result.delta !== null ? (result.delta >= 0 ? `+${result.delta}` : `${result.delta}`) : "n/a"}`,
      ];
      printOutput(result, textLines.join("\n"), asJson);
      return 0;
    }

    case "distill": {
      const paths = getWorkspacePaths(dir);
      const result = distillWorkspace(paths);
      printOutput(
        {
          lessonsPath: result.lessonsPath,
          rsiLogPath: result.rsiLogPath,
        },
        `Distilled:\n- ${result.lessonsPath}\n- ${result.rsiLogPath}`,
        asJson,
      );
      return 0;
    }

    case "doctor": {
      const paths = getWorkspacePaths(dir);
      const report = runDoctor(paths);
      const lines = [
        `Doctor: ${report.ok ? "OK" : "FAIL"} (${report.errors} error(s), ${report.warnings} warning(s))`,
        ...report.findings.map(
          (f) => `- [${f.level.toUpperCase()}] ${f.code}${f.ref ? ` (${f.ref})` : ""}: ${f.message}`,
        ),
      ];
      printOutput(report, lines.join("\n"), asJson);
      return report.ok ? 0 : 1;
    }

    case "connect": {
      const harness = subcommand ?? "generic";
      const snippet = getConnectSnippet(harness, {
        useNpx: !parsed.booleans.has("global"),
      });
      const text = [
        `# ${snippet.harness} (${snippet.configPathHint})`,
        snippet.instructions,
        "",
        snippet.snippet,
      ].join("\n");
      printOutput(snippet, text, asJson);
      return 0;
    }

    case "evolve": {
      if (subcommand === "init") {
        const countRaw = getFlag(parsed, "islands");
        const count = countRaw !== undefined ? Number(countRaw) : undefined;
        if (count !== undefined && (!Number.isInteger(count) || count < 1)) {
          throw new UsageError(
            `Invalid integer for --islands: "${countRaw}". Expected an integer >= 1.`,
          );
        }
        const labels = parsed.flags.has("labels")
          ? getSemicolonMultiFlag(parsed, "labels")
          : undefined;
        const strategies = parsed.flags.has("strategies")
          ? getSemicolonMultiFlag(parsed, "strategies")
          : undefined;
        const trackedFiles = parsed.flags.has("track")
          ? getCsvMultiFlag(parsed, "track")
          : undefined;
        const state = initIslands(dir, {
          count,
          labels,
          strategies,
          trackedFiles,
          force: parsed.booleans.has("force"),
        });
        const lines = [
          `Initialized ${state.islands.length} island(s) under .rsi/islands/`,
          ...state.islands.map(
            (isl) => `- ${isl.id} (${isl.label}): ${isl.strategyHint}`,
          ),
        ];
        printOutput(state, lines.join("\n"), asJson);
        return 0;
      }

      if (subcommand === "status") {
        const status = evolveStatus(dir);
        if (!status.initialized) {
          printOutput(status, status.recommendationReason, asJson);
          return 1;
        }
        const lines = [
          `Islands: ${status.islandCount} (evaluated: ${status.evaluatedIslands}, valid: ${status.validIslands}, unique artifacts: ${status.uniqueArtifacts})`,
          `Generation: ${status.generation} | Total Evals: ${status.totalEvals}`,
          ...status.leaderboard.map((isl) => {
            const scoreStr = isl.bestScore !== null ? isl.bestScore.toFixed(4) : "-";
            const rtStr = isl.runtimeMs !== null ? `${isl.runtimeMs.toFixed(2)}ms` : "-";
            const validStr = isl.bestIter === null ? "UNEVAL" : isl.bestValid ? "VALID" : `FAIL(${isl.bestFailedGuardrails})`;
            return `  ${isl.id}\t${validStr}\tscore=${scoreStr}\trt=${rtStr}\tsize=${isl.codeSizeBytes}B\tevals=${isl.evalCount}\t${isl.status}`;
          }),
          `Recommendation: ${status.recommendedNextAction}${status.recommendedIslandId ? ` (${status.recommendedIslandId})` : ""} — ${status.recommendationReason}`,
        ];
        printOutput(status, lines.join("\n"), asJson);
        return 0;
      }

      if (subcommand === "select") {
        const countRaw = getFlag(parsed, "count");
        const count = countRaw !== undefined ? Number(countRaw) : undefined;
        if (count !== undefined && (!Number.isInteger(count) || count < 1)) {
          throw new UsageError(
            `Invalid integer for --count: "${countRaw}". Expected an integer >= 1.`,
          );
        }
        const selection = selectCrossoverParents(dir, { count });
        printOutput(selection, selection.synthesisBrief, asJson);
        return 0;
      }

      if (subcommand === "checkout") {
        const islandId = rest[0] ?? getFlag(parsed, "island");
        if (!islandId) {
          throw new UsageError("Usage: rsi evolve checkout <islandId> [--dir <path>] [--json]");
        }
        const result = checkoutIsland(dir, islandId);
        const text =
          result.restoredFiles.length === 0
            ? `Island ${result.islandId} snapshot ${result.source} contained no files to restore.`
            : `Restored ${result.restoredFiles.length} file(s) from island ${result.islandId} (${result.source}): ${result.restoredFiles.join(", ")}`;
        printOutput(result, text, asJson);
        return 0;
      }

      throw new UsageError(
        `Unknown evolve subcommand "${subcommand ?? ""}". Expected "init", "status", "select", or "checkout".`,
      );
    }

    case "mcp": {
      await startMcpStdioServer();
      return 0;
    }

    default:
      throw new UsageError(`Unknown command "${command}". Run "rsi --help" for usage.`);
  }
}

runCli(process.argv.slice(2))
  .then((code) => {
    if (code !== 0) {
      process.exitCode = code;
    }
  })
  .catch((err) => {
    const asJson = process.argv.includes("--json");
    const message = err instanceof Error ? err.message : String(err);
    if (asJson) {
      process.stderr.write(`${JSON.stringify({ error: message })}\n`);
    } else {
      process.stderr.write(`Error: ${message}\n`);
    }
    process.exitCode = 2;
  });
