import fs from "node:fs";
import path from "node:path";
import {
  TEMPLATE_NAMES,
  type RsiConfig,
  type TemplateName,
  type TieBreakDirection,
  type WorkspacePaths,
} from "../types.js";
import { createEmptyRegistry } from "./defects.js";
import { createEmptyReviewLedger } from "./review.js";
import {
  atomicWriteFile,
  atomicWriteJson,
  ensureRsiDir,
  getWorkspacePaths,
  nowIso,
} from "./storage.js";

export interface InitWorkspaceOptions {
  template?: TemplateName;
  name?: string;
  force?: boolean;
  minImprovementDelta?: number;
  tieBreakMetric?: string;
  tieBreakDirection?: TieBreakDirection;
  tieBreakMinDelta?: number;
  fingerprintPaths?: string[];
  evalCommand?: string;
  scoreFile?: string;
}

export interface InitWorkspaceResult {
  paths: WorkspacePaths;
  config: RsiConfig;
  created: boolean;
}

interface TemplateSpec {
  description: string;
  minImprovementDelta: number;
  fingerprintPaths: string[];
  scopes: string[];
  defaultParams: Record<string, unknown>;
  weights: Record<string, number>;
}

const TEMPLATES: Record<TemplateName, TemplateSpec> = {
  general: {
    description: "General-purpose recursive self-improvement workspace.",
    minImprovementDelta: 0.01,
    fingerprintPaths: ["src"],
    scopes: ["generation", "evaluation", "prompt"],
    defaultParams: {
      temperature: 0.2,
      maxRetries: 2,
    },
    weights: {
      quality: 0.6,
      reliability: 0.4,
    },
  },
  sprites: {
    description: "2D sprite sheets, animation frames, and pixel-consistency pipelines.",
    minImprovementDelta: 0.01,
    fingerprintPaths: ["assets", "scripts"],
    scopes: ["character", "animation", "palette", "prompt"],
    defaultParams: {
      frameCount: 8,
      outlineWidth: 1,
      paletteSize: 32,
      alignmentTolerancePx: 1,
    },
    weights: {
      silhouetteConsistency: 0.35,
      frameAlignment: 0.3,
      paletteAdherence: 0.2,
      animationSmoothness: 0.15,
    },
  },
  media: {
    description: "Audio, video, and multimodal generation workflows.",
    minImprovementDelta: 0.01,
    fingerprintPaths: ["assets", "scripts"],
    scopes: ["audio", "video", "timing", "caption", "prompt"],
    defaultParams: {
      targetLufs: -16,
      peakLimitDb: -1.5,
      fadeMs: 40,
      crossfadeMs: 120,
    },
    weights: {
      fidelity: 0.35,
      syncAccuracy: 0.3,
      pacing: 0.2,
      cleanliness: 0.15,
    },
  },
  evals: {
    description: "Benchmark harnesses, LLM grading suites, and agent eval loops.",
    minImprovementDelta: 0.005,
    fingerprintPaths: ["src", "prompts", "evals"],
    scopes: ["prompt", "rubric", "retrieval", "reasoning"],
    defaultParams: {
      temperature: 0,
      topP: 1,
      fewShotCount: 3,
      maxTokens: 2048,
    },
    weights: {
      passRate: 0.5,
      groundedness: 0.25,
      consistency: 0.15,
      latency: 0.1,
    },
  },
  ui: {
    description: "Frontend layouts, design systems, accessibility, and visual regression loops.",
    minImprovementDelta: 0.01,
    fingerprintPaths: ["src"],
    scopes: ["layout", "accessibility", "contrast", "responsive", "motion"],
    defaultParams: {
      spacingScale: 4,
      minContrastRatio: 4.5,
      maxLineLengthCh: 72,
      motionDurationMs: 180,
    },
    weights: {
      visualHierarchy: 0.35,
      accessibility: 0.3,
      responsiveness: 0.2,
      consistency: 0.15,
    },
  },
};

export function getTemplateConfig(
  template: TemplateName = "general",
  name?: string,
): RsiConfig {
  if (!TEMPLATE_NAMES.includes(template)) {
    throw new Error(
      `Unknown template "${String(template)}". Expected one of: ${TEMPLATE_NAMES.join(", ")}.`,
    );
  }
  const spec = TEMPLATES[template];
  return {
    version: 1,
    name: name?.trim() || "rsi-project",
    template,
    description: spec.description,
    minImprovementDelta: spec.minImprovementDelta,
    defaultGenerator: "generator-agent",
    fingerprintPaths: [...spec.fingerprintPaths],
    scopes: [...spec.scopes],
    defaultParams: structuredClone(spec.defaultParams),
    weights: { ...spec.weights },
    updatedAt: nowIso(),
  };
}

export function initWorkspace(
  rootDir?: string,
  options: InitWorkspaceOptions = {},
): InitWorkspaceResult {
  const paths = getWorkspacePaths(rootDir);
  const template: TemplateName = options.template ?? "general";
  const projectName = options.name?.trim() || path.basename(paths.rootDir) || "rsi-project";

  if (fs.existsSync(paths.configPath) && !options.force) {
    throw new Error(
      `RSI workspace already initialized at ${paths.rsiDir}. Use --force to overwrite.`,
    );
  }

  ensureRsiDir(paths);

  const config = getTemplateConfig(template, projectName);
  if (options.minImprovementDelta !== undefined) {
    if (
      !Number.isFinite(options.minImprovementDelta) ||
      options.minImprovementDelta < 0
    ) {
      throw new Error("minImprovementDelta must be a non-negative finite number.");
    }
    config.minImprovementDelta = options.minImprovementDelta;
  }
  if (options.tieBreakMetric?.trim()) {
    config.tieBreakMetric = options.tieBreakMetric.trim();
    config.tieBreakDirection = options.tieBreakDirection ?? "min";
  } else if (options.tieBreakDirection !== undefined) {
    config.tieBreakDirection = options.tieBreakDirection;
  }
  if (options.tieBreakMinDelta !== undefined) {
    if (
      !Number.isFinite(options.tieBreakMinDelta) ||
      options.tieBreakMinDelta < 0
    ) {
      throw new Error("tieBreakMinDelta must be a non-negative finite number.");
    }
    config.tieBreakMinDelta = options.tieBreakMinDelta;
  }
  if (options.fingerprintPaths && options.fingerprintPaths.length > 0) {
    config.fingerprintPaths = [...options.fingerprintPaths];
  }
  if (options.evalCommand?.trim()) {
    config.evalCommand = options.evalCommand.trim();
  }
  if (options.scoreFile?.trim()) {
    config.scoreFile = options.scoreFile.trim();
  }

  atomicWriteJson(paths.configPath, config);

  if (options.force || !fs.existsSync(paths.defectsPath)) {
    atomicWriteJson(paths.defectsPath, createEmptyRegistry());
  }
  if (options.force || !fs.existsSync(paths.reviewsPath)) {
    atomicWriteJson(paths.reviewsPath, createEmptyReviewLedger());
  }
  if (options.force || !fs.existsSync(paths.ledgerPath)) {
    atomicWriteFile(paths.ledgerPath, "");
  }

  return {
    paths,
    config,
    created: true,
  };
}
