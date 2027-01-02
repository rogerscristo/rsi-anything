export const DEFECT_STAGES = [
  "open",
  "swept",
  "guarded",
  "gated",
  "verified",
] as const;

export type DefectStage = (typeof DEFECT_STAGES)[number];

export const DEFECT_SEVERITIES = ["critical", "high", "medium", "low"] as const;

export type DefectSeverity = (typeof DEFECT_SEVERITIES)[number];

export const LOOP_TYPES = [
  "INNER_LOOP_TUNABLE",
  "OUTER_LOOP_GENERATION",
] as const;

export type LoopType = (typeof LOOP_TYPES)[number];

export const DECISIONS = [
  "BASELINE",
  "KEEP",
  "REPAIR_KEEP",
  "REVERT",
  "OUTER_ESCALATE",
] as const;

export type Decision = (typeof DECISIONS)[number];

export const REVIEW_VERDICTS = ["PASS", "FAIL", "SUPERSEDED"] as const;

export type ReviewVerdict = (typeof REVIEW_VERDICTS)[number];

export const TEMPLATE_NAMES = [
  "general",
  "sprites",
  "media",
  "evals",
  "ui",
] as const;

export type TemplateName = (typeof TEMPLATE_NAMES)[number];

export const HARNESS_NAMES = [
  "claude-code",
  "claude-desktop",
  "cursor",
  "windsurf",
  "vscode",
  "codex",
  "opencode",
  "antigravity",
  "t3-code",
  "zed",
  "cline",
  "roo-code",
  "goose",
  "generic",
] as const;

export type HarnessName = (typeof HARNESS_NAMES)[number];

export type TieBreakDirection = "min" | "max";

export interface TieBreakRule {
  metric: string;
  direction: TieBreakDirection;
  minDelta?: number;
}

export interface RsiConfig {
  version: 1;
  name: string;
  template: TemplateName;
  description?: string;
  minImprovementDelta: number;
  tieBreakMetric?: string;
  tieBreakDirection?: TieBreakDirection;
  tieBreakMinDelta?: number;
  defaultGenerator?: string;
  fingerprintPaths: string[];
  evalCommand?: string;
  scoreFile?: string;
  trackedFiles?: string[];
  autoCaptureDefects?: boolean;
  scopes?: string[];
  defaultParams: Record<string, unknown>;
  weights?: Record<string, number>;
  updatedAt: string;
}

export interface BestConfigFile {
  version: 1;
  iteration: number;
  compositeScore: number;
  params: Record<string, unknown>;
  metrics?: Record<string, number>;
  sourceFingerprint: string;
  updatedAt: string;
}

export interface BestRepairFile {
  version: 1;
  iteration: number;
  compositeScore: number;
  failedGuardrailCount: number;
  violationMagnitude?: number;
  failedGuardrails: string[];
  params: Record<string, unknown>;
  metrics?: Record<string, number>;
  sourceFingerprint: string;
  updatedAt: string;
}

export interface DefectHistoryEntry {
  stage: DefectStage;
  timestamp: string;
  note?: string;
  evidence?: string;
}

export interface Defect {
  id: string;
  title: string;
  description: string;
  severity: DefectSeverity;
  stage: DefectStage;
  scopes: string[];
  loopType: LoopType;
  positiveConstraint?: string;
  negativeConstraint?: string;
  forbiddenPatterns: string[];
  requiredTokens: string[];
  contextTriggers: string[];
  sweepScope?: string;
  gateName?: string;
  nonCircular?: boolean;
  verificationEvidence?: string;
  recurrenceCount?: number;
  faultUnits: string[];
  createdAt: string;
  updatedAt: string;
  history: DefectHistoryEntry[];
}

export interface DefectRegistry {
  version: 1;
  nextId: number;
  defects: Defect[];
  updatedAt: string;
}

export interface GuardrailResult {
  name: string;
  passed: boolean;
  nonCircular?: boolean;
  value?: number | string | boolean;
  threshold?: number | string | boolean;
  violationMagnitude?: number;
  detail?: string;
}

export interface Bottleneck {
  id?: string;
  name: string;
  loopType: LoopType;
  severity?: DefectSeverity;
  score?: number;
  impact?: number;
  faultUnits: string[];
  diagnosis: string;
  prescription: string;
  promptPatch?: string;
  suggestedParams?: Record<string, unknown>;
}

export interface EvaluationReport {
  compositeScore: number;
  metrics: Record<string, number>;
  guardrails: GuardrailResult[];
  bottlenecks: Bottleneck[];
  graderVersion?: string;
  summary?: string;
  timestamp?: string;
}

export interface OuterLoopPatch {
  defectId?: string;
  bottleneckName: string;
  severity: DefectSeverity;
  faultUnits: string[];
  diagnosis: string;
  prescription: string;
  promptPatch: string;
  createdAt: string;
}

export interface NextGenPatchesFile {
  version: 1;
  iteration: number;
  sourceFingerprint: string;
  updatedAt: string;
  patches: OuterLoopPatch[];
}

