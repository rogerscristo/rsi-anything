export * from "./types.js";

export {
  RSI_DIR_NAME,
  appendJsonl,
  assertWorkspaceInitialized,
  atomicWriteFile,
  atomicWriteJson,
  computeFileSha256,
  computeSourceFingerprint,
  deepMerge,
  ensureRsiDir,
  getWorkspacePaths,
  isPlainObject,
  isWorkspaceInitialized,
  nowIso,
  readJson,
  readJsonIfExists,
  readJsonl,
  resolveWorkspaceRoot,
} from "./core/storage.js";

export { checkPrompt, compileGuardrails } from "./core/guard.js";
export type { GuardOptions } from "./core/guard.js";

export {
  DEFAULT_CRITIC_TIMEOUT_MS,
  checkPromptWithCritic,
  parseCriticVerdict,
} from "./core/critic.js";
export type {
  CheckPromptWithCriticInput,
  CriticRulePayload,
  CriticVerdictPayload,
} from "./core/critic.js";

export {
  checkoutIsland,
  evolveStatus,
  getIslandsDir,
  getIslandsStatePath,
  initIslands,
  loadIslandState,
  recordIslandIteration,
  saveIslandState,
  selectCrossoverParents,
} from "./core/evolve.js";
export type {
  CheckoutIslandResult,
  CrossoverParent,
  CrossoverSelection,
  EvolveNextAction,
  EvolveStatus,
  InitIslandsOptions,
  IslandRecordResult,
} from "./core/evolve.js";

export {
  advanceDefect,
  captureDefect,
  createEmptyRegistry,
  formatDefectId,
  listDefects,
  loadDefectRegistry,
  reopenDefect,
  saveDefectRegistry,
  verifyDefect,
} from "./core/defects.js";
export type {
  AdvanceDefectOptions,
  CaptureDefectInput,
  ListDefectsFilter,
  ReopenDefectOptions,
  VerifyDefectOptions,
  VerifyDefectResult,
} from "./core/defects.js";

export {
  computeGuardrailViolationMagnitude,
  computeTotalViolationMagnitude,
  evaluateDecision,
} from "./core/decision.js";
export type { EvaluateDecisionInput } from "./core/decision.js";

export { computeFrontier, getWorkspaceFrontier } from "./core/frontier.js";
export type {
  ComputeFrontierOptions,
  FrontierEntry,
  FrontierResult,
  WorkspaceFrontierOptions,
} from "./core/frontier.js";

export { checkoutIteration, runIteration } from "./core/runner.js";
export type {
  CheckoutIterationOptions,
  CheckoutIterationResult,
  RunIterationOptions,
  RunIterationResult,
} from "./core/runner.js";

export {
  createEmptyReviewLedger,
  listReviews,
  loadReviewLedger,
  submitReview,
} from "./core/review.js";
export type { ListReviewsOptions, SubmitReviewInput } from "./core/review.js";

export { distillWorkspace } from "./core/distill.js";
export type { DistillResult } from "./core/distill.js";

export { generateStaircaseSvg, plotWorkspace } from "./core/plot.js";
export type {
  PlotSvgOptions,
  PlotWorkspaceOptions,
  PlotWorkspaceResult,
} from "./core/plot.js";

export { runDoctor } from "./core/doctor.js";

export { getTemplateConfig, initWorkspace } from "./core/templates.js";
export type {
  InitWorkspaceOptions,
  InitWorkspaceResult,
} from "./core/templates.js";

export { getConnectSnippet } from "./core/connect.js";
export type { ConnectOptions, ConnectSnippet } from "./core/connect.js";

export { getWorkspaceStatus } from "./core/status.js";

export { createRsiMcpServer, startMcpStdioServer } from "./mcp/server.js";
