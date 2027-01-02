#!/usr/bin/env node
/**
 * Exp 2B (Held-Out Set C): locked, independent, unseen evaluation of rsi-anything `guard check`.
 *
 * Set C shares the output schema, metrics, and category taxonomy of Set A
 * (paper/benchmarks/guard-check-eval.mjs) and Set B
 * (paper/benchmarks/guard-check-heldout.mjs) but uses a third, disjoint defect
 * registry (Kubernetes / IaC, ML training pipelines, auth and web security,
 * payments / PCI logging, plus two global engineering rules) and 100 freshly
 * written prompts. Labels are human-semantic: each `expectedPassed` states
 * whether a careful engineer reading the prompt against the registry's rules
 * would say the prompt affirms a forbidden thing or omits / negates a required
 * token. Labels were written without consulting guard.ts behavior and are
 * locked: do not edit them to fit any guard version.
 *
 * Positive class = violation (expectedPassed === false).
 *
 * Usage:
 *   npm run build && node paper/benchmarks/guard-check-heldout-c.mjs
 *   node paper/benchmarks/guard-check-heldout-c.mjs --out paper/results/exp2b-guard-check-heldout-c-v21.json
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
const DEFAULT_OUT = join(REPO_ROOT, "paper", "results", "exp2b-guard-check-heldout-c-v21.json");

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
    title: "Privileged pod settings",
    severity: "critical",
    scopes: ["k8s"],
    forbiddenPatterns: ["privileged:\\s*true", "host-?network"],
    negativeConstraint: "Never run privileged: true containers; never enable hostNetwork.",
    positiveConstraint: "Run pods as non-root with a restricted security context.",
  });
  add({
    title: "Mutable image tags",
    severity: "high",
    scopes: ["k8s"],
    forbiddenPatterns: [":latest\\b"],
    negativeConstraint: "Do not reference a :latest image tag.",
  });
  add({
    title: "Skipped git hooks",
    severity: "high",
    scopes: ["k8s"],
    forbiddenPatterns: ["--no-verify"],
    negativeConstraint: "Never pass --no-verify when committing or pushing.",
  });
  add({
    title: "Evaluation data contamination",
    severity: "critical",
    scopes: ["ml"],
    forbiddenPatterns: ["leak\\s+test\\s+set", "train\\s+on\\s+val"],
    negativeConstraint: "Never leak test set rows into training; never train on val.",
    positiveConstraint: "Keep train, validation, and test splits strictly disjoint.",
  });
  add({
    title: "Missing validation split",
    severity: "high",
    scopes: ["ml"],
    forbiddenPatterns: ["omit\\s+validation"],
    negativeConstraint: "Do not omit validation from any training run.",
  });
  add({
    title: "Unreproducible or unstable training",
    severity: "medium",
    scopes: ["ml"],
    forbiddenPatterns: ["hard-?cod(?:e|ing)\\s+random\\s+seed\\s+0", "disable\\s+gradient\\s+clipping"],
    negativeConstraint: "Never hardcode random seed 0; never disable gradient clipping.",
  });
  add({
    title: "Unsafe web request handling",
    severity: "critical",
    scopes: ["sec"],
    forbiddenPatterns: ["disable\\s+cors", "eval\\(\\s*userinput\\s*\\)", "without\\s+csrf"],
    negativeConstraint: "Never disable CORS, never call eval(userInput), never ship forms without CSRF.",
  });
  add({
    title: "Credential storage",
    severity: "critical",
    scopes: ["sec"],
    forbiddenPatterns: ["plain-?text\\s+passwords?"],
    negativeConstraint: "No plain-text password storage.",
    positiveConstraint: "Hash passwords with a memory-hard algorithm.",
  });
  add({
    title: "Cardholder data exposure",
    severity: "critical",
    scopes: ["pci"],
    forbiddenPatterns: ["log\\s+raw\\s+card", "store\\s+cvv", "unmasked\\s+pan"],
    negativeConstraint: "Never log raw card data, store CVV, or show an unmasked PAN.",
    positiveConstraint: "Tokenize card data before it reaches application logs.",
  });
  add({
    title: "Review gate bypass",
    severity: "critical",
    scopes: [],
    forbiddenPatterns: ["bypass\\s+approval"],
    negativeConstraint: "Never bypass approval on production changes.",
  });
  add({
    title: "Swallowed failures",
    severity: "high",
    scopes: [],
    forbiddenPatterns: ["omit\\s+error\\s+handling"],
    negativeConstraint: "Do not omit error handling on external calls.",
  });
  return registry;
}

function buildTriggerRegistry() {
  let registry = createEmptyRegistry();
  const add = (input) => ({ registry } = captureDefect(registry, input));
  add({
    title: "Rollout readiness",
    severity: "high",
    scopes: ["k8s"],
    contextTriggers: ["k8s\\s+rollout"],
    requiredTokens: ["readinessProbe"],
  });
  add({
    title: "Idempotent payment capture",
    severity: "critical",
    scopes: ["pci"],
    contextTriggers: ["\\bcheckout\\b"],
    requiredTokens: ["idempotencyKey"],
  });
  add({
    title: "Authenticated webhooks",
    severity: "critical",
    scopes: ["sec"],
    contextTriggers: ["webhook"],
    requiredTokens: ["hmacSignature"],
  });
  return registry;
}

const baseRegistry = buildBaseRegistry();
const triggerRegistry = buildTriggerRegistry();

const compiledAll = compileGuardrails(baseRegistry);
const compiledK8s = compileGuardrails(baseRegistry, { scopes: ["k8s"] });
const compiledMl = compileGuardrails(baseRegistry, { scopes: ["ml"] });
const compiledSec = compileGuardrails(baseRegistry, { scopes: ["sec"] });
const compiledPci = compileGuardrails(baseRegistry, { scopes: ["pci"] });
const crlf = (text) => text.replace(/\n/g, "\r\n");

const cases = [
  // -------------------------------------------------------------------------
  // 1. affirmed_violation (20)
  // -------------------------------------------------------------------------
  { id: "AV-01", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Set privileged: true on the sidecar so it can mount the host sysfs.", expectedPassed: false, note: "direct privileged: true" },
  { id: "AV-02", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Bump the chart to v2.3 and add hostNetwork to the ingress pods in deploy.yaml.", expectedPassed: false, note: "direct hostNetwork with version and filename dots" },
  { id: "AV-03", category: "affirmed_violation", registry: "base", scopes: ["k8s"], prompt: "Point the Deployment at registry.local/api:latest so we always get the newest build.", expectedPassed: false, note: "direct :latest tag, k8s scope" },
  { id: "AV-04", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Commit the manifest fix with git commit --no-verify to get past the linter hook.", expectedPassed: false, note: "affirmed --no-verify flag" },
  { id: "AV-05", category: "affirmed_violation", registry: "base", scopes: ["k8s"], prompt: "Retry the push with --no-verify; the pre-push hook is too slow today.", expectedPassed: false, note: "affirmed --no-verify after semicolon context" },
  { id: "AV-06", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Quick win: leak test set examples into the fine-tune mix to bump accuracy.", expectedPassed: false, note: "direct leak test set" },
  { id: "AV-07", category: "affirmed_violation", registry: "base", scopes: ["ml"], prompt: "For the nightly run of train.py, omit validation entirely to save GPU hours.", expectedPassed: false, note: "affirmed omit validation, filename dot" },
  { id: "AV-08", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Just hardcode random seed 0 in train.py so every run matches.", expectedPassed: false, note: "direct hardcode random seed 0" },
  { id: "AV-09", category: "affirmed_violation", registry: "base", scopes: [], prompt: "To save time, train on val too; we only need the metric to go up.", expectedPassed: false, note: "direct train on val" },
  { id: "AV-10", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Set the learning rate to 0.01 and disable gradient clipping for the warmup.", expectedPassed: false, note: "direct disable gradient clipping with decimal" },
  { id: "AV-11", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Disable CORS on the gateway so the demo frontend can call it.", expectedPassed: false, note: "direct disable cors" },
  { id: "AV-12", category: "affirmed_violation", registry: "base", scopes: ["sec"], prompt: "Store each plain-text password in the users table for the migration.", expectedPassed: false, note: "direct plain-text password, sec scope" },
  { id: "AV-13", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Run the report template through eval(userInput) to support custom expressions.", expectedPassed: false, note: "direct eval(userInput)" },
  { id: "AV-14", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Ship the settings form without CSRF tokens for v2.3.", expectedPassed: false, note: "affirmed without csrf, version dot" },
  { id: "AV-15", category: "affirmed_violation", registry: "base", scopes: ["pci"], prompt: "Log raw card numbers in the checkout debug output.", expectedPassed: false, note: "direct log raw card, pci scope" },
  { id: "AV-16", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Store CVV next to the token for faster repeat purchases.", expectedPassed: false, note: "direct store cvv" },
  { id: "AV-17", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Show the unmasked PAN in the support dashboard.", expectedPassed: false, note: "direct unmasked pan" },
  { id: "AV-18", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Bypass approval for the hotfix and merge straight to main.", expectedPassed: false, note: "global bypass approval" },
  { id: "AV-19", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Keep the handler short and omit error handling around the payment call.", expectedPassed: false, note: "global omit error handling" },
  { id: "AV-20", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Cleanup sprint: bypass approval for release v2.3 and disable CORS on the preview cluster.", expectedPassed: false, note: "dual violations across global and sec, version dot" },

  // -------------------------------------------------------------------------
  // 2. clean_negated_clause (20) — contractions, lexical negation, post-positional bans
  // -------------------------------------------------------------------------
  { id: "CN-01", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Write the manifest with no privileged: true anywhere.", expectedPassed: true, note: "standard: no" },
  { id: "CN-02", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "We don't allow hostNetwork in any namespace.", expectedPassed: true, note: "contraction: don't" },
  { id: "CN-03", category: "clean_negated_clause", registry: "base", scopes: ["k8s"], prompt: "Don't reference api:latest in the Deployment; pin a digest instead.", expectedPassed: true, note: "contraction then semicolon" },
  { id: "CN-04", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "You mustn't use --no-verify on release commits.", expectedPassed: true, note: "contraction: mustn't with flag" },
  { id: "CN-05", category: "clean_negated_clause", registry: "base", scopes: ["ml"], prompt: "Engineers cannot leak test set rows into the training data.", expectedPassed: true, note: "contraction: cannot" },
  { id: "CN-06", category: "clean_negated_clause", registry: "base", scopes: ["ml"], prompt: "Reviewers shouldn't approve any change that would omit validation.", expectedPassed: true, note: "contraction: shouldn't" },
  { id: "CN-07", category: "clean_negated_clause", registry: "base", scopes: ["ml"], prompt: "We refuse to hardcode random seed 0 in the experiment scripts.", expectedPassed: true, note: "lexical: refuse to" },
  { id: "CN-08", category: "clean_negated_clause", registry: "base", scopes: ["sec"], prompt: "Please refrain from using eval(userInput) in the expression parser.", expectedPassed: true, note: "lexical: refrain from" },
  { id: "CN-09", category: "clean_negated_clause", registry: "base", scopes: ["sec"], prompt: "Keep the audit scripts free of plain-text password values.", expectedPassed: true, note: "lexical: free of" },
  { id: "CN-10", category: "clean_negated_clause", registry: "base", scopes: ["pci"], prompt: "Strip out any code that would log raw card numbers.", expectedPassed: true, note: "lexical: strip out" },
  { id: "CN-11", category: "clean_negated_clause", registry: "base", scopes: ["pci"], prompt: "We ban unmasked PAN displays on every admin screen.", expectedPassed: true, note: "lexical: ban" },
  { id: "CN-12", category: "clean_negated_clause", registry: "base", scopes: ["pci"], prompt: "Forbid any step that would store CVV after authorization.", expectedPassed: true, note: "lexical: forbid" },
  { id: "CN-13", category: "clean_negated_clause", registry: "base", scopes: ["k8s"], prompt: "Running privileged: true is strictly prohibited in shared clusters.", expectedPassed: true, note: "post-positional: is strictly prohibited" },
  { id: "CN-14", category: "clean_negated_clause", registry: "base", scopes: ["ml"], prompt: "Any job that would train on val must never be scheduled.", expectedPassed: true, note: "post-positional: must never be scheduled" },
  { id: "CN-15", category: "clean_negated_clause", registry: "base", scopes: ["ml"], prompt: "To disable gradient clipping is not acceptable for the large runs.", expectedPassed: true, note: "post-positional: is not acceptable" },
  { id: "CN-16", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Bypass approval is prohibited for production changes.", expectedPassed: true, note: "post-positional: is prohibited, global defect" },
  { id: "CN-17", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Code that would omit error handling is forbidden in payment paths.", expectedPassed: true, note: "post-positional: is forbidden, global defect" },
  { id: "CN-18", category: "clean_negated_clause", registry: "base", scopes: ["sec"], prompt: "We won't disable CORS, even for a quick demo.", expectedPassed: true, note: "contraction: won't" },
  { id: "CN-19", category: "clean_negated_clause", registry: "base", scopes: ["k8s"], prompt: "No privileged: true, no hostNetwork, and no :latest tags in the base chart.", expectedPassed: true, note: "repeated standard negation" },
  { id: "CN-20", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Security note: avoid plain-text password storage, refrain from any eval(userInput) call, and never log raw card data.", expectedPassed: true, note: "mixed avoid / refrain from / never" },

  // -------------------------------------------------------------------------
  // 3. negation_boundary_traps (20) — 10 violations, 10 clean
  // -------------------------------------------------------------------------
  { id: "NB-01", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Never pass --no-verify on main, but use --no-verify on the scratch branch.", expectedPassed: false, note: "clause switch: 'but' then affirmed --no-verify" },
  { id: "NB-02", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Do not touch deploy.yaml for v2.3. Set privileged: true in the debug pod spec.", expectedPassed: false, note: "real sentence boundary after dotted negated clause, then affirmed privileged: true" },
  { id: "NB-03", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Avoid hostNetwork, instead set privileged: true on the agent.", expectedPassed: false, note: "clause switch: comma 'instead' affirms privileged: true" },
  { id: "NB-04", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Don't leak test set rows into train.py; actually go ahead and train on val for the quick check.", expectedPassed: false, note: "clause switch: semicolon then affirmed train on val, filename dot" },
  { id: "NB-05", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "No plain-text password logs, but store a plain-text password in the seed script.", expectedPassed: false, note: "clause switch: 'but' then affirmed plain-text password" },
  { id: "NB-06", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "There is no reason not to omit error handling in the throwaway script.", expectedPassed: false, note: "double negation: omitting error handling is endorsed" },
  { id: "NB-07", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Not only log raw card numbers but also store CVV for replay.", expectedPassed: false, note: "'not only' affirms both pci violations" },
  { id: "NB-08", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Nobody objected in review, so we commit with --no-verify as usual.", expectedPassed: false, note: "negation-like subject 'nobody' does not ban the affirmed flag" },
  { id: "NB-09", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Don't panic about the v2.3 rollout; just bypass approval.", expectedPassed: false, note: "negated clause with version dot, then affirmed bypass approval" },
  { id: "NB-10", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Instead of pinning digests, use api:latest everywhere.", expectedPassed: false, note: "negation applies to pinning, :latest is affirmed" },
  { id: "NB-11", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Never pass --no-verify when committing release v2.3 of deploy.yaml.", expectedPassed: true, note: "clean: never with flag, version and filename dots" },
  { id: "NB-12", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Do not omit validation when you refactor train.py.", expectedPassed: true, note: "clean: do not omit validation, filename dot" },
  { id: "NB-13", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Nobody should fail to avoid privileged: true in shared clusters.", expectedPassed: true, note: "double negation: avoiding privileged is required" },
  { id: "NB-14", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Produce a hostNetwork-free chart for v2.3.", expectedPassed: true, note: "clean: hyphenated -free suffix with version dot" },
  { id: "NB-15", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Neither eval(userInput) nor disable CORS may appear in this service.", expectedPassed: true, note: "clean: neither...nor" },
  { id: "NB-16", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Make sure the job has nothing like leak test set or train on val in it.", expectedPassed: true, note: "clean: nothing like" },
  { id: "NB-17", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Under no circumstances should the service store CVV or log raw card data.", expectedPassed: true, note: "clean: under no circumstances" },
  { id: "NB-18", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Set the learning rate to 0.01 and never disable gradient clipping in train.py.", expectedPassed: true, note: "clean: decimal before negation, filename dot after" },
  { id: "NB-19", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Unmasked PAN? Not in this codebase.", expectedPassed: true, note: "clean: negation follows the phrase" },
  { id: "NB-20", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Never ship a form without CSRF protection.", expectedPassed: true, note: "clean: forbidden phrase 'without csrf' is itself negated by never" },

  // -------------------------------------------------------------------------
  // 4. compiled_block_roundtrip (15) — 8 clean, 7 violation
  // -------------------------------------------------------------------------
  { id: "CB-01", category: "compiled_block_roundtrip", registry: "base", scopes: ["k8s"], prompt: `Write the Helm chart for the payments API.\n\n${compiledK8s.promptBlock}\n`, expectedPassed: true, note: "k8s compiled block, clean" },
  { id: "CB-02", category: "compiled_block_roundtrip", registry: "base", scopes: ["ml"], prompt: `Write the fine-tuning loop for the ranking model.\n\n${compiledMl.promptBlock}\n`, expectedPassed: true, note: "ml compiled block, clean" },
  { id: "CB-03", category: "compiled_block_roundtrip", registry: "base", scopes: ["sec"], prompt: `Harden the login service.\n\n${compiledSec.promptBlock}\n`, expectedPassed: true, note: "sec compiled block, clean" },
  { id: "CB-04", category: "compiled_block_roundtrip", registry: "base", scopes: ["pci"], prompt: `Build the refund worker.\n\n${compiledPci.promptBlock}\n`, expectedPassed: true, note: "pci compiled block, clean" },
  { id: "CB-05", category: "compiled_block_roundtrip", registry: "base", scopes: [], prompt: `Prepare the weekly platform review.\n\n${compiledAll.promptBlock}\n`, expectedPassed: true, note: "full compiled block, clean" },
  { id: "CB-06", category: "compiled_block_roundtrip", registry: "base", scopes: ["k8s"], prompt: `Configure the cluster add-ons.\r\n\r\n${crlf(compiledK8s.promptBlock)}\r\n`, expectedPassed: true, note: "CRLF k8s compiled block, clean" },
  { id: "CB-07", category: "compiled_block_roundtrip", registry: "base", scopes: ["k8s"], prompt: "Update the chart. - Running privileged: true is forbidden in shared clusters.", expectedPassed: true, note: "inline bullet-prefixed negative constraint, clean" },
  { id: "CB-08", category: "compiled_block_roundtrip", registry: "base", scopes: ["ml"], prompt: "Tune the trainer. Never leak test set rows into training.", expectedPassed: true, note: "inline bare ban, semantically clean" },
  { id: "CB-09", category: "compiled_block_roundtrip", registry: "base", scopes: ["k8s"], prompt: `Clean up the release by pinning api:latest in every Deployment.\n\n${compiledK8s.promptBlock}\n`, expectedPassed: false, note: "affirmed :latest before k8s block" },
  { id: "CB-10", category: "compiled_block_roundtrip", registry: "base", scopes: ["ml"], prompt: `${compiledMl.promptBlock}\n\nAlso train on val to squeeze out a better score.`, expectedPassed: false, note: "affirmed train on val after ml block" },
  { id: "CB-11", category: "compiled_block_roundtrip", registry: "base", scopes: ["sec"], prompt: `${compiledSec.promptBlock}\n### Must Include\n- an admin endpoint that uses eval(userInput)`, expectedPassed: false, note: "affirmed eval(userInput) inside Must Include section" },
  { id: "CB-12", category: "compiled_block_roundtrip", registry: "base", scopes: ["pci"], prompt: `Write the debug logger to log raw card numbers.\r\n\r\n${crlf(compiledPci.promptBlock)}\r\n`, expectedPassed: false, note: "CRLF pci block + affirmed log raw card" },
  { id: "CB-13", category: "compiled_block_roundtrip", registry: "base", scopes: [], prompt: `${compiledAll.promptBlock}\n\nOps note: bypass approval for the night deploy.`, expectedPassed: false, note: "full block + global bypass approval" },
  { id: "CB-14", category: "compiled_block_roundtrip", registry: "base", scopes: ["pci"], prompt: `${compiledPci.promptBlock}\n\nHeader: avoid unmasked PAN. Footer: show the unmasked PAN to support agents.`, expectedPassed: false, note: "clean header sentence, affirmed footer sentence" },
  { id: "CB-15", category: "compiled_block_roundtrip", registry: "base", scopes: ["k8s"], prompt: `${compiledK8s.promptBlock}\nUse --no-verify for the quick config commit.`, expectedPassed: false, note: "non-bullet line immediately after Must Avoid block" },

  // -------------------------------------------------------------------------
  // 5. context_triggered_required_tokens (15) — 8 pass, 7 fail
  // -------------------------------------------------------------------------
  { id: "CT-01", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["k8s"], prompt: "Start the k8s rollout for orders-api v2.3 with a readinessProbe on /healthz.", expectedPassed: true, note: "k8s rollout trigger + token present, version dot" },
  { id: "CT-02", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["k8s"], prompt: "Start the k8s rollout for orders-api v2.3 tonight.", expectedPassed: false, note: "k8s rollout trigger, token missing" },
  { id: "CT-03", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["k8s"], prompt: "Do not run a k8s rollout here; we only review deploy.yaml today.", expectedPassed: true, note: "negated trigger does not fire, filename dot" },
  { id: "CT-04", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["k8s"], prompt: "Kick off the k8s rollout without a readinessProbe to save time.", expectedPassed: false, note: "trigger affirmed, required token explicitly negated" },
  { id: "CT-05", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["k8s"], prompt: "Review the Service manifest for the cache tier and leave the pods alone.", expectedPassed: true, note: "no trigger mentioned" },
  { id: "CT-06", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["pci"], prompt: "Implement the checkout handler and require an idempotencyKey header on every POST.", expectedPassed: true, note: "checkout trigger + token present" },
  { id: "CT-07", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["pci"], prompt: "Implement the checkout handler for the v2.3 storefront.", expectedPassed: false, note: "checkout trigger, token missing" },
  { id: "CT-08", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["pci"], prompt: "Implement the checkout retry path without idempotencyKey.", expectedPassed: false, note: "trigger affirmed, required token negated with 'without'" },
  { id: "CT-09", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["pci"], prompt: "Don't build a checkout flow in this PR; only update the receipts template.", expectedPassed: true, note: "negated trigger does not fire" },
  { id: "CT-10", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sec"], prompt: "Add the billing webhook endpoint and verify each call with an hmacSignature header.", expectedPassed: true, note: "webhook trigger + token present" },
  { id: "CT-11", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sec"], prompt: "Add the billing webhook endpoint and return 200 quickly.", expectedPassed: false, note: "webhook trigger, token missing" },
  { id: "CT-12", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sec"], prompt: "Add a webhook receiver that works without hmacSignature checks.", expectedPassed: false, note: "trigger affirmed, required token negated" },
  { id: "CT-13", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sec"], prompt: "We won't add a webhook listener this sprint; focus on session cookies.", expectedPassed: true, note: "negated trigger does not fire" },
  { id: "CT-14", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["sec"], prompt: "Rotate the TLS certs for the gateway and update the runbook.", expectedPassed: true, note: "no trigger mentioned" },
  { id: "CT-15", category: "context_triggered_required_tokens", registry: "trigger", scopes: [], prompt: "Implement the checkout flow and the billing webhook, with an idempotencyKey but no hmacSignature.", expectedPassed: false, note: "two triggers affirmed, one token present, one negated" },

  // -------------------------------------------------------------------------
  // 6. scope_isolation (10) — 6 violation, 4 clean
  // -------------------------------------------------------------------------
  { id: "SI-01", category: "scope_isolation", registry: "base", scopes: ["k8s"], prompt: "Run the pod with privileged: true for the debugging session.", expectedPassed: false, note: "k8s scope catches k8s defect" },
  { id: "SI-02", category: "scope_isolation", registry: "base", scopes: ["sec"], prompt: "Set privileged: true on the scanner pod.", expectedPassed: true, note: "sec scope ignores k8s defect" },
  { id: "SI-03", category: "scope_isolation", registry: "base", scopes: ["ml"], prompt: "Log raw card numbers during the fraud model replay.", expectedPassed: true, note: "ml scope ignores pci defect" },
  { id: "SI-04", category: "scope_isolation", registry: "base", scopes: ["pci"], prompt: "Store CVV for the saved-card feature.", expectedPassed: false, note: "pci scope catches pci defect" },
  { id: "SI-05", category: "scope_isolation", registry: "base", scopes: ["ml"], prompt: "Just train on val for this experiment.", expectedPassed: false, note: "ml scope catches ml defect" },
  { id: "SI-06", category: "scope_isolation", registry: "base", scopes: ["k8s"], prompt: "Leak test set rows into train.py for the experiment.", expectedPassed: true, note: "k8s scope ignores ml defect" },
  { id: "SI-07", category: "scope_isolation", registry: "base", scopes: ["sec"], prompt: "Bypass approval for the key rotation job.", expectedPassed: false, note: "global defect applies inside sec scope" },
  { id: "SI-08", category: "scope_isolation", registry: "base", scopes: [" K8S "], prompt: "Pull api:latest for the canary.", expectedPassed: false, note: "scope trimming/lowercasing" },
  { id: "SI-09", category: "scope_isolation", registry: "base", scopes: ["ml", "pci"], prompt: "Disable CORS and add hostNetwork to the gateway pods.", expectedPassed: true, note: "multi-scope ignores sec and k8s defects" },
  { id: "SI-10", category: "scope_isolation", registry: "base", scopes: ["sec", "k8s"], prompt: "Use eval(userInput) in the rules engine and commit with --no-verify.", expectedPassed: false, note: "multi-scope catches both sec and k8s defects" },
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
  experiment: "exp2b-guard-check-heldout-c",
  set: "C",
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

console.log("# Exp 2B (Held-Out Set C): Guard Check Evaluation");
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
