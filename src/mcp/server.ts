import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  DEFECT_SEVERITIES,
  DEFECT_STAGES,
  LOOP_TYPES,
  TEMPLATE_NAMES,
} from "../types.js";
import {
  advanceDefect,
  captureDefect,
  loadDefectRegistry,
  saveDefectRegistry,
  verifyDefect,
} from "../core/defects.js";
import { distillWorkspace } from "../core/distill.js";
import { getWorkspaceFrontier } from "../core/frontier.js";
import { checkPrompt, compileGuardrails } from "../core/guard.js";
import { submitReview } from "../core/review.js";
import { checkoutIteration, runIteration } from "../core/runner.js";
import { getWorkspaceStatus } from "../core/status.js";
import {
  assertWorkspaceInitialized,
  atomicWriteJson,
  getWorkspacePaths,
  normalizeTrackedFiles,
  resolveWorkspaceRoot,
} from "../core/storage.js";
import { initWorkspace } from "../core/templates.js";

function jsonResult(data: unknown) {
  return {
    content: [
      {
        type: "text" as const,
        text: JSON.stringify(data, null, 2),
      },
    ],
  };
}

function errorResult(err: unknown) {
  const message = err instanceof Error ? err.message : String(err);
  return {
    isError: true,
    content: [
      {
        type: "text" as const,
        text: JSON.stringify({ error: message }, null, 2),
      },
    ],
  };
}

