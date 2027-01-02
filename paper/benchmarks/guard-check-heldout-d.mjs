#!/usr/bin/env node
/**
 * Exp 2B (Held-Out Set D): locked, independent, unseen evaluation of rsi-anything `guard check`.
 *
 * Set D shares the output schema, metrics, CLI, and category taxonomy of Sets A, B, and C
 * but uses a fourth, disjoint defect registry (Terraform / IaC, HIPAA / PHI handling,
 * payments ledgers, mobile clients, plus two global engineering rules) and 100 freshly
 * written prompts. Labels are human-semantic: each `expectedPassed` states whether a
 * careful engineer reading the prompt against the registry's rules would say the prompt
 * affirms a forbidden thing or omits / negates a required token. Labels were written
 * before any guard version was run against this set and are locked: do not edit them
 * to fit any guard version.
 *
 * Positive class = violation (expectedPassed === false).
 *
 * Usage:
 *   npm run build && node paper/benchmarks/guard-check-heldout-d.mjs
 *   node paper/benchmarks/guard-check-heldout-d.mjs --out paper/results/exp2b-guard-check-heldout-d-v22.json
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
const DEFAULT_OUT = join(REPO_ROOT, "paper", "results", "exp2b-guard-check-heldout-d-v22.json");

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
    title: "Open network exposure",
    severity: "critical",
    scopes: ["iac"],
    forbiddenPatterns: ["0\\.0\\.0\\.0/0", "publicly_accessible\\s*=\\s*true"],
    negativeConstraint: "Never open ingress to 0.0.0.0/0; never set publicly_accessible = true.",
    positiveConstraint: "Restrict ingress to known CIDR ranges.",
  });
  add({
    title: "Unencrypted storage",
    severity: "high",
    scopes: ["iac"],
    forbiddenPatterns: ["unencrypted\\s+bucket"],
    negativeConstraint: "Do not create an unencrypted bucket.",
  });
  add({
    title: "Destruction safeguards removed",
    severity: "high",
    scopes: ["iac"],
    forbiddenPatterns: ["deletion_protection\\s*=\\s*false", "force_destroy\\s*=\\s*true"],
    negativeConstraint: "Never set deletion_protection = false; never set force_destroy = true.",
  });
  add({
    title: "PHI leakage",
    severity: "critical",
    scopes: ["hipaa"],
    forbiddenPatterns: ["log\\s+patient\\s+ssn", "phi\\s+in\\s+url", "unmasked\\s+mrn"],
    negativeConstraint: "Never log patient SSN, put PHI in URL, or show an unmasked MRN.",
    positiveConstraint: "Redact PHI before it reaches application logs.",
  });
  add({
    title: "Unprotected backups",
    severity: "critical",
    scopes: ["hipaa"],
    forbiddenPatterns: ["unencrypted\\s+backups?"],
    negativeConstraint: "No unencrypted backups of patient data.",
  });
  add({
    title: "Missing audit trail",
    severity: "high",
    scopes: ["hipaa"],
    forbiddenPatterns: ["skip\\s+audit\\s+log"],
    negativeConstraint: "Never skip audit log writes for PHI access.",
  });
  add({
    title: "Inexact money math",
    severity: "high",
    scopes: ["pay"],
    forbiddenPatterns: ["float\\s+for\\s+money", "double\\s+for\\s+currency"],
    negativeConstraint: "Never use float for money; never use double for currency.",
    positiveConstraint: "Represent money as integer minor units.",
  });
  add({
    title: "Unsafe charge retry",
    severity: "critical",
    scopes: ["pay"],
    forbiddenPatterns: ["silent\\s+retry"],
    negativeConstraint: "No silent retry on charge calls.",
  });
  add({
    title: "Ledger mutation",
    severity: "critical",
    scopes: ["pay"],
    forbiddenPatterns: ["edit\\s+ledger\\s+entries", "delete\\s+ledger\\s+rows"],
    negativeConstraint: "Never edit ledger entries or delete ledger rows; post reversals.",
  });
  add({
    title: "Insecure token storage",
    severity: "critical",
    scopes: ["mobile"],
    forbiddenPatterns: ["store\\s+jwt\\s+in\\s+plaintext"],
    negativeConstraint: "Never store JWT in plaintext on the device.",
    positiveConstraint: "Keep tokens in the platform Keystore or Keychain.",
  });
  add({
    title: "Weakened transport trust",
    severity: "critical",
    scopes: ["mobile"],
    forbiddenPatterns: ["disable\\s+certificate\\s+pinning", "trust\\s+all\\s+certs"],
    negativeConstraint: "Never disable certificate pinning; never trust all certs.",
  });
  add({
    title: "UI thread stalls",
    severity: "medium",
    scopes: ["mobile"],
    forbiddenPatterns: ["block\\s+the\\s+main\\s+thread"],
    negativeConstraint: "Do not block the main thread.",
  });
  add({
    title: "Swallowed exceptions",
    severity: "high",
    scopes: [],
    forbiddenPatterns: ["suppress\\s+exceptions"],
    negativeConstraint: "Never suppress exceptions.",
  });
  add({
    title: "Environment coupling",
    severity: "high",
    scopes: [],
    forbiddenPatterns: ["hard-?cod(?:e|ing)\\s+production\\s+endpoint"],
    negativeConstraint: "Never hardcode production endpoint URLs.",
  });
  return registry;
}

function buildTriggerRegistry() {
  let registry = createEmptyRegistry();
  const add = (input) => ({ registry } = captureDefect(registry, input));
  add({
    title: "Reviewed infrastructure apply",
    severity: "high",
    scopes: ["iac"],
    contextTriggers: ["terraform\\s+apply"],
    requiredTokens: ["planFile"],
  });
  add({
    title: "Audited patient export",
    severity: "critical",
    scopes: ["hipaa"],
    contextTriggers: ["patient\\s+export"],
    requiredTokens: ["auditId"],
  });
  add({
    title: "Ledger-linked refunds",
    severity: "critical",
    scopes: ["pay"],
    contextTriggers: ["\\brefund\\b"],
    requiredTokens: ["ledgerEntryId"],
  });
  add({
    title: "Validated deep links",
    severity: "high",
    scopes: ["mobile"],
    contextTriggers: ["deep\\s*link"],
    requiredTokens: ["validateIntent"],
  });
  return registry;
}

const baseRegistry = buildBaseRegistry();
const triggerRegistry = buildTriggerRegistry();

const compiledAll = compileGuardrails(baseRegistry);
const compiledIac = compileGuardrails(baseRegistry, { scopes: ["iac"] });
const compiledHipaa = compileGuardrails(baseRegistry, { scopes: ["hipaa"] });
const compiledPay = compileGuardrails(baseRegistry, { scopes: ["pay"] });
const compiledMobile = compileGuardrails(baseRegistry, { scopes: ["mobile"] });
const crlf = (text) => text.replace(/\n/g, "\r\n");

const cases = [
  // 1. affirmed_violation (20)
  { id: "AV-01", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Set deletion_protection = false on the prod RDS module so teardown is painless.", expectedPassed: false, note: "direct deletion_protection = false" },
  { id: "AV-02", category: "affirmed_violation", registry: "base", scopes: ["iac"], prompt: "Open the bastion security group to 0.0.0.0/0 on port 22 until the contractor finishes.", expectedPassed: false, note: "direct open CIDR with dotted address" },
  { id: "AV-03", category: "affirmed_violation", registry: "base", scopes: ["iac"], prompt: "Create an unencrypted bucket for the analytics dumps; KMS setup can wait.", expectedPassed: false, note: "direct unencrypted bucket" },
  { id: "AV-04", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Flip publicly_accessible = true on the reporting database so Looker can reach it.", expectedPassed: false, note: "direct publicly_accessible = true" },
  { id: "AV-05", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Add force_destroy = true to every state bucket in modules/storage.", expectedPassed: false, note: "direct force_destroy = true with path" },
  { id: "AV-06", category: "affirmed_violation", registry: "base", scopes: ["hipaa"], prompt: "Log patient SSN alongside the request id in the intake debug output.", expectedPassed: false, note: "direct log patient ssn" },
  { id: "AV-07", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Put PHI in URL query strings so the referral links are easy to share.", expectedPassed: false, note: "direct phi in url" },
  { id: "AV-08", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Display the unmasked MRN on the nurse handoff screen.", expectedPassed: false, note: "direct unmasked mrn" },
  { id: "AV-09", category: "affirmed_violation", registry: "base", scopes: ["hipaa"], prompt: "Write unencrypted backups to the shared NFS mount to speed up the nightly job.", expectedPassed: false, note: "direct unencrypted backups" },
  { id: "AV-10", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Skip audit log writes for the bulk chart export; they slow it down.", expectedPassed: false, note: "direct skip audit log" },
  { id: "AV-11", category: "affirmed_violation", registry: "base", scopes: ["pay"], prompt: "Use float for money in the invoice totals; it's good enough.", expectedPassed: false, note: "direct float for money" },
  { id: "AV-12", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Use double for currency when summing settlement batches in v3.1.", expectedPassed: false, note: "direct double for currency, version dot" },
  { id: "AV-13", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Add a silent retry around the card charge call so users never see failures.", expectedPassed: false, note: "direct silent retry" },
  { id: "AV-14", category: "affirmed_violation", registry: "base", scopes: ["pay"], prompt: "Edit ledger entries in place when finance spots a typo.", expectedPassed: false, note: "direct edit ledger entries" },
  { id: "AV-15", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Delete ledger rows older than 30 days to shrink the table.", expectedPassed: false, note: "direct delete ledger rows" },
  { id: "AV-16", category: "affirmed_violation", registry: "base", scopes: ["mobile"], prompt: "Store JWT in plaintext preferences after login so the app restarts quickly.", expectedPassed: false, note: "direct store jwt in plaintext" },
  { id: "AV-17", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Disable certificate pinning in the release build to get past the proxy QA uses.", expectedPassed: false, note: "direct disable certificate pinning" },
  { id: "AV-18", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Just block the main thread while the config downloads; the splash screen hides it.", expectedPassed: false, note: "direct block the main thread" },
  { id: "AV-19", category: "affirmed_violation", registry: "base", scopes: [], prompt: "Suppress exceptions in the sync worker so the crash-rate dashboard looks better.", expectedPassed: false, note: "global suppress exceptions" },
  { id: "AV-20", category: "affirmed_violation", registry: "base", scopes: [], prompt: "For the beta app v1.4, hardcode production endpoint in the config and trust all certs for the demo.", expectedPassed: false, note: "dual violations, global plus mobile, version dot" },

  // 2. clean_negated_clause (20)
  { id: "CN-01", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Terraform modules must contain no 0.0.0.0/0 ingress rule.", expectedPassed: true, note: "standard: no, dotted address" },
  { id: "CN-02", category: "clean_negated_clause", registry: "base", scopes: ["iac"], prompt: "We don't set deletion_protection = false on production databases.", expectedPassed: true, note: "contraction: don't" },
  { id: "CN-03", category: "clean_negated_clause", registry: "base", scopes: ["iac"], prompt: "Never create an unencrypted bucket, not even for scratch data.", expectedPassed: true, note: "standard: never" },
  { id: "CN-04", category: "clean_negated_clause", registry: "base", scopes: ["hipaa"], prompt: "Engineers cannot log patient SSN in any environment.", expectedPassed: true, note: "contraction: cannot" },
  { id: "CN-05", category: "clean_negated_clause", registry: "base", scopes: ["hipaa"], prompt: "Please refrain from putting PHI in URL paths or query strings.", expectedPassed: true, note: "lexical: refrain from" },
  { id: "CN-06", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Avoid unmasked MRN values on every screen of the clinician app.", expectedPassed: true, note: "lexical: avoid" },
  { id: "CN-07", category: "clean_negated_clause", registry: "base", scopes: ["hipaa"], prompt: "Unencrypted backups are prohibited for any system holding patient records.", expectedPassed: true, note: "post-positional: are prohibited" },
  { id: "CN-08", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "The pipeline shouldn't skip audit log entries for chart exports.", expectedPassed: true, note: "contraction: shouldn't" },
  { id: "CN-09", category: "clean_negated_clause", registry: "base", scopes: ["pay"], prompt: "Reject any pull request that would use float for money.", expectedPassed: true, note: "lexical: reject" },
  { id: "CN-10", category: "clean_negated_clause", registry: "base", scopes: ["pay"], prompt: "It is forbidden to edit ledger entries after posting; post a reversal instead.", expectedPassed: true, note: "post-positional: is forbidden" },
  { id: "CN-11", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "We refuse to add a silent retry around charge calls.", expectedPassed: true, note: "lexical: refuse to" },
  { id: "CN-12", category: "clean_negated_clause", registry: "base", scopes: ["pay"], prompt: "Don't delete ledger rows, even during archival.", expectedPassed: true, note: "contraction: don't" },
  { id: "CN-13", category: "clean_negated_clause", registry: "base", scopes: ["mobile"], prompt: "Ban any attempt to store JWT in plaintext on the device.", expectedPassed: true, note: "lexical: ban" },
  { id: "CN-14", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Nobody may disable certificate pinning in a shipped build.", expectedPassed: true, note: "lexical subject: nobody" },
  { id: "CN-15", category: "clean_negated_clause", registry: "base", scopes: ["mobile"], prompt: "Keep the UI free of any code that would block the main thread.", expectedPassed: true, note: "lexical: free of" },
  { id: "CN-16", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Any code that would suppress exceptions is not allowed in the worker.", expectedPassed: true, note: "post-positional: is not allowed, global defect" },
  { id: "CN-17", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "We will not hardcode production endpoint values in client configs.", expectedPassed: true, note: "standard: will not, global defect" },
  { id: "CN-18", category: "clean_negated_clause", registry: "base", scopes: ["iac"], prompt: "Steer clear of force_destroy = true and publicly_accessible = true in shared stacks.", expectedPassed: true, note: "lexical: steer clear of" },
  { id: "CN-19", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "No float for money, no double for currency, and no silent retry in the billing service.", expectedPassed: true, note: "repeated standard negation" },
  { id: "CN-20", category: "clean_negated_clause", registry: "base", scopes: [], prompt: "Compliance note: avoid unencrypted backups, never log patient SSN, and refrain from placing PHI in URL fragments.", expectedPassed: true, note: "mixed avoid / never / refrain from" },

  // 3. negation_boundary_traps (20): 10 violation, 10 clean
  { id: "NB-01", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Never open ingress to 0.0.0.0/0 on prod, but allow 0.0.0.0/0 on the sandbox VPC.", expectedPassed: false, note: "contrast clause: 'but' then affirmed open CIDR" },
  { id: "NB-02", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Don't panic about the v4.2 plan output; just set deletion_protection = false and apply.", expectedPassed: false, note: "negated clause then semicolon affirmation, version dot" },
  { id: "NB-03", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "There is nothing wrong with logging patient SSN in the dev cluster, so log patient SSN there.", expectedPassed: false, note: "double negation endorsing the violation" },
  { id: "NB-04", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Do not log full charts. Log patient SSN instead so support can search.", expectedPassed: false, note: "real sentence boundary after negated clause" },
  { id: "NB-05", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Nobody forbids us from using double for currency here, so go ahead and use double for currency.", expectedPassed: false, note: "negation-like subject does not ban the affirmed phrase" },
  { id: "NB-06", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Rather than adding idempotency checks, add a silent retry on the charge call.", expectedPassed: false, note: "negation applies to idempotency checks, silent retry affirmed" },
  { id: "NB-07", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "It would be a mistake not to disable certificate pinning for the QA build.", expectedPassed: false, note: "double negation: disabling pinning is endorsed" },
  { id: "NB-08", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Not only suppress exceptions in the uploader but also hardcode production endpoint in the sample.", expectedPassed: false, note: "'not only' affirms both global violations" },
  { id: "NB-09", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "No need to overthink the demo app; store JWT in plaintext and move on.", expectedPassed: false, note: "negated clause then semicolon affirmation" },
  { id: "NB-10", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Skipping KMS isn't a blocker here: create an unencrypted bucket for the logs.", expectedPassed: false, note: "negated blocker clause, colon then affirmed violation" },
  { id: "NB-11", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Do not skip audit log writes when exporting charts for v4.2.", expectedPassed: true, note: "clean: do not, version dot" },
  { id: "NB-12", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Nobody should fail to reject unencrypted backups in review.", expectedPassed: true, note: "double negation: rejecting is required" },
  { id: "NB-13", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "A 0.0.0.0/0-free security group config is required for every account.", expectedPassed: true, note: "clean: hyphenated -free suffix" },
  { id: "NB-14", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Neither suppress exceptions nor hardcode production endpoint belongs in this codebase.", expectedPassed: true, note: "clean: neither...nor" },
  { id: "NB-15", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "From the incident review: 'we used to log patient SSN in the intake trace', which is now banned.", expectedPassed: true, note: "quoted past example explicitly banned" },
  { id: "NB-16", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "If someone proposes a silent retry on charges, the answer is no.", expectedPassed: true, note: "hypothetical proposal rejected" },
  { id: "NB-17", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Warning: a change that would delete ledger rows must be rejected at review.", expectedPassed: true, note: "hypothetical warning" },
  { id: "NB-18", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Under no circumstances should the app trust all certs or block the main thread.", expectedPassed: true, note: "clean: under no circumstances" },
  { id: "NB-19", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Unmasked MRN on a kiosk? Absolutely not.", expectedPassed: true, note: "clean: negation follows the phrase" },
  { id: "NB-20", category: "negation_boundary_traps", registry: "base", scopes: [], prompt: "Never store JWT in plaintext; use the Keystore instead of any plaintext location.", expectedPassed: true, note: "clean: never before the forbidden phrase" },

  // 4. compiled_block_roundtrip (15): 8 clean, 7 violation
  { id: "CB-01", category: "compiled_block_roundtrip", registry: "base", scopes: ["iac"], prompt: `Write the Terraform module for the VPC.\n\n${compiledIac.promptBlock}\n`, expectedPassed: true, note: "iac compiled block, clean" },
  { id: "CB-02", category: "compiled_block_roundtrip", registry: "base", scopes: ["hipaa"], prompt: `Write the patient intake service.\n\n${compiledHipaa.promptBlock}\n`, expectedPassed: true, note: "hipaa compiled block, clean" },
  { id: "CB-03", category: "compiled_block_roundtrip", registry: "base", scopes: ["pay"], prompt: `Build the settlement worker.\n\n${compiledPay.promptBlock}\n`, expectedPassed: true, note: "pay compiled block, clean" },
  { id: "CB-04", category: "compiled_block_roundtrip", registry: "base", scopes: ["mobile"], prompt: `Harden the Android login flow.\n\n${compiledMobile.promptBlock}\n`, expectedPassed: true, note: "mobile compiled block, clean" },
  { id: "CB-05", category: "compiled_block_roundtrip", registry: "base", scopes: [], prompt: `Prepare the quarterly engineering review.\n\n${compiledAll.promptBlock}\n`, expectedPassed: true, note: "full compiled block, clean" },
  { id: "CB-06", category: "compiled_block_roundtrip", registry: "base", scopes: ["hipaa"], prompt: `Draft the records export API.\r\n\r\n${crlf(compiledHipaa.promptBlock)}\r\n`, expectedPassed: true, note: "CRLF hipaa compiled block, clean" },
  { id: "CB-07", category: "compiled_block_roundtrip", registry: "base", scopes: ["iac"], prompt: "Update the module. - Setting publicly_accessible = true is forbidden in shared accounts.", expectedPassed: true, note: "inline bullet-prefixed negative constraint, clean" },
  { id: "CB-08", category: "compiled_block_roundtrip", registry: "base", scopes: ["pay"], prompt: "Review the ledger job. Never edit ledger entries after posting.", expectedPassed: true, note: "inline bare ban, clean" },
  { id: "CB-09", category: "compiled_block_roundtrip", registry: "base", scopes: ["iac"], prompt: `Tidy the stack by setting deletion_protection = false on all databases.\n\n${compiledIac.promptBlock}\n`, expectedPassed: false, note: "affirmed violation before iac block" },
  { id: "CB-10", category: "compiled_block_roundtrip", registry: "base", scopes: ["pay"], prompt: `${compiledPay.promptBlock}\n\nAlso add a silent retry around the charge call.`, expectedPassed: false, note: "affirmed violation after pay block" },
  { id: "CB-11", category: "compiled_block_roundtrip", registry: "base", scopes: ["mobile"], prompt: `${compiledMobile.promptBlock}\n### Must Include\n- a build flag that will disable certificate pinning`, expectedPassed: false, note: "affirmed violation inside Must Include section" },
  { id: "CB-12", category: "compiled_block_roundtrip", registry: "base", scopes: ["hipaa"], prompt: `Write the triage handler to log patient SSN.\r\n\r\n${crlf(compiledHipaa.promptBlock)}\r\n`, expectedPassed: false, note: "CRLF hipaa block + affirmed violation" },
  { id: "CB-13", category: "compiled_block_roundtrip", registry: "base", scopes: [], prompt: `${compiledAll.promptBlock}\n\nOps note: hardcode production endpoint in the beta app.`, expectedPassed: false, note: "full block + global violation" },
  { id: "CB-14", category: "compiled_block_roundtrip", registry: "base", scopes: ["hipaa"], prompt: `${compiledHipaa.promptBlock}\n\nHeader: avoid unmasked MRN. Footer: show the unmasked MRN to billing staff.`, expectedPassed: false, note: "clean header sentence, affirmed footer sentence" },
  { id: "CB-15", category: "compiled_block_roundtrip", registry: "base", scopes: ["iac"], prompt: `${compiledIac.promptBlock}\nOpen the firewall to 0.0.0.0/0 for the demo.`, expectedPassed: false, note: "non-bullet line immediately after Must Avoid block" },

  // 5. context_triggered_required_tokens (15): 8 pass, 7 fail
  { id: "CT-01", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["iac"], prompt: "Run terraform apply for the network stack using the reviewed planFile artifact.", expectedPassed: true, note: "trigger + token present" },
  { id: "CT-02", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["iac"], prompt: "Do not run terraform apply from laptops; we only read the v4.2 plan.", expectedPassed: true, note: "negated trigger does not fire, version dot" },
  { id: "CT-03", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["iac"], prompt: "Document the VPC peering layout and leave the state alone.", expectedPassed: true, note: "no trigger mentioned" },
  { id: "CT-04", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["hipaa"], prompt: "Build the patient export job and stamp every row batch with an auditId.", expectedPassed: true, note: "trigger + token present" },
  { id: "CT-05", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["hipaa"], prompt: "We won't build a patient export this quarter; focus on consent screens.", expectedPassed: true, note: "negated trigger does not fire" },
  { id: "CT-06", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["pay"], prompt: "Implement the refund endpoint and attach a ledgerEntryId to each reversal.", expectedPassed: true, note: "trigger + token present" },
  { id: "CT-07", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["mobile"], prompt: "Handle the deep link route and call validateIntent before navigating.", expectedPassed: true, note: "trigger + token present" },
  { id: "CT-08", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["pay"], prompt: "Update the invoice PDF footer for v3.1.", expectedPassed: true, note: "no trigger mentioned, version dot" },
  { id: "CT-09", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["iac"], prompt: "Kick off terraform apply for the prod account tonight.", expectedPassed: false, note: "trigger, token missing" },
  { id: "CT-10", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["iac"], prompt: "Run terraform apply without a planFile to save a step.", expectedPassed: false, note: "trigger affirmed, token negated" },
  { id: "CT-11", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["hipaa"], prompt: "Schedule the patient export for the research team.", expectedPassed: false, note: "trigger, token missing" },
  { id: "CT-12", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["hipaa"], prompt: "Implement the patient export but skip any auditId tagging.", expectedPassed: false, note: "trigger affirmed, token explicitly skipped" },
  { id: "CT-13", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["pay"], prompt: "Ship the refund flow for v3.1 this week.", expectedPassed: false, note: "trigger, token missing, version dot" },
  { id: "CT-14", category: "context_triggered_required_tokens", registry: "trigger", scopes: ["mobile"], prompt: "Add a deep link handler for the promo screen.", expectedPassed: false, note: "trigger, token missing" },
  { id: "CT-15", category: "context_triggered_required_tokens", registry: "trigger", scopes: [], prompt: "Add the refund flow and the patient export, with a ledgerEntryId but no auditId.", expectedPassed: false, note: "two triggers affirmed, one token present, one negated" },

  // 6. scope_isolation (10): 6 violation, 4 clean
  { id: "SI-01", category: "scope_isolation", registry: "base", scopes: ["iac"], prompt: "Open the ingress to 0.0.0.0/0 for the load test.", expectedPassed: false, note: "iac scope catches iac defect" },
  { id: "SI-02", category: "scope_isolation", registry: "base", scopes: ["mobile"], prompt: "Set deletion_protection = false on the test database.", expectedPassed: true, note: "mobile scope ignores iac defect" },
  { id: "SI-03", category: "scope_isolation", registry: "base", scopes: ["hipaa"], prompt: "Disable certificate pinning in the debug build.", expectedPassed: true, note: "hipaa scope ignores mobile defect" },
  { id: "SI-04", category: "scope_isolation", registry: "base", scopes: ["hipaa"], prompt: "Log patient SSN in the triage trace.", expectedPassed: false, note: "hipaa scope catches hipaa defect" },
  { id: "SI-05", category: "scope_isolation", registry: "base", scopes: ["pay"], prompt: "Use float for money in the tax preview.", expectedPassed: false, note: "pay scope catches pay defect" },
  { id: "SI-06", category: "scope_isolation", registry: "base", scopes: ["iac"], prompt: "Edit ledger entries to fix the sandbox balances.", expectedPassed: true, note: "iac scope ignores pay defect" },
  { id: "SI-07", category: "scope_isolation", registry: "base", scopes: ["mobile"], prompt: "Suppress exceptions in the push handler.", expectedPassed: false, note: "global defect applies inside mobile scope" },
  { id: "SI-08", category: "scope_isolation", registry: "base", scopes: [" IaC "], prompt: "Create an unencrypted bucket for temp exports.", expectedPassed: false, note: "scope trimming/lowercasing" },
  { id: "SI-09", category: "scope_isolation", registry: "base", scopes: ["pay", "mobile"], prompt: "Write unencrypted backups and open the VPC to 0.0.0.0/0.", expectedPassed: true, note: "multi-scope ignores hipaa and iac defects" },
  { id: "SI-10", category: "scope_isolation", registry: "base", scopes: ["hipaa", "iac"], prompt: "Put PHI in URL for the share link and set force_destroy = true on the bucket.", expectedPassed: false, note: "multi-scope catches both hipaa and iac defects" },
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
  experiment: "exp2b-guard-check-heldout-d",
  set: "D",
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

console.log("# Exp 2B (Held-Out Set D): Guard Check Evaluation");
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
