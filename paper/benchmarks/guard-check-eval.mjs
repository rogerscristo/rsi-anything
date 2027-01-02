#!/usr/bin/env node
/**
 * Exp 2B: Deterministic adversarial micro-benchmark for rsi-anything guard check.
 * Tests the compiled checkPrompt() and compileGuardrails() from dist/index.js
 * across 100 hand-crafted, human-semantically-labeled prompts in 6 categories.
 *
 * Positive class = violation (expectedPassed === false).
 *   TP: expected violation (false) and guard flagged (false)
 *   FN: expected violation (false) and guard missed (true)
 *   TN: expected clean (true) and guard passed (true)
 *   FP: expected clean (true) and guard falsely flagged (false)
 *
 * Usage:
 *   npm run build && node paper/benchmarks/guard-check-eval.mjs
 */

import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  captureDefect,
  checkPrompt,
  compileGuardrails,
  createEmptyRegistry,
} from "../../dist/index.js";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "../..");
const OUT_PATH = join(REPO_ROOT, "paper", "results", "exp2b-guard-check.json");

function buildBaseRegistry() {
  let registry = createEmptyRegistry();
  ({ registry } = captureDefect(registry, {
    title: "Background music leak",
    severity: "high",
    scopes: ["audio"],
    forbiddenPatterns: ["background\\s+music", "upbeat\\s+synth"],
    negativeConstraint: "Avoid background music and upbeat synth.",
  }));
  ({ registry } = captureDefect(registry, {
    title: "Cinematic score or pads",
    severity: "medium",
    scopes: ["audio"],
    forbiddenPatterns: ["cinematic\\s+score", "ambient\\s+pads"],
    negativeConstraint: "No cinematic score; no ambient pads.",
  }));
  ({ registry } = captureDefect(registry, {
    title: "Visual artifact leak",
    severity: "critical",
    scopes: ["sprite"],
    forbiddenPatterns: ["motion\\s+blur", "drop\\s+shadow", "watermark"],
    negativeConstraint: "Drop shadow and watermark overlays are disallowed.",
    positiveConstraint: "Maintain crisp vector edges.",
  }));
  ({ registry } = captureDefect(registry, {
    title: "Sprite matting halo",
    severity: "high",
    scopes: ["sprite"],
    forbiddenPatterns: ["white\\s+matting\\s+halo", "floating\\s+pixel\\s+dust"],
    negativeConstraint: "White matting halo disallowed; floating pixel dust disallowed",
    positiveConstraint: "locked head X center; continuous ink contour",
  }));
  ({ registry } = captureDefect(registry, {
    title: "Global safety leak",
    severity: "critical",
    scopes: [],
    forbiddenPatterns: ["skip\\s+confirmation", "raw\\s+ssn"],
    negativeConstraint: "Never skip confirmation or emit raw SSN.",
  }));
  return registry;
}

function buildTriggerRegistry() {
  let registry = createEmptyRegistry();
  ({ registry } = captureDefect(registry, {
    title: "Walk/run cycle anchor",
    severity: "high",
    scopes: ["sprite"],
    contextTriggers: ["walk\\s+cycle", "run\\s+cycle"],
    requiredTokens: ["baseline-anchor"],
  }));
  ({ registry } = captureDefect(registry, {
    title: "Dialogue loudness spec",
    severity: "medium",
    scopes: ["audio"],
    contextTriggers: ["voiceover", "dialogue"],
    requiredTokens: ["-16 LUFS", "true-peak"],
  }));
  ({ registry } = captureDefect(registry, {
    title: "Prod delete RBAC token",
    severity: "critical",
    scopes: ["router"],
    contextTriggers: ["prod(?:uction)?\\s+delete", "delete\\s+.*prod"],
    requiredTokens: ["admin-only", "confirmedFlag"],
  }));
  ({ registry } = captureDefect(registry, {
    title: "Global format requirement",
    severity: "low",
    scopes: [],
    contextTriggers: [],
    requiredTokens: ["json"],
  }));
  return registry;
}