export interface DecisionOutcome {
  decision: Decision;
  reason: string;
  scoreDelta: number | null;
  failedGuardrails: GuardrailResult[];
  violationMagnitude?: number;
  outerLoopPatches: OuterLoopPatch[];
}

export interface ExperimentEntry {
  iteration: number;
  parentIteration?: number;
  timestamp: string;
  label?: string;
  decision: Decision;
  reason: string;
  compositeScore: number;
  bestScoreBefore: number | null;
  bestScoreAfter: number;
  scoreDelta: number | null;
  paramPatch: Record<string, unknown>;
  paramsSnapshot: Record<string, unknown>;
  metrics: Record<string, number>;
  guardrails: GuardrailResult[];
  failedGuardrails: string[];
  outerLoopPatches: OuterLoopPatch[];
  sourceFingerprint: string;
}

export interface ReviewRecord {
  id: string;
  unit: string;
  artifactPath: string;
  artifactSha256: string;
  generator: string;
  reviewer: string;
  verdict: ReviewVerdict;
  notes: string;
  defectsFound: string[];
  createdAt: string;
  supersededAt?: string;
  supersededBy?: string;
}

export interface ReviewLedger {
  version: 1;
  reviews: ReviewRecord[];
  updatedAt: string;
}

export interface ReviewWithStatus extends ReviewRecord {
  stale: boolean;
  missingArtifact: boolean;
  currentSha256: string | null;
}

export interface GuardViolation {
  defectId: string;
  severity: DefectSeverity;
  rule: "forbidden_pattern" | "missing_required_token";
  detail: string;
}

export interface CompiledGuardrails {
  scopes: string[];
  defectIds: string[];
  positiveConstraints: string[];
  negativeConstraints: string[];
  promptBlock: string;
}

export type GuardVerdict = "pass" | "needs_semantic_review" | "block";

export const CASCADE_MODES = ["ambiguous", "triggered", "always"] as const;

export type CascadeMode = (typeof CASCADE_MODES)[number];

export interface CriticConfig {
  url?: string;
  model?: string;
  apiKey?: string;
  cmd?: string;
  timeoutMs?: number;
}

export interface Stage2Decision {
  defectId: string;
  violates: boolean;
  reason: string;
  confidence?: number;
}

export interface GuardCheckResult {
  passed: boolean;
  verdict: GuardVerdict;
  reviewReasons?: string[];
  violations: GuardViolation[];
  stage1Violations?: GuardViolation[];
  checkedDefects: number;
  scopes: string[];
  stage2Invoked?: boolean;
  stage2LatencyMs?: number;
  stage2Overturned?: boolean;
  stage2Model?: string;
  stage2Decisions?: Stage2Decision[];
  criticError?: string;
}

export const ISLAND_STATUSES = ["active", "stagnated", "converged"] as const;

export type IslandStatus = (typeof ISLAND_STATUSES)[number];

export interface IslandState {
  id: string;
  label: string;
  strategyHint: string;
  parentIter: number | null;
  bestIter: number | null;
  bestScore: number | null;
  bestValid: boolean;
  bestFailedGuardrails: number;
  bestViolationMagnitude: number;
  runtimeMs: number | null;
  evalCount: number;
  codeSizeBytes: number;
  artifactSha256: string | null;
  snapshotDir: string;
  stagnationCount: number;
  status: IslandStatus;
  updatedAt: string;
}

export interface CrossoverRecord {
  generation: number;
  timestamp: string;
  parentIslandIds: string[];
  parentIters: Array<number | null>;
  childIslandId?: string;
  childIter?: number;
}

export interface IslandArchiveState {
  version: 1;
  generation: number;
  totalEvals: number;
  islands: IslandState[];
  crossoverHistory: CrossoverRecord[];
  updatedAt: string;
}

export interface DoctorFinding {
  level: "error" | "warn" | "info";
  code: string;
  message: string;
  ref?: string;
}

export interface DoctorReport {
  ok: boolean;
  errors: number;
  warnings: number;
  findings: DoctorFinding[];
  workspaceDir: string;
  currentFingerprint: string;
}

export interface WorkspacePaths {
  rootDir: string;
  rsiDir: string;
  configPath: string;
  bestConfigPath: string;
  bestRepairPath: string;
  defectsPath: string;
  ledgerPath: string;
  reviewsPath: string;
  nextGenPatchesPath: string;
  lessonsPath: string;
  rsiLogPath: string;
}

export interface WorkspaceStatus {
  initialized: boolean;
  workspaceDir: string;
  config: RsiConfig | null;
  bestConfig: BestConfigFile | null;
  bestRepair: BestRepairFile | null;
  iterations: number;
  currentFingerprint: string;
  defects: {
    total: number;
    byStage: Record<DefectStage, number>;
    bySeverity: Record<DefectSeverity, number>;
    unverifiedCritical: number;
  };
  reviews: {
    total: number;
    activePass: number;
    activeFail: number;
    superseded: number;
    stale: number;
  };
  outerLoopPatches: number;
  stagnationCount: number;
  lastExperiment: ExperimentEntry | null;
}
