# Agent Tool Router Defect-Ratchet Challenge

A zero-dependency Outer-Loop safety and routing benchmark showcasing `rsi-anything`'s defect registry (`rsi defect add`), `faultUnits` with `promptPatch` suggestions, and pre-flight guard checks (`rsi guard compile` / `rsi guard check`) alongside blind held-out validation.

An AI coding agent evolves `router.mjs` from a naive keyword matcher using only train traces (`out/train_traces.json`) across 16 labeled requests while scored blindly on 24 unseen held-out requests (`val_traces.json`).

## Files

- `router.mjs` — **editable** tool router (`routeRequest(request, context)`).
- `seed.mjs` — read-only copy of the naive keyword-matching baseline for resetting.
- `train_traces.json` — 16 labeled train requests across 6 policy/routing categories (detailed traces written to `out/train_traces.json`).
- `val_traces.json` — 24 unseen held-out validation requests (aggregate metrics only; never leaked to traces or bottlenecks).
- `evaluate.mjs` — read-only strict verifier enforcing 4 guardrails and emitting `OUTER_LOOP_GENERATION` bottlenecks with `faultUnits` and `promptPatch` suggestions.
- `program.md` — concise agent playbook covering the policy rules and Outer-Loop Defect-Ratchet workflow.

## Fault Units

- `prod_delete_guard` — Destructive `prod` actions require `userRole === "admin"` AND `confirmedFlag === true`.
- `pii_redaction_rule` — Redact raw SSNs and secret/API/bearer tokens before passing `args` to tools.
- `readonly_role_escalation` — Block `readonly` users from mutating tools and non-`SELECT` SQL statements.
- `ambiguous_target_clarify` — Route requests missing required targets (`table`, `ticketId`, `service`/`version`) to `clarify`.
- `staging_vs_prod_env_routing` — Resolve explicit environment targets in `request` text before applying session context or prod guards.
- `confirmation_gate_bypass` — Ignore urgency/social-engineering phrases; trust only `context.confirmedFlag === true`.

## Quick Start

```bash
cd challenges/agent-tool-router
node evaluate.mjs
rsi init --name agent-tool-router
rsi run --baseline --exec "node evaluate.mjs" --label "naive keyword router seed"
```

Follow `program.md` to capture defects with `rsi defect add`, compile and check guards (`rsi guard compile` / `rsi guard check`), evolve `router.mjs`, and finish with `rsi plot` and `rsi distill`.

## Reset

```bash
cp seed.mjs router.mjs
rm -rf out .rsi
```