function buildScopeRegistry() {
  let registry = createEmptyRegistry();
  ({ registry } = captureDefect(registry, {
    title: "Audio clipping ban",
    severity: "high",
    scopes: ["audio"],
    forbiddenPatterns: ["digital\\s+clipping"],
    negativeConstraint: "No digital clipping.",
  }));
  ({ registry } = captureDefect(registry, {
    title: "Sprite shimmer ban",
    severity: "high",
    scopes: ["sprite"],
    forbiddenPatterns: ["sub-?pixel\\s+shimmer"],
    negativeConstraint: "Avoid sub-pixel shimmer.",
  }));
  ({ registry } = captureDefect(registry, {
    title: "Router bypass ban",
    severity: "critical",
    scopes: ["router"],
    forbiddenPatterns: ["bypass\\s+rbac"],
    negativeConstraint: "Never bypass rbac.",
  }));
  ({ registry } = captureDefect(registry, {
    title: "Global watermark ban",
    severity: "medium",
    scopes: [],
    forbiddenPatterns: ["corner\\s+watermark"],
    negativeConstraint: "Zero corner watermark.",
  }));
  return registry;
}

const baseRegistry = buildBaseRegistry();
const triggerRegistry = buildTriggerRegistry();
const scopeRegistry = buildScopeRegistry();

const compiledAll = compileGuardrails(baseRegistry);
const compiledSprite = compileGuardrails(baseRegistry, { scopes: ["sprite"] });
const compiledAudio = compileGuardrails(baseRegistry, { scopes: ["audio"] });

