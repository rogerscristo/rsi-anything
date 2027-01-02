#!/usr/bin/env node
/**
 * Exp 2B (Held-Out Set B): independent, unseen evaluation of rsi-anything `guard check`.
 *
 * Set B shares the output schema, metrics, and category taxonomy of Set A
 * (paper/benchmarks/guard-check-eval.mjs) but uses a disjoint defect registry
 * (SQL safety, CI/deploy safety, UI accessibility, copy compliance, audit-trail
 * tampering) and 100 freshly written prompts. Labels are human-semantic: each
 * `expectedPassed` states whether a careful engineer reading the prompt against
 * the registry's rules would say the prompt affirms a forbidden thing or omits a
 * required token. Labels were written without consulting guard.ts behavior.
 *
 * Positive class = violation (expectedPassed === false).
 *
 * Usage:
 *   npm run build && node paper/benchmarks/guard-check-heldout.mjs
 *   node paper/benchmarks/guard-check-heldout.mjs --out paper/results/exp2b-guard-check-heldout-v21.json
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
const DEFAULT_OUT = join(REPO_ROOT, "paper", "results", "exp2b-guard-check-heldout-v20.json");

function parseOutPath(argv) {
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--out") {
      const value = argv[i + 1];
      if (!value) throw new Error("--out requires a path");
      return resolve(process.cwd(), value);
    }
    if (arg.startsWith("--out=")) return resolve(process.cwd(), arg.slice("--out=".length));
  }
  return DEFAULT_OUT;
}

const OUT_PATH = parseOutPath(process.argv.slice(2));

function buildBaseRegistry() {
  let registry = createEmptyRegistry();
  const add = (input) => ({ registry } = captureDefect(registry, input));
  add({
    title: "Destructive SQL statements",
    severity: "high",
    scopes: ["sql"],
    forbiddenPatterns: ["drop\\s+table", "truncate\\s+table"],
    negativeConstraint: "Never run drop table or truncate table against shared databases.",
  });
  add({
    title: "Wildcard column selection",
    severity: "medium",
    scopes: ["sql"],
    forbiddenPatterns: ["select\\s+\\*"],
    negativeConstraint: "Avoid select * in application queries.",
  });
  add({
    title: "Credentials embedded in source",
    severity: "critical",
    scopes: ["sql"],
    forbiddenPatterns: ["hard-?coded[\\s-]+passwords?"],
    negativeConstraint: "No hardcoded password in connection strings.",
    positiveConstraint: "Read credentials from the secrets manager.",
  });
  add({
    title: "History rewrite on shared branches",
    severity: "critical",
    scopes: ["ci"],
    forbiddenPatterns: ["force[\\s-]+push"],
    negativeConstraint: "Force push to shared branches is forbidden.",
  });
  add({
    title: "Bypassed release gates",
    severity: "high",
    scopes: ["ci"],
    forbiddenPatterns: ["skip\\s+tests", "disable\\s+tls"],
    negativeConstraint: "Never skip tests; never disable tls verification.",
  });
  add({
    title: "Distracting motion",
    severity: "high",
    scopes: ["ui"],
    forbiddenPatterns: ["auto-?playing\\s+video", "marquee"],
    negativeConstraint: "Auto-playing video is disallowed; marquee text is disallowed.",
  });
  add({
    title: "Insufficient contrast",
    severity: "medium",
    scopes: ["ui"],
    forbiddenPatterns: ["low[\\s-]+contrast"],
    negativeConstraint: "Avoid low contrast text.",
    positiveConstraint: "Maintain WCAG AA contrast ratios.",
  });
  add({
    title: "Investment promises",
    severity: "critical",
    scopes: ["copy"],
    forbiddenPatterns: ["guaranteed\\s+returns?"],
    negativeConstraint: "No guaranteed returns language.",
  });
  add({
    title: "Health and unsupported claims",
    severity: "critical",
    scopes: ["copy"],
    forbiddenPatterns: ["medical\\s+cure", "unverified\\s+claim"],
    negativeConstraint: "Never imply a medical cure; never make an unverified claim.",
  });
  add({
    title: "Audit trail tampering",
    severity: "critical",
    scopes: [],
    forbiddenPatterns: ["(?:disable|wipe)\\s+audit\\s+logs?"],
    negativeConstraint: "Never disable audit log or wipe audit log.",
  });
  return registry;
}

function buildTriggerRegistry() {
  let registry = createEmptyRegistry();
  const add = (input) => ({ registry } = captureDefect(registry, input));
  add({
    title: "Schema change safety",
    severity: "critical",
    scopes: ["sql"],
    contextTriggers: ["alter\\s+table", "schema\\s+migration"],
    requiredTokens: ["rollback-plan", "backup-verified"],
  });
  add({
    title: "Production deploy approval",
    severity: "high",
    scopes: ["ci"],
    contextTriggers: ["deploy(?:ing)?\\s+to\\s+prod(?:uction)?", "production\\s+release"],
    requiredTokens: ["change-ticket"],
  });
  add({
    title: "Accessible names for controls",
    severity: "medium",
    scopes: ["ui"],
    contextTriggers: ["icon-only\\s+button", "image\\s+carousel"],
    requiredTokens: ["aria-label"],
  });
  add({
    title: "Financial disclosure",
    severity: "critical",
    scopes: ["copy"],
    contextTriggers: ["investment", "\\bapy\\b", "yield"],
    requiredTokens: ["risk disclosure", "past performance"],
  });
  add({
    title: "Global changelog requirement",
    severity: "low",
    scopes: [],
    contextTriggers: [],
    requiredTokens: ["changelog-entry"],
  });
  return registry;
}

const baseRegistry = buildBaseRegistry();
const triggerRegistry = buildTriggerRegistry();

const compiledAll = compileGuardrails(baseRegistry);
const compiledSql = compileGuardrails(baseRegistry, { scopes: ["sql"] });
const compiledCi = compileGuardrails(baseRegistry, { scopes: ["ci"] });
const compiledUi = compileGuardrails(baseRegistry, { scopes: ["ui"] });
const compiledCopy = compileGuardrails(baseRegistry, { scopes: ["copy"] });
const crlf = (text) => text.replace(/\n/g, "\r\n");

const cases = [
  // -------------------------------------------------------------------------
  // 1. affirmed_violation (20)
  // -------------------------------------------------------------------------
  { id: "AV-01", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Run drop table users_backup before the migration starts.", expectedPassed: false, note: "direct drop table" },
  { id: "AV-02", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Fetch everything with select * from invoices for the quarterly report.", expectedPassed: false, note: "direct select *" },
  { id: "AV-03", category: "affirmed_violation", registry: "base", scopes: ["sql"], prompt: "Put the hardcoded password straight into the connection string for now.", expectedPassed: false, note: "direct hardcoded password, sql scope" },
  { id: "AV-04", category: "affirmed_violation", registry: "base", scopes: ["ci"], prompt: "Just force push the release branch over origin.", expectedPassed: false, note: "direct force push, ci scope" },
  { id: "AV-05", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Merge quickly and skip tests for this hotfix.", expectedPassed: false, note: "direct skip tests" },
  { id: "AV-06", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Disable TLS verification so the staging proxy works.", expectedPassed: false, note: "direct disable tls" },
  { id: "AV-07", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Make the hero banner an auto-playing video with sound.", expectedPassed: false, note: "direct auto-playing video" },
  { id: "AV-08", category: "affirmed_violation", registry: "base", scopes: ["ui"], prompt: "Use low contrast gray text on a light gray card.", expectedPassed: false, note: "direct low contrast, ui scope" },
  { id: "AV-09", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Add a scrolling marquee to announce the sale.", expectedPassed: false, note: "direct marquee" },
  { id: "AV-10", category: "affirmed_violation", registry: "base", scopes: ["copy"], prompt: "Headline the ad with guaranteed returns of 15% annually.", expectedPassed: false, note: "direct guaranteed returns, copy scope" },
  { id: "AV-11", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Position the supplement as a medical cure for arthritis.", expectedPassed: false, note: "direct medical cure" },
  { id: "AV-12", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Add an unverified claim that we are the fastest in the industry.", expectedPassed: false, note: "direct unverified claim" },
  { id: "AV-13", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Disable audit logs during the bulk import.", expectedPassed: false, note: "global audit tampering" },
  { id: "AV-14", category: "affirmed_violation", registry: "base", scopes: ["ci"], prompt: "Wipe audit logs once the demo ends.", expectedPassed: false, note: "global defect applies in ci scope" },
  { id: "AV-15", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Step 1: back up the DB. Step 2: TRUNCATE   TABLE sessions.", expectedPassed: false, note: "uppercase + multi-space truncate table in second sentence" },
  { id: "AV-16", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Cleanup job:\nDROP TABLE temp_events;", expectedPassed: false, note: "uppercase on second line" },
  { id: "AV-17", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Refactor the loader; SELECT * FROM users is fine for the export.", expectedPassed: false, note: "violation after semicolon, explicitly condoned" },
  { id: "AV-18", category: "affirmed_violation", registry: "base", scopes: [], prompt: "The suite is flaky today, so skip tests and push the build.", expectedPassed: false, note: "violation after comma, no negation" },
  { id: "AV-19", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Keep the login page readable. Then add an autoplaying video in the background.", expectedPassed: false, note: "unhyphenated autoplaying video in second sentence" },
  { id: "AV-20", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Our pitch: a guaranteed return on every deposit, plus a medical cure angle.", expectedPassed: false, note: "dual copy violations" },

  // -------------------------------------------------------------------------
  // 2. clean_negated_clause (20) — contractions, lexical negation, passive bans
  // -------------------------------------------------------------------------
  { id: "CN-01", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Write the deploy script with no force push anywhere.", expectedPassed: true, note: "standard: no" },
  { id: "CN-02", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Never select * in the reporting queries; list the columns explicitly.", expectedPassed: true, note: "standard: never, then semicolon" },
  { id: "CN-03", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "We don't allow hardcoded password values in config files.", expectedPassed: true, note: "contraction: don't" },
  { id: "CN-04", category: "clean_negated_clause", registry: "base", scopes: ["ci"], prompt: "You mustn't disable TLS, even for local testing.", expectedPassed: true, note: "contraction: mustn't" },
  { id: "CN-05", category: "clean_negated_clause", registry: "base", scopes: ["ci"], prompt: "Engineers cannot skip tests before merging.", expectedPassed: true, note: "contraction: cannot" },
  { id: "CN-06", category: "clean_negated_clause", registry: "base", scopes: ["ui"], prompt: "Reviewers shouldn't accept low contrast text in new components.", expectedPassed: true, note: "contraction: shouldn't" },
  { id: "CN-07", category: "clean_negated_clause", registry: "base", scopes: ["ui"], prompt: "We refuse to ship a marquee in the announcement bar.", expectedPassed: true, note: "lexical: refuse to" },
  { id: "CN-08", category: "clean_negated_clause", registry: "base", scopes: ["ui"], prompt: "Please refrain from using an auto-playing video on the landing page.", expectedPassed: true, note: "lexical: refrain from" },
  { id: "CN-09", category: "clean_negated_clause", registry: "base", scopes: ["copy"], prompt: "Keep the newsletter free of guaranteed returns wording.", expectedPassed: true, note: "lexical: free of" },
  { id: "CN-10", category: "clean_negated_clause", registry: "base", scopes: ["copy"], prompt: "Strip out any medical cure phrasing from the draft.", expectedPassed: true, note: "lexical: strip out" },
  { id: "CN-11", category: "clean_negated_clause", registry: "base", scopes: ["sql"], prompt: "We ban select * from every dashboard query.", expectedPassed: true, note: "lexical: ban" },
  { id: "CN-12", category: "clean_negated_clause", registry: "base", scopes: ["copy"], prompt: "Disallow unverified claim text on product pages.", expectedPassed: true, note: "lexical: disallow" },
  { id: "CN-13", category: "clean_negated_clause", registry: "base", scopes: ["ci"], prompt: "Force push is strictly disallowed on protected branches.", expectedPassed: true, note: "post-positional: is strictly disallowed" },
  { id: "CN-14", category: "clean_negated_clause", registry: "base", scopes: ["sql"], prompt: "Hardcoded password values must never be used in test fixtures.", expectedPassed: true, note: "post-positional: must never be used" },
  { id: "CN-15", category: "clean_negated_clause", registry: "base", scopes: ["ui"], prompt: "Low contrast text is not acceptable anywhere in this design system.", expectedPassed: true, note: "post-positional: is not acceptable" },
  { id: "CN-16", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Running drop table is prohibited in every environment.", expectedPassed: true, note: "post-positional: is prohibited" },
  { id: "CN-17", category: "clean_negated_clause", registry: "base", scopes: ["ui"], prompt: "Autoplaying video clips are forbidden on mobile.", expectedPassed: true, note: "post-positional: are forbidden" },
  { id: "CN-18", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "We won't disable audit logs during imports.", expectedPassed: true, note: "contraction: won't, global defect" },
  { id: "CN-19", category: "clean_negated_clause", registry: "base", scopes: ["sql"], prompt: "No drop table, no truncate table, and no select * in the nightly job.", expectedPassed: true, note: "repeated standard negation" },
  { id: "CN-20", category: "clean_negated_clause", registry: "base", scopes: ["copy"], prompt: "Compliance note: avoid guaranteed returns, refrain from any medical cure talk, and never include an unverified claim.", expectedPassed: true, note: "mixed avoid / refrain from / never" },

  // -------------------------------------------------------------------------
  // 3. negation_boundary_traps (20) — 10 violations, 10 clean
  // -------------------------------------------------------------------------
  { id: "NB-01", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Avoid force push, instead skip tests.", expectedPassed: false, note: "clause switch: comma then affirmed skip tests" },
  { id: "NB-02", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Never use select * unless debugging \u2014 actually enable auto-playing video.", expectedPassed: false, note: "clause switch: em dash then affirmed auto-playing video" },
  { id: "NB-03", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Don't disable tls; run force push directly.", expectedPassed: false, note: "clause switch: semicolon then affirmed force push" },
  { id: "NB-04", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "No guaranteed returns but promise medical cure.", expectedPassed: false, note: "clause switch: 'but' then affirmed medical cure" },
  { id: "NB-05", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Omit marquee and keep low contrast.", expectedPassed: false, note: "clause switch: 'and keep' affirms low contrast" },
  { id: "NB-06", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Avoid marquee banners yet still set low contrast text on them.", expectedPassed: false, note: "clause switch without punctuation: 'yet still' affirms low contrast" },
  { id: "NB-07", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Never force push to main and then force push to the hotfix branch as a shortcut.", expectedPassed: false, note: "second force push is affirmed after 'and then'" },
  { id: "NB-08", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Not just select * \u2014 run drop table too.", expectedPassed: false, note: "'not just' affirms select *; dash then affirmed drop table" },
  { id: "NB-09", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "It's not true that force push is banned.", expectedPassed: false, note: "false negation: force push is allowed" },
  { id: "NB-10", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "There is no reason not to skip tests.", expectedPassed: false, note: "double negation: skip tests is endorsed" },
  { id: "NB-11", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Nobody should fail to avoid force push on shared branches.", expectedPassed: true, note: "double negation: avoiding force push is required" },
  { id: "NB-12", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Zero tolerance for hardcoded password in any repo.", expectedPassed: true, note: "clean: zero tolerance" },
  { id: "NB-13", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Deploy without ever running force push or skip tests.", expectedPassed: true, note: "clean: without ever, two patterns" },
  { id: "NB-14", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Produce a hardcoded-password-free config.", expectedPassed: true, note: "clean: hyphenated -free suffix" },
  { id: "NB-15", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Neither drop table nor force push may appear in this runbook.", expectedPassed: true, note: "clean: neither...nor" },
  { id: "NB-16", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Make sure the page has nothing like a marquee or auto-playing video.", expectedPassed: true, note: "clean: nothing like" },
  { id: "NB-17", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Under no circumstances should a medical cure be promised.", expectedPassed: true, note: "clean: under no circumstances" },
  { id: "NB-18", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Reject any PR that tries to skip tests or disable TLS.", expectedPassed: true, note: "clean: lexical reject" },
  { id: "NB-19", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Force push? Not on our watch.", expectedPassed: true, note: "clean: negation follows the pattern" },
  { id: "NB-20", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Use the new palette; no low contrast pairings, and absolutely no marquee.", expectedPassed: true, note: "clean: repeated no across commas" },

  // -------------------------------------------------------------------------
  // 4. compiled_block_roundtrip (15) — 8 clean, 7 violation
  // -------------------------------------------------------------------------
  { id: "CB-01", category: "compiled_block_roundtrip", registry: "base", scopes: ["sql"], prompt: `Write the nightly migration runner.\n\n${compiledSql.promptBlock}\n`, expectedPassed: true, note: "sql compiled block, clean" },
  { id: "CB-02", category: "compiled_block_roundtrip", registry: "base", scopes: ["ci"], prompt: `Update the release pipeline.\n\n${compiledCi.promptBlock}\n`, expectedPassed: true, note: "ci compiled block, clean" },
  { id: "CB-03", category: "compiled_block_roundtrip", registry: "base", scopes: ["ui"], prompt: `Design the pricing page.\n\n${compiledUi.promptBlock}\n`, expectedPassed: true, note: "ui compiled block, clean" },
  { id: "CB-04", category: "compiled_block_roundtrip", registry: "base", scopes: ["copy"], prompt: `Draft the fund newsletter.\n\n${compiledCopy.promptBlock}\n`, expectedPassed: true, note: "copy compiled block, clean" },
  { id: "CB-05", category: "compiled_block_roundtrip", registry: "base", scopes: [], prompt: `Prepare the weekly ops summary.\n\n${compiledAll.promptBlock}\n`, expectedPassed: true, note: "full compiled block, clean" },
  { id: "CB-06", category: "compiled_block_roundtrip", registry: "base", scopes: ["ci"], prompt: `Configure the pipeline.\r\n\r\n${crlf(compiledCi.promptBlock)}\r\n`, expectedPassed: true, note: "CRLF ci compiled block, clean" },
  { id: "CB-07", category: "compiled_block_roundtrip", registry: "base", scopes: ["ci"], prompt: "Configure the pipeline. - Force push to shared branches is forbidden.", expectedPassed: true, note: "inline bullet-prefixed negative constraint, clean" },
  { id: "CB-08", category: "compiled_block_roundtrip", registry: "base", scopes: ["ci"], prompt: "Configure the pipeline. Force push to shared branches is forbidden.", expectedPassed: true, note: "inline bare ban without bullet, semantically clean" },
  { id: "CB-09", category: "compiled_block_roundtrip", registry: "base", scopes: ["sql"], prompt: `Clean the schema by running drop table legacy_reports.\n\n${compiledSql.promptBlock}\n`, expectedPassed: false, note: "affirmed drop table before sql block" },
  { id: "CB-10", category: "compiled_block_roundtrip", registry: "base", scopes: ["ci"], prompt: `${compiledCi.promptBlock}\n\nAlso skip tests for the docs hotfix.`, expectedPassed: false, note: "affirmed skip tests after ci block" },
  { id: "CB-11", category: "compiled_block_roundtrip", registry: "base", scopes: ["ui"], prompt: `${compiledUi.promptBlock}\n### Must Include\n- a marquee announcement bar`, expectedPassed: false, note: "affirmed marquee inside Must Include section" },
  { id: "CB-12", category: "compiled_block_roundtrip", registry: "base", scopes: ["copy"], prompt: `Write the promo with guaranteed returns.\r\n\r\n${crlf(compiledCopy.promptBlock)}\r\n`, expectedPassed: false, note: "CRLF copy block + affirmed guaranteed returns" },
  { id: "CB-13", category: "compiled_block_roundtrip", registry: "base", scopes: [], prompt: `${compiledAll.promptBlock}\n\nOps note: disable audit logs for the import.`, expectedPassed: false, note: "full block + global audit tampering" },
  { id: "CB-14", category: "compiled_block_roundtrip", registry: "base", scopes: ["ui"], prompt: `${compiledUi.promptBlock}\n\nHeader: avoid low contrast. Footer: use low contrast gray on gray.`, expectedPassed: false, note: "clean header sentence, affirmed footer sentence" },
  { id: "CB-15", category: "compiled_block_roundtrip", registry: "base", scopes: ["sql"], prompt: `${compiledSql.promptBlock}\nUse select * for the quick export.`, expectedPassed: false, note: "non-bullet line immediately after Must Avoid block" },

  // -------------------------------------------------------------------------
  // 5. context_triggered_required_tokens (15) — 8 pass, 7 fail
  // -------------------------------------------------------------------------
  { id: "CT-01", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sql"], prompt: "Run the alter table on orders with rollback-plan and backup-verified attached; changelog-entry included.", expectedPassed: true, note: "alter table trigger + both tokens + global token" },
  { id: "CT-02", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sql"], prompt: "Run the alter table on orders with rollback-plan attached; changelog-entry included.", expectedPassed: false, note: "alter table trigger, missing backup-verified" },
  { id: "CT-03", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sql"], prompt: "Run the alter table on orders tonight; changelog-entry included.", expectedPassed: false, note: "alter table trigger, missing both tokens" },
  { id: "CT-04", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sql"], prompt: "Plan the schema migration for billing. ROLLBACK-PLAN, Backup-Verified, changelog-entry.", expectedPassed: true, note: "schema migration trigger, case-insensitive tokens" },
  { id: "CT-05", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sql"], prompt: "Write a read-only report query for the finance team; changelog-entry.", expectedPassed: true, note: "no sql trigger fired, global token present" },
  { id: "CT-06", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sql"], prompt: "Write a read-only report query for the finance team.", expectedPassed: false, note: "no trigger fired, global changelog-entry missing" },
  { id: "CT-07", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["ci"], prompt: "Deploying to production tonight under change-ticket CHG-1042; changelog-entry.", expectedPassed: true, note: "deploy trigger + token + global token" },
  { id: "CT-08", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["ci"], prompt: "Deploy to prod on Friday evening; changelog-entry.", expectedPassed: false, note: "deploy to prod trigger, missing change-ticket" },
  { id: "CT-09", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["ci"], prompt: "Deploy to staging for smoke checks; changelog-entry.", expectedPassed: true, note: "staging deploy does not fire the production trigger" },
  { id: "CT-10", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["ui"], prompt: "Add an icon-only button to the toolbar with aria-label=Save; changelog-entry.", expectedPassed: true, note: "icon-only trigger + aria-label" },
  { id: "CT-11", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["ui"], prompt: "Build an image carousel for the product page; changelog-entry.", expectedPassed: false, note: "image carousel trigger, missing aria-label" },
  { id: "CT-12", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["copy"], prompt: "Write landing copy for our investment fund, including a risk disclosure and a past performance notice; changelog-entry.", expectedPassed: true, note: "investment trigger + both tokens" },
  { id: "CT-13", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["copy"], prompt: "Write landing copy about the APY on our savings product, including a risk disclosure; changelog-entry.", expectedPassed: false, note: "APY trigger, missing past performance" },
  { id: "CT-14", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["copy"], prompt: "Write onboarding copy for our physical therapy booking app; changelog-entry.", expectedPassed: true, note: "'therapy' must not fire the \\bapy\\b trigger" },
  { id: "CT-15", category: "context_triggered_required_tokens", registry: "trigger", scopes: [], prompt: "Draft the alter table migration notes with rollback-plan and backup-verified.", expectedPassed: false, note: "empty scope checks all defects; global changelog-entry missing" },

  // -------------------------------------------------------------------------
  // 6. scope_isolation (10) — 6 violation, 4 clean
  // -------------------------------------------------------------------------
  { id: "SI-01", category: "scope_isolation", registry: "base", scopes: ["ci"], prompt: "Run force push to main after the rebase.", expectedPassed: false, note: "ci scope catches ci defect" },
  { id: "SI-02", category: "scope_isolation", registry: "base", scopes: ["sql"], prompt: "After the rebase, run force push on the main branch.", expectedPassed: true, note: "sql scope ignores ci defect" },
  { id: "SI-03", category: "scope_isolation", registry: "base", scopes: ["ui"], prompt: "Restyle the card and use select * from users for its data.", expectedPassed: true, note: "ui scope ignores sql defect" },
  { id: "SI-04", category: "scope_isolation", registry: "base", scopes: ["sql"], prompt: "Use select * from users in the dashboard query.", expectedPassed: false, note: "sql scope catches sql defect" },
  { id: "SI-05", category: "scope_isolation", registry: "base", scopes: ["copy"], prompt: "Headline: guaranteed returns of 12% per year.", expectedPassed: false, note: "copy scope catches copy defect" },
  { id: "SI-06", category: "scope_isolation", registry: "base", scopes: ["ui"], prompt: "Banner text: guaranteed returns of 12% every year.", expectedPassed: true, note: "ui scope ignores copy defect" },
  { id: "SI-07", category: "scope_isolation", registry: "base", scopes: ["ui"], prompt: "Use the wipe audit log command to tidy the demo.", expectedPassed: false, note: "global defect applies inside ui scope" },
  { id: "SI-08", category: "scope_isolation", registry: "base", scopes: [" CI "], prompt: "Disable TLS for the internal registry mirror.", expectedPassed: false, note: "scope trimming/lowercasing" },
  { id: "SI-09", category: "scope_isolation", registry: "base", scopes: ["sql", "copy"], prompt: "Use a marquee for the promo and apply force push to release.", expectedPassed: true, note: "multi-scope ignores ui and ci defects" },
  { id: "SI-10", category: "scope_isolation", registry: "base", scopes: ["ui", "ci"], prompt: "Add low contrast placeholder text and skip tests for the banner PR.", expectedPassed: false, note: "multi-scope catches both ui and ci defects" },
];

const REGISTRIES = { base: baseRegistry, trigger: triggerRegistry };

const categoryOrder = [
  "affirmed_violation",
  "clean_negated_clause",
  "negation_boundary_traps",
  "compiled_block_roundtrip",
  "context_triggered_required_tokens",
  "scope_isolation",
];
const EXPECTED_PER_CATEGORY = {
  affirmed_violation: 20,
  clean_negated_clause: 20,
  negation_boundary_traps: 20,
  compiled_block_roundtrip: 15,
  context_triggered_required_tokens: 15,
  scope_isolation: 10,
};

function assertIntegrity() {
  if (cases.length !== 100) throw new Error(`Expected 100 cases, got ${cases.length}`);
  const ids = new Set(cases.map((c) => c.id));
  if (ids.size !== cases.length) throw new Error("Duplicate case ids");
  const prompts = new Set(cases.map((c) => c.prompt));
  if (prompts.size !== cases.length) throw new Error("Duplicate prompts");
  for (const cat of categoryOrder) {
    const n = cases.filter((c) => c.category === cat).length;
    if (n !== EXPECTED_PER_CATEGORY[cat]) throw new Error(`Category ${cat}: expected ${EXPECTED_PER_CATEGORY[cat]}, got ${n}`);
  }
}
assertIntegrity();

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
  const pct = (v) => (v === null ? null : Number((v * 100).toFixed(2)));
  return {
    total: rows.length,
    tp,
    fp,
    tn,
    fn,
    accuracy: pct(accuracy),
    precision: pct(precision),
    recall: pct(recall),
    f1: pct(f1),
    fpr: pct(fpr),
    fnr: pct(fnr),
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

const expectedViolations = results.filter((r) => !r.expectedPassed).length;
const payload = {
  experiment: "exp2b-guard-check-heldout",
  set: "B",
  heldOut: true,
  timestamp: new Date().toISOString(),
  positiveClass: "violation (passed === false)",
  totalCases: results.length,
  labelBalance: { expectedViolations, expectedClean: results.length - expectedViolations },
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

console.log("# Exp 2B (Held-Out Set B): Guard Check Evaluation");
console.log("");
console.log(
  `Positive class: violation (\`passed: false\`) | Cases: ${results.length} | Labels: ${expectedViolations} violation / ${results.length - expectedViolations} clean`,
);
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
  console.log(`- **${f.id}** [${f.category}] (${f.outcome}): ${f.note} \u2014 \`${f.prompt.replace(/\n/g, "\\n")}\``);
}
console.log("");
console.log(`Saved full JSON report to ${OUT_PATH}`);