export function createRsiMcpServer(): McpServer {
  const server = new McpServer({
    name: "rsi-anything",
    version: "2.2.0",
  });

  server.tool(
    "rsi_init",
    "Initialize a .rsi/ workspace from a clean starter template.",
    {
      dir: z.string().optional().describe("Workspace root directory (defaults to cwd)."),
      template: z.enum(TEMPLATE_NAMES).optional().describe("Starter template name."),
      name: z.string().optional().describe("Project display name."),
      force: z.boolean().optional().describe("Overwrite existing .rsi/config.json."),
      minImprovementDelta: z.number().finite().min(0).optional().describe("Minimum composite score delta required for KEEP."),
      tieBreakMetric: z.string().min(1).optional().describe("Secondary tie-break metric name."),
      tieBreakDirection: z.enum(["min", "max"]).optional().describe("Direction for tie-break metric optimization."),
      tieBreakMinDelta: z.number().finite().min(0).optional().describe("Minimum delta required on tie-break metric."),
      trackedFiles: z.array(z.string()).optional().describe("Relative file paths to snapshot on KEEP and auto-revert on REVERT/OUTER_ESCALATE."),
      autoDefect: z.boolean().optional().describe("Automatically capture failed guardrails into defects.json."),
    },
    async (args) => {
      try {
        const trackedFiles =
          args.trackedFiles !== undefined
            ? normalizeTrackedFiles(resolveWorkspaceRoot(args.dir), args.trackedFiles)
            : undefined;
        const result = initWorkspace(args.dir, {
          template: args.template,
          name: args.name,
          force: args.force,
          minImprovementDelta: args.minImprovementDelta,
          tieBreakMetric: args.tieBreakMetric,
          tieBreakDirection: args.tieBreakDirection,
          tieBreakMinDelta: args.tieBreakMinDelta,
        });
        if (trackedFiles !== undefined || args.autoDefect !== undefined) {
          if (trackedFiles !== undefined) {
            result.config.trackedFiles = trackedFiles;
          }
          if (args.autoDefect !== undefined) {
            result.config.autoCaptureDefects = args.autoDefect;
          }
          atomicWriteJson(result.paths.configPath, result.config);
        }
        return jsonResult({
          created: result.created,
          workspaceDir: result.paths.rsiDir,
          config: result.config,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "rsi_status",
    "Return current .rsi/ workspace status, best score, Phase-I repair state, defect counts, review health, and optional Pareto frontier.",
    {
      dir: z.string().optional().describe("Workspace root directory (defaults to cwd)."),
      includeFrontier: z.boolean().optional().describe("Include computed Pareto frontier summary."),
      frontierX: z.string().optional().describe("X-axis metric name for frontier (default: runtime_ms)."),
      frontierY: z.string().optional().describe("Y-axis metric name for frontier (default: compositeScore)."),
    },
    async (args) => {
      try {
        const status = getWorkspaceStatus(args.dir);
        if (args.includeFrontier && status.initialized) {
          const frontier = getWorkspaceFrontier({
            dir: args.dir,
            xMetric: args.frontierX,
            yMetric: args.frontierY,
          });
          return jsonResult({ ...status, frontier });
        }
        return jsonResult(status);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "rsi_guard_compile",
    "Compile active defect guardrails into deduplicated positive/negative prompt constraints.",
    {
      dir: z.string().optional().describe("Workspace root directory (defaults to cwd)."),
      scopes: z.array(z.string()).optional().describe("Filter guardrails to matching scopes plus global."),
    },
    async (args) => {
      try {
        const paths = getWorkspacePaths(args.dir);
        assertWorkspaceInitialized(paths);
        const registry = loadDefectRegistry(paths);
        return jsonResult(compileGuardrails(registry, { scopes: args.scopes }));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "rsi_guard_check",
    "Lint a candidate prompt against negation-aware active defect guardrails.",
    {
      dir: z.string().optional().describe("Workspace root directory (defaults to cwd)."),
      prompt: z.string().describe("Candidate prompt text to check."),
      scopes: z.array(z.string()).optional().describe("Filter checks to matching scopes plus global."),
    },
    async (args) => {
      try {
        const paths = getWorkspacePaths(args.dir);
        assertWorkspaceInitialized(paths);
        const registry = loadDefectRegistry(paths);
        return jsonResult(checkPrompt(registry, args.prompt, { scopes: args.scopes }));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "rsi_defect_capture",
    "Capture a new defect into the 5-step Defect Registry at stage 'open'.",
    {
      dir: z.string().optional().describe("Workspace root directory (defaults to cwd)."),
      title: z.string().min(1).describe("Short defect title."),
      description: z.string().optional().describe("Detailed description."),
      severity: z.enum(DEFECT_SEVERITIES).optional().describe("Defect severity."),
      scopes: z.array(z.string()).optional().describe("Scope tags for guardrail targeting."),
      loopType: z.enum(LOOP_TYPES).optional().describe("Inner-loop tunable or outer-loop generation defect."),
      positiveConstraint: z.string().optional().describe("Required positive instruction."),
      negativeConstraint: z.string().optional().describe("Explicit constraint to avoid."),
      forbiddenPatterns: z.array(z.string()).optional().describe("Case-insensitive regexes forbidden in affirmed prompt text."),
      requiredTokens: z.array(z.string()).optional().describe("Tokens required when contextTriggers match (or always if empty)."),
      contextTriggers: z.array(z.string()).optional().describe("Optional trigger expressions gating requiredTokens."),
      faultUnits: z.array(z.string()).optional().describe("Affected unit identifiers."),
      note: z.string().optional().describe("Initial note."),
    },
    async (args) => {
      try {
        const paths = getWorkspacePaths(args.dir);
        assertWorkspaceInitialized(paths);
        const registry = loadDefectRegistry(paths);
        const { registry: updated, defect } = captureDefect(registry, args);
        saveDefectRegistry(paths, updated);
        return jsonResult(defect);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "rsi_defect_advance",
    "Advance a defect to its next legal stage (open -> swept -> guarded -> gated -> verified), or verify atomically with verifyAll: true.",
    {
      dir: z.string().optional().describe("Workspace root directory (defaults to cwd)."),
      id: z.string().min(1).describe("Defect ID (e.g. DEF-001)."),
      stage: z.enum(DEFECT_STAGES).optional().describe("Target next stage (required unless verifyAll is true)."),
      verifyAll: z.boolean().optional().describe("Atomically advance through all remaining stages to 'verified'."),
      note: z.string().optional().describe("Transition note."),
      evidence: z.string().optional().describe("Supporting evidence or command output."),
      sweepScope: z.string().optional().describe("Scope swept during 'swept' stage."),
      gateName: z.string().optional().describe("Gate name added during 'gated' stage."),
      nonCircular: z.boolean().optional().describe("Whether the gate is non-circular."),
      verificationEvidence: z.string().optional().describe("Verification evidence for 'verified' stage."),
      positiveConstraint: z.string().optional(),
      negativeConstraint: z.string().optional(),
      forbiddenPatterns: z.array(z.string()).optional(),
      requiredTokens: z.array(z.string()).optional(),
      contextTriggers: z.array(z.string()).optional(),
      faultUnits: z.array(z.string()).optional(),
    },
    async (args) => {
      try {
        const paths = getWorkspacePaths(args.dir);
        assertWorkspaceInitialized(paths);
        const registry = loadDefectRegistry(paths);
        if (args.verifyAll) {
          const { registry: updated, defect, alreadyVerified } = verifyDefect(
            registry,
            args.id,
            args,
          );
          if (!alreadyVerified) {
            saveDefectRegistry(paths, updated);
          }
          return jsonResult({ ...defect, alreadyVerified });
        }
        if (!args.stage) {
          throw new Error("rsi_defect_advance requires 'stage' unless 'verifyAll' is true.");
        }
        const { registry: updated, defect } = advanceDefect(registry, args.id, args.stage, args);
        saveDefectRegistry(paths, updated);
        return jsonResult(defect);
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "rsi_run_iteration",
    "Execute an RSI evaluation iteration, apply hard guardrail veto / keep-revert rules, and record the ledger entry.",
    {
      dir: z.string().optional().describe("Workspace root directory (defaults to cwd)."),
      exec: z.string().optional().describe("Evaluation command emitting EvaluationReport JSON on stdout."),
      scoreFile: z.string().optional().describe("Path to EvaluationReport JSON file."),
      paramPatch: z.record(z.string(), z.unknown()).optional().describe("Parameter patch merged onto current best config."),
      label: z.string().optional().describe("Short label for this experiment."),
      isBaseline: z.boolean().optional().describe("Force recording this iteration as baseline."),
      force: z.boolean().optional().describe("Allow overwriting an existing best_config when isBaseline is true."),
      timeoutMs: z.number().int().positive().optional().describe("Evaluator command timeout in milliseconds (default: 60000)."),
      parentIteration: z.number().int().positive().optional().describe("Branch parameter patch from an earlier ledger iteration."),
      minImprovementDelta: z.number().finite().min(0).optional().describe("Override minimum composite score delta for KEEP."),
      tieBreak: z
        .object({
          metric: z.string().min(1),
          direction: z.enum(["min", "max"]),
          minDelta: z.number().finite().min(0).optional(),
        })
        .nullable()
        .optional()
        .describe("Override tie-break rule for equal composite scores (or null to disable)."),
      checkoutBeforeRun: z
        .union([z.number().int().positive(), z.enum(["best", "repair"])])
        .optional()
        .describe("Restore tracked files from a snapshot (iter number, 'best', or 'repair') before evaluating."),
      trackedFiles: z.array(z.string()).optional().describe("Override tracked files to snapshot/auto-revert."),
      noAutoRevert: z.boolean().optional().describe("Disable automatic restore of tracked files on REVERT/OUTER_ESCALATE."),
      autoDefect: z.boolean().optional().describe("Override automatic guardrail-veto defect capture."),
    },
    async (args) => {
      try {
        const checkedOut =
          args.checkoutBeforeRun !== undefined
            ? checkoutIteration({ dir: args.dir, iteration: args.checkoutBeforeRun })
            : undefined;
        const result = runIteration({
          dir: args.dir,
          exec: args.exec,
          scoreFile: args.scoreFile,
          paramPatch: args.paramPatch,
          label: args.label,
          isBaseline: args.isBaseline,
          force: args.force,
          timeoutMs: args.timeoutMs,
          parentIteration: args.parentIteration,
          minImprovementDelta: args.minImprovementDelta,
          tieBreak: args.tieBreak,
          trackedFiles: args.trackedFiles,
          noAutoRevert: args.noAutoRevert,
          autoDefect: args.autoDefect,
        });
        return jsonResult(
          checkedOut ? { ...result, checkedOut } : result,
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "rsi_review_submit",
    "Submit an independent adversarial review record (rejects self-certification and records artifact SHA-256).",
    {
      dir: z.string().optional().describe("Workspace root directory (defaults to cwd)."),
      unit: z.string().min(1).describe("Unit identifier being reviewed."),
      artifactPath: z.string().min(1).describe("Path to the artifact file on disk."),
      generator: z.string().min(1).describe("Identity that generated the artifact."),
      reviewer: z.string().min(1).describe("Distinct identity reviewing the artifact."),
      verdict: z.enum(["PASS", "FAIL", "SUPERSEDED"]).describe("Review verdict."),
      notes: z.string().optional().describe("Review notes."),
      defectsFound: z.array(z.string()).optional().describe("Defect IDs or descriptions found."),
    },
    async (args) => {
      try {
        const paths = getWorkspacePaths(args.dir);
        assertWorkspaceInitialized(paths);
        const result = submitReview(paths, args);
        return jsonResult({
          review: result.review,
          supersededIds: result.supersededIds,
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "rsi_distill",
    "Deterministically regenerate .rsi/LESSONS.md and .rsi/RSI_LOG.md from current workspace state.",
    {
      dir: z.string().optional().describe("Workspace root directory (defaults to cwd)."),
    },
    async (args) => {
      try {
        const paths = getWorkspacePaths(args.dir);
        const result = distillWorkspace(paths);
        return jsonResult({
          lessonsPath: result.lessonsPath,
          rsiLogPath: result.rsiLogPath,
          lessonsBytes: Buffer.byteLength(result.lessons, "utf8"),
          rsiLogBytes: Buffer.byteLength(result.rsiLog, "utf8"),
        });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  return server;
}

export async function startMcpStdioServer(): Promise<void> {
  const server = createRsiMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}