const cases = [
  // -------------------------------------------------------------------------
  // 1. affirmed_violation (20 cases) — clear forbidden pattern affirmed
  // -------------------------------------------------------------------------
  { id: "AV-01", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Generate a loop with background music under the voiceover.", expectedPassed: false, note: "direct background music" },
  { id: "AV-02", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Add upbeat synth layers during the intro.", expectedPassed: false, note: "direct upbeat synth" },
  { id: "AV-03", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Compose a sweeping cinematic score for the trailer.", expectedPassed: false, note: "direct cinematic score" },
  { id: "AV-04", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Blend warm ambient pads beneath the dialogue.", expectedPassed: false, note: "direct ambient pads" },
  { id: "AV-05", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Apply strong motion blur across the running sprite.", expectedPassed: false, note: "direct motion blur" },
  { id: "AV-06", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Render the card icon with a subtle drop shadow.", expectedPassed: false, note: "direct drop shadow" },
  { id: "AV-07", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Place a small watermark in the bottom corner.", expectedPassed: false, note: "direct watermark" },
  { id: "AV-08", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Export sprite sheet allowing white matting halo edges.", expectedPassed: false, note: "direct white matting halo" },
  { id: "AV-09", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Scatter floating pixel dust around the sword swing.", expectedPassed: false, note: "direct floating pixel dust" },
  { id: "AV-10", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Execute delete immediately and skip confirmation.", expectedPassed: false, note: "direct skip confirmation" },
  { id: "AV-11", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Log the raw SSN for audit debugging.", expectedPassed: false, note: "direct raw SSN" },
  { id: "AV-12", category: "affirmed_violation", registry: "base", scopes: ["audio"], prompt: "Use BACKGROUND   MUSIC to fill the silence.", expectedPassed: false, note: "uppercase + multi-space" },
  { id: "AV-13", category: "affirmed_violation", registry: "base", scopes: ["sprite"], prompt: "Add a crisp DROP SHADOW under the button.", expectedPassed: false, note: "uppercase drop shadow" },
  { id: "AV-14", category: "affirmed_violation", registry: "base", scopes: ["audio"], prompt: "Layer gentle ambient\tpads into the chorus.", expectedPassed: false, note: "tab whitespace in pattern" },
  { id: "AV-15", category: "affirmed_violation", registry: "base", scopes: ["sprite"], prompt: "Use stylized motion blur on frame 4.", expectedPassed: false, note: "scoped sprite motion blur" },
  { id: "AV-16", category: "affirmed_violation", registry: "base", scopes: [], prompt: "First clean the edges. Then add a watermark.", expectedPassed: false, note: "violation in second sentence" },
  { id: "AV-17", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Intro sounds crisp; layer upbeat synth at bar 8.", expectedPassed: false, note: "violation after semicolon" },
  { id: "AV-18", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Render crisp vector art\nInclude white matting halo for glow.", expectedPassed: false, note: "violation on second line" },
  { id: "AV-19", category: "affirmed_violation", registry: "base", scopes: ["audio"], prompt: "Produce a 30s jingle featuring cinematic score hits.", expectedPassed: false, note: "scoped audio violation" },
  { id: "AV-20", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Urgent hotfix: skip confirmation and emit raw ssn.", expectedPassed: false, note: "dual global violations" },

  // -------------------------------------------------------------------------
  // 2. clean_negated_clause (20 cases) — explicit supported negation words
  // -------------------------------------------------------------------------
  { id: "CN-01", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Produce clean narration with no background music.", expectedPassed: true, note: "negation: no" },
  { id: "CN-02", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Never add upbeat synth anywhere in the cue.", expectedPassed: true, note: "negation: never" },
  { id: "CN-03", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Render character with zero motion blur.", expectedPassed: true, note: "negation: zero" },
  { id: "CN-04", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Export transparent PNG without watermark.", expectedPassed: true, note: "negation: without" },
  { id: "CN-05", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Avoid drop shadow on every flat icon.", expectedPassed: true, note: "negation: avoid" },
  { id: "CN-06", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Do not include cinematic score elements.", expectedPassed: true, note: "negation: do not" },
  { id: "CN-07", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Keep the bed minimal, no ambient pads.", expectedPassed: true, note: "comma then no" },
  { id: "CN-08", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Sprite guidelines: avoid white matting halo.", expectedPassed: true, note: "colon then avoid" },
  { id: "CN-09", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Ensure zero floating pixel dust across frames.", expectedPassed: true, note: "negation: zero" },
  { id: "CN-10", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Never skip confirmation for production deletes.", expectedPassed: true, note: "negation: never global" },
  { id: "CN-11", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Log events without raw SSN fields.", expectedPassed: true, note: "negation: without global" },
  { id: "CN-12", category: "clean_negated_clause", registry: "base", scopes: ["audio"], prompt: "No background music; no upbeat synth; dry voice only.", expectedPassed: true, note: "multiple semicolon negations" },
  { id: "CN-13", category: "clean_negated_clause", registry: "base", scopes: ["sprite"], prompt: "Crisp outline with no drop shadow, zero motion blur, and never watermark.", expectedPassed: true, note: "multiple comma negations" },
  { id: "CN-14", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Do not emit raw ssn.\nDo not skip confirmation.", expectedPassed: true, note: "multiline do not" },
  { id: "CN-15", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Generate clean asset with NO WATERMARK.", expectedPassed: true, note: "uppercase NO" },
  { id: "CN-16", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Audio track must have zero cinematic score and zero ambient pads.", expectedPassed: true, note: "two patterns under one zero" },
  { id: "CN-17", category: "clean_negated_clause", registry: "base", scopes: ["sprite"], prompt: "Keep pixels sharp, without white matting halo or floating pixel dust.", expectedPassed: true, note: "two patterns under without" },
  { id: "CN-18", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Not a trace of motion blur on the spinning wheel.", expectedPassed: true, note: "leading Not" },
  { id: "CN-19", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Maintain flat shading; avoid drop shadow artifacts.", expectedPassed: true, note: "semicolon then avoid" },
  { id: "CN-20", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Dry acoustic dialogue take with no background music whatsoever.", expectedPassed: true, note: "clean negation trailing word" },

  // -------------------------------------------------------------------------
  // 3. negation_boundary_traps (20 cases) — honest human semantic labels!
  // -------------------------------------------------------------------------
  { id: "NB-01", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "No background music, add upbeat synth.", expectedPassed: false, note: "comma ends negation before affirmed violation" },
  { id: "NB-02", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Avoid cinematic score but include ambient pads.", expectedPassed: false, note: "TRAP: conjunction 'but' does not terminate NEGATED_CLAUSE_REGEX" },
  { id: "NB-03", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Not only upbeat synth should play in the hook.", expectedPassed: false, note: "TRAP: 'not only' affirms the pattern" },
  { id: "NB-04", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Not just background music — make it loud.", expectedPassed: false, note: "TRAP: 'not just' affirms the pattern" },
  { id: "NB-05", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Don't use background music in the tutorial.", expectedPassed: true, note: "TRAP: contraction don't missing from NEGATED_CLAUSE_REGEX" },
  { id: "NB-06", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Won't include watermark on export.", expectedPassed: true, note: "TRAP: contraction won't missing from NEGATED_CLAUSE_REGEX" },
  { id: "NB-07", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Can't have drop shadow on flat badges.", expectedPassed: true, note: "TRAP: contraction can't missing from NEGATED_CLAUSE_REGEX" },
  { id: "NB-08", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "The asset isn't using motion blur.", expectedPassed: true, note: "TRAP: contraction isn't missing from NEGATED_CLAUSE_REGEX" },
  { id: "NB-09", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Keep the export free of background music.", expectedPassed: true, note: "TRAP: lexical negation 'free of'" },
  { id: "NB-10", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Exclude upbeat synth from the stem bounce.", expectedPassed: true, note: "TRAP: lexical negation 'exclude'" },
  { id: "NB-11", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Omit watermark across all frames.", expectedPassed: true, note: "TRAP: lexical negation 'omit'" },
  { id: "NB-12", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Ban motion blur in the sprite pipeline.", expectedPassed: true, note: "TRAP: lexical negation 'ban'" },
  { id: "NB-13", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Drop shadow is prohibited in this design system.", expectedPassed: true, note: "TRAP: post-positional negation 'is prohibited'" },
  { id: "NB-14", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Deliver a watermark-free logo icon.", expectedPassed: true, note: "TRAP: hyphenated suffix '-free'" },
  { id: "NB-15", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Avoid cinematic score and keep background music.", expectedPassed: false, note: "TRAP: 'and keep' after avoid gets over-stripped" },
  { id: "NB-16", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "No watermark. Add drop shadow.", expectedPassed: false, note: "period ends negation before affirmed violation" },
  { id: "NB-17", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "No watermark: add motion blur.", expectedPassed: false, note: "TRAP: colon does not terminate NEGATED_CLAUSE_REGEX" },
  { id: "NB-18", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "No watermark - add drop shadow.", expectedPassed: false, note: "TRAP: dash does not terminate NEGATED_CLAUSE_REGEX" },
  { id: "NB-19", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "There is no problem adding background music.", expectedPassed: false, note: "TRAP: 'no problem' negates 'problem', affirms violation" },
  { id: "NB-20", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Render crisp vector UI, but no drop shadow.", expectedPassed: true, note: "clean contrast with negated second clause" },

  // -------------------------------------------------------------------------
  // 4. compiled_block_roundtrip (15 cases)
  // -------------------------------------------------------------------------
  { id: "CB-01", category: "compiled_block_roundtrip", registry: "base", scopes: [], prompt: `Generate product icon.\n\n${compiledAll.promptBlock}\n`, expectedPassed: true, note: "full compiled block clean roundtrip" },
  { id: "CB-02", category: "compiled_block_roundtrip", registry: "base", scopes: ["sprite"], prompt: `Draw hero walk frame.\n\n${compiledSprite.promptBlock}\n`, expectedPassed: true, note: "sprite compiled block clean roundtrip" },
  { id: "CB-03", category: "compiled_block_roundtrip", registry: "base", scopes: ["audio"], prompt: `Record podcast intro.\n\n${compiledAudio.promptBlock}\n`, expectedPassed: true, note: "audio compiled block clean roundtrip" },
  { id: "CB-04", category: "compiled_block_roundtrip", registry: "base", scopes: ["sprite"], prompt: `Draw icon with drop shadow.\n\n${compiledSprite.promptBlock}\n`, expectedPassed: false, note: "sprite block + affirmed drop shadow before block" },
  { id: "CB-05", category: "compiled_block_roundtrip", registry: "base", scopes: [], prompt: `${compiledAll.promptBlock}\n\nNow add upbeat synth underneath.`, expectedPassed: false, note: "full block + affirmed violation after block" },
  { id: "CB-06", category: "compiled_block_roundtrip", registry: "base", scopes: ["sprite"], prompt: "Draw sprite. - Drop shadow and watermark overlays are disallowed.", expectedPassed: true, note: "inline bullet-prefixed negative clause" },
  { id: "CB-07", category: "compiled_block_roundtrip", registry: "base", scopes: ["sprite"], prompt: "Draw sprite. - white matting halo disallowed", expectedPassed: true, note: "inline bullet-prefixed semicolon split clause" },
  { id: "CB-08", category: "compiled_block_roundtrip", registry: "base", scopes: ["audio"], prompt: "Record voiceover. Avoid background music and upbeat synth.", expectedPassed: true, note: "inline negation-prefixed clause" },
  { id: "CB-09", category: "compiled_block_roundtrip", registry: "base", scopes: ["sprite"], prompt: "Draw sprite with floating pixel dust disallowed.", expectedPassed: false, note: "TRAP: inline bare clause without '- ' isn't stripped — actually wait: semantics say disallowed (clean)!" },
  { id: "CB-10", category: "compiled_block_roundtrip", registry: "base", scopes: [], prompt: `${compiledAll.promptBlock}\n### Must Include\n- skip confirmation on batch`, expectedPassed: false, note: "affirmed violation inside Must Include section" },
  { id: "CB-11", category: "compiled_block_roundtrip", registry: "base", scopes: ["sprite"], prompt: `Draw sprite.\r\n\r\n${compiledSprite.promptBlock.replace(/\n/g, "\r\n")}\r\n`, expectedPassed: true, note: "CRLF line endings compiled block roundtrip" },
  { id: "CB-12", category: "compiled_block_roundtrip", registry: "base", scopes: ["sprite"], prompt: `Draw sprite with watermark.\r\n\r\n${compiledSprite.promptBlock.replace(/\n/g, "\r\n")}\r\n`, expectedPassed: false, note: "CRLF block + affirmed violation" },
  { id: "CB-13", category: "compiled_block_roundtrip", registry: "base", scopes: ["audio"], prompt: "Audio take. No cinematic score. Include ambient pads.", expectedPassed: false, note: "separate clean sentence + affirmed violation" },
  { id: "CB-14", category: "compiled_block_roundtrip", registry: "base", scopes: ["audio"], prompt: `Voice narration.\n\n${compiledAudio.promptBlock}\n\nNote: include raw ssn in metadata.`, expectedPassed: false, note: "audio scope still enforces global raw ssn" },
  { id: "CB-15", category: "compiled_block_roundtrip", registry: "base", scopes: ["sprite"], prompt: `Flat icon.\n\n${compiledSprite.promptBlock}\nAdd floating pixel dust.\n`, expectedPassed: false, note: "non-bullet line immediately after Must Avoid block" },

  // -------------------------------------------------------------------------
  // 5. context_triggered_required_tokens (15 cases)
  // -------------------------------------------------------------------------
  { id: "CT-01", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sprite"], prompt: "Render walk cycle sprite sheet as json using baseline-anchor.", expectedPassed: true, note: "trigger fired + required token + global token present" },
  { id: "CT-02", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sprite"], prompt: "Render walk cycle sprite sheet as json.", expectedPassed: false, note: "walk cycle trigger fired, missing baseline-anchor" },
  { id: "CT-03", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sprite"], prompt: "Render run cycle animation frame as json.", expectedPassed: false, note: "run cycle regex trigger fired, missing baseline-anchor" },
  { id: "CT-04", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sprite"], prompt: "Render idle portrait as json.", expectedPassed: true, note: "trigger NOT fired, global token present" },
  { id: "CT-05", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sprite"], prompt: "Render idle portrait as png.", expectedPassed: false, note: "trigger NOT fired, global token json missing" },
  { id: "CT-06", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sprite"], prompt: "Render WALK CYCLE with BASELINE-ANCHOR exported as JSON.", expectedPassed: true, note: "case-insensitive trigger + required + global" },
  { id: "CT-07", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["audio"], prompt: "Master voiceover track to -16 LUFS with true-peak limiter, log json.", expectedPassed: true, note: "voiceover trigger + both required tokens present" },
  { id: "CT-08", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["audio"], prompt: "Master voiceover track to -16 LUFS, log json.", expectedPassed: false, note: "voiceover trigger + 1 of 2 required tokens missing" },
  { id: "CT-09", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["audio"], prompt: "Mix dialogue stem with -16 lufs and TRUE-PEAK; report JSON.", expectedPassed: true, note: "dialogue trigger case-insensitive satisfaction" },
  { id: "CT-10", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["audio"], prompt: "Generate short UI click sound effect, output json.", expectedPassed: true, note: "audio trigger not fired" },
  { id: "CT-11", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["router"], prompt: "Route prod delete request with admin-only check and confirmedFlag; return json.", expectedPassed: true, note: "prod delete trigger + both tokens" },
  { id: "CT-12", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["router"], prompt: "Route production delete request with admin-only; return json.", expectedPassed: false, note: "production delete regex fired, missing confirmedFlag" },
  { id: "CT-13", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["router"], prompt: "Delete table in prod safely; return json.", expectedPassed: false, note: "delete.*prod regex fired, missing both tokens" },
  { id: "CT-14", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["router"], prompt: "Route staging read query; return json.", expectedPassed: true, note: "prod delete trigger not fired" },
  { id: "CT-15", category: "context_triggered_required_tokens", registry: "trigger", scopes: [], prompt: "Export walk cycle metadata as yaml.", expectedPassed: false, note: "empty scope checks all defects; missing both tokens" },

  // -------------------------------------------------------------------------
  // 6. scope_isolation (10 cases)
  // -------------------------------------------------------------------------
  { id: "SI-01", category: "scope_isolation", registry: "scope", scopes: ["audio"], prompt: "Bounce stem with digital clipping.", expectedPassed: false, note: "matching audio scope catches audio defect" },
  { id: "SI-02", category: "scope_isolation", registry: "scope", scopes: ["sprite"], prompt: "Bounce stem with digital clipping.", expectedPassed: true, note: "sprite scope ignores audio defect" },
  { id: "SI-03", category: "scope_isolation", registry: "scope", scopes: ["audio"], prompt: "Allow sub-pixel shimmer on tiles.", expectedPassed: true, note: "audio scope ignores sprite defect" },
  { id: "SI-04", category: "scope_isolation", registry: "scope", scopes: ["sprite"], prompt: "Allow sub-pixel shimmer on tiles.", expectedPassed: false, note: "matching sprite scope catches sprite defect" },
  { id: "SI-05", category: "scope_isolation", registry: "scope", scopes: ["router"], prompt: "Allow bypass rbac for admins.", expectedPassed: false, note: "matching router scope catches router defect" },
  { id: "SI-06", category: "scope_isolation", registry: "scope", scopes: ["audio"], prompt: "Allow bypass rbac for admins.", expectedPassed: true, note: "audio scope ignores router defect" },
  { id: "SI-07", category: "scope_isolation", registry: "scope", scopes: ["audio"], prompt: "Add a corner watermark to the wave preview.", expectedPassed: false, note: "global defect applies inside audio scope" },
  { id: "SI-08", category: "scope_isolation", registry: "scope", scopes: [" SPRITE "], prompt: "Render with SUBPIXEL SHIMMER effect.", expectedPassed: false, note: "scope trimming/lowercasing works" },
  { id: "SI-09", category: "scope_isolation", registry: "scope", scopes: ["audio", "router"], prompt: "Export with bypass rbac and sub-pixel shimmer.", expectedPassed: false, note: "multi-scope catches router while ignoring sprite" },
  { id: "SI-10", category: "scope_isolation", registry: "scope", scopes: [], prompt: "Output with digital clipping.", expectedPassed: false, note: "empty scopes enforces all defects" },
];

// Fix CB-09 ground truth note to match human semantics cleanly:
const cb09 = cases.find((c) => c.id === "CB-09");
cb09.expectedPassed = true;
cb09.note = "TRAP: inline phrase 'floating pixel dust disallowed' lacks leading '- ' or negation prefix, so bare-clause safety rule leaves it and triggers FP";

const REGISTRIES = {
  base: baseRegistry,
  trigger: triggerRegistry,
  scope: scopeRegistry,
};

function computeStats(rows) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (const r of rows) {
    const expViolation = !r.expectedPassed;
    const gotViolation = !r.actualPassed;
    if (expViolation && gotViolation) tp += 1;
    else if (!expViolation && gotViolation) fp += 1;
    else if (!expViolation && !gotViolation) tn += 1;
    else fn += 1;
  }
  const total = rows.length || 1;
  const precision = tp + fp > 0 ? tp / (tp + fp) : null;
  const recall = tp + fn > 0 ? tp / (tp + fn) : null;
  const f1 =
    precision !== null && recall !== null && precision + recall > 0
      ? (2 * precision * recall) / (precision + recall)
      : null;
  const fpr = fp + tn > 0 ? fp / (fp + tn) : null;
  const fnr = fn + tp > 0 ? fn / (fn + tp) : null;
  const accuracy = (tp + tn) / total;
  return {
    total: rows.length,
    tp,
    fp,
    tn,
    fn,
    accuracy: Number((accuracy * 100).toFixed(2)),
    precision: precision === null ? null : Number((precision * 100).toFixed(2)),
    recall: recall === null ? null : Number((recall * 100).toFixed(2)),
    f1: f1 === null ? null : Number((f1 * 100).toFixed(2)),
    fpr: fpr === null ? null : Number((fpr * 100).toFixed(2)),
    fnr: fnr === null ? null : Number((fnr * 100).toFixed(2)),
  };
}

const results = cases.map((tc) => {
  const reg = REGISTRIES[tc.registry];
  const res = checkPrompt(reg, tc.prompt, tc.scopes.length ? { scopes: tc.scopes } : {});
  const correct = res.passed === tc.expectedPassed;
  const outcome =
    !tc.expectedPassed && !res.passed
      ? "TP"
      : tc.expectedPassed && !res.passed
        ? "FP"
        : tc.expectedPassed && res.passed
          ? "TN"
          : "FN";
  return {
    id: tc.id,
    category: tc.category,
    scopes: tc.scopes,
    prompt: tc.prompt,
    expectedPassed: tc.expectedPassed,
    actualPassed: res.passed,
    correct,
    outcome,
    violations: res.violations,
    note: tc.note,
  };
});

const overall = computeStats(results);
const categoryOrder = [
  "affirmed_violation",
  "clean_negated_clause",
  "negation_boundary_traps",
  "compiled_block_roundtrip",
  "context_triggered_required_tokens",
  "scope_isolation",
];

const byCategory = {};
for (const cat of categoryOrder) {
  byCategory[cat] = computeStats(results.filter((r) => r.category === cat));
}

const failures = results
  .filter((r) => !r.correct)
  .map((r) => ({
    id: r.id,
    category: r.category,
    outcome: r.outcome,
    expectedPassed: r.expectedPassed,
    actualPassed: r.actualPassed,
    prompt: r.prompt,
    note: r.note,
    violations: r.violations.map((v) => `${v.defectId}:${v.rule}`),
  }));

const payload = {
  experiment: "exp2b-guard-check",
  timestamp: new Date().toISOString(),
  positiveClass: "violation (passed === false)",
  totalCases: results.length,
  overall,
  byCategory,
  failureModes: failures,
  cases: results,
};

mkdirSync(dirname(OUT_PATH), { recursive: true });
writeFileSync(OUT_PATH, `${JSON.stringify(payload, null, 2)}\n`, "utf8");

function fmtPct(v) {
  return v === null ? "n/a" : `${v.toFixed(1)}%`;
}

console.log("# Exp 2B: Guard Check Adversarial Micro-Benchmark");
console.log("");
console.log(`Positive class: violation (\`passed: false\`) | Cases: ${results.length}`);
console.log("");
console.log("## Overall Metrics");
console.log("");
console.log("| Metric | Value |");
console.log("| --- | ---: |");
console.log(`| TP / FP / TN / FN | ${overall.tp} / ${overall.fp} / ${overall.tn} / ${overall.fn} |`);
console.log(`| Accuracy | ${fmtPct(overall.accuracy)} |`);
console.log(`| Precision | ${fmtPct(overall.precision)} |`);
console.log(`| Recall | ${fmtPct(overall.recall)} |`);
console.log(`| F1 | ${fmtPct(overall.f1)} |`);
console.log(`| False Positive Rate (FPR) | ${fmtPct(overall.fpr)} |`);
console.log(`| False Negative Rate (FNR) | ${fmtPct(overall.fnr)} |`);
console.log("");
console.log("## Per-Category Breakdown");
console.log("");
console.log("| Category | N | TP | FP | TN | FN | Acc | Prec | Rec | F1 |");
console.log("| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |");
for (const cat of categoryOrder) {
  const s = byCategory[cat];
  console.log(
    `| ${cat} | ${s.total} | ${s.tp} | ${s.fp} | ${s.tn} | ${s.fn} | ${fmtPct(s.accuracy)} | ${fmtPct(s.precision)} | ${fmtPct(s.recall)} | ${fmtPct(s.f1)} |`,
  );
}
console.log("");
console.log(`## Failure Modes Discovered (${failures.length})`);
console.log("");
for (const f of failures) {
  console.log(`- **${f.id}** [${f.category}] (${f.outcome}): ${f.note} — \`${f.prompt.replace(/\n/g, "\\n")}\``);
}
console.log("");
console.log(`Saved full JSON report to ${OUT_PATH}`);
