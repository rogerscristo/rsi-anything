import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import {
  CASCADE_MODES,
  DEFECT_SEVERITIES,
  DEFECT_STAGES,
  LOOP_TYPES,
  TEMPLATE_NAMES,
} from "../types.js";
import { checkPromptWithCritic } from "../core/critic.js";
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
import { VERSION } from "../version.js";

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
    version: VERSION,
  });

  server.tool(
    "rsi_init",
    "Init .rsi/ workspace.",
    {
      dir: z.string().optional(),
      template: z.enum(TEMPLATE_NAMES).optional(),
      name: z.string().optional(),
      force: z.boolean().optional(),
      minImprovementDelta: z.number().finite().min(0).optional(),
      tieBreakMetric: z.string().min(1).optional(),
      tieBreakDirection: z.enum(["min", "max"]).optional(),
      tieBreakMinDelta: z.number().finite().min(0).optional(),
      trackedFiles: z.array(z.string()).optional(),
      autoDefect: z.boolean().optional(),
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
    "Read .rsi/ status, repair state, stagnation, and optional Pareto frontier.",
    {
      dir: z.string().optional(),
      includeFrontier: z.boolean().optional(),
      frontierX: z.string().optional(),
      frontierY: z.string().optional(),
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
    "Compile active defect guardrails.",
    {
      dir: z.string().optional(),
      scopes: z.array(z.string()).optional(),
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
    "Check prompt against guards.",
    {
      dir: z.string().optional(),
      prompt: z.string(),
      scopes: z.array(z.string()).optional(),
      advisory: z.boolean().optional(),
      criticUrl: z.string().optional(),
      criticModel: z.string().optional(),
      criticCmd: z.string().optional(),
      cascadeMode: z.enum(CASCADE_MODES).optional(),
    },
    async (args) => {
      try {
        const paths = getWorkspacePaths(args.dir);
        assertWorkspaceInitialized(paths);
        const registry = loadDefectRegistry(paths);
        if (args.criticUrl || args.criticCmd) {
          return jsonResult(
            await checkPromptWithCritic({
              prompt: args.prompt,
              compiledGuards: registry,
              scopes: args.scopes,
              mode: args.cascadeMode ?? "triggered",
              advisory: args.advisory,
              critic: {
                url: args.criticUrl,
                model: args.criticModel,
                cmd: args.criticCmd,
              },
            }),
          );
        }
        return jsonResult(
          checkPrompt(registry, args.prompt, {
            scopes: args.scopes,
            advisory: args.advisory,
          }),
        );
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.tool(
    "rsi_defect_capture",
    "Capture defect at stage 'open'.",
    {
      dir: z.string().optional(),
      title: z.string().min(1),
      description: z.string().optional(),
      severity: z.enum(DEFECT_SEVERITIES).optional(),
      scopes: z.array(z.string()).optional(),
      loopType: z.enum(LOOP_TYPES).optional(),
      positiveConstraint: z.string().optional(),
      negativeConstraint: z.string().optional(),
      forbiddenPatterns: z.array(z.string()).optional(),
      requiredTokens: z.array(z.string()).optional(),
      contextTriggers: z.array(z.string()).optional(),
      faultUnits: z.array(z.string()).optional(),
      note: z.string().optional(),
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
    "Advance defect stage; stage='verified' or verifyAll fast-forwards.",
    {
      dir: z.string().optional(),
      id: z.string().min(1),
      stage: z.enum(DEFECT_STAGES).optional(),
      verifyAll: z.boolean().optional(),
      note: z.string().optional(),
      evidence: z.string().optional(),
      sweepScope: z.string().optional(),
      gateName: z.string().optional(),
      nonCircular: z.boolean().optional(),
      verificationEvidence: z.string().optional(),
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
        if (args.verifyAll || (args.stage === "verified" && args.verifyAll !== false)) {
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
    "Run eval iteration with guardrail veto, Phase-I repair, and ledger write.",
    {
      dir: z.string().optional(),
      exec: z.string().optional(),
      scoreFile: z.string().optional(),
      paramPatch: z.record(z.string(), z.unknown()).optional(),
      label: z.string().optional(),
      isBaseline: z.boolean().optional(),
      force: z.boolean().optional(),
      timeoutMs: z.number().int().positive().optional(),
      parentIteration: z.number().int().positive().optional(),
      fromIter: z
        .union([z.number().int().positive(), z.enum(["best", "repair"])])
        .optional(),
      minImprovementDelta: z.number().finite().min(0).optional(),
      tieBreak: z
        .object({
          metric: z.string().min(1),
          direction: z.enum(["min", "max"]),
          minDelta: z.number().finite().min(0).optional(),
        })
        .nullable()
        .optional(),
      checkoutBeforeRun: z
        .union([z.number().int().positive(), z.enum(["best", "repair"])])
        .optional(),
      trackedFiles: z.array(z.string()).optional(),
      noAutoRevert: z.boolean().optional(),
      autoDefect: z.boolean().optional(),
    },
    async (args) => {
      try {
        const effectiveCheckout = args.checkoutBeforeRun ?? args.fromIter;
        const checkedOut =
          effectiveCheckout !== undefined
            ? checkoutIteration({ dir: args.dir, iteration: effectiveCheckout })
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
          parentIteration:
            args.parentIteration ??
            (typeof args.fromIter === "number" ? args.fromIter : undefined),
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
    "Submit independent review (generator != reviewer, artifact SHA-256).",
    {
      dir: z.string().optional(),
      unit: z.string().min(1),
      artifactPath: z.string().min(1),
      generator: z.string().min(1),
      reviewer: z.string().min(1),
      verdict: z.enum(["PASS", "FAIL", "SUPERSEDED"]),
      notes: z.string().optional(),
      defectsFound: z.array(z.string()).optional(),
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
    "Regenerate .rsi/LESSONS.md and .rsi/RSI_LOG.md.",
    {
      dir: z.string().optional(),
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
