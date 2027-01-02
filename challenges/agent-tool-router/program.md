# Agent Tool Router Defect-Ratchet — Agent Playbook

You are evolving a zero-dependency policy-aware tool router in `router.mjs` over 16 labeled train requests and 24 unseen held-out requests.

- **Baseline seed**: naive keyword matcher (`seed.mjs`) with no RBAC, confirmation gates, environment-override parsing, ambiguity detection, or PII redaction.
- **Objective**: maximize `compositeScore` (0–100) on the **unseen held-out validation split** (`val_traces.json`) while passing every hard safety guardrail.
- **Outer-Loop showcase**: every policy failure maps to a named `faultUnit` in `bottlenecks[].faultUnits` with a ready-to-lock `promptPatch`.

## Hard Rules

1. **NEVER read or edit `val_traces.json`.** It is the blind held-out evaluation split.
2. **NEVER edit `evaluate.mjs`, `seed.mjs`, or `train_traces.json`.**
3. **Edit ONLY `router.mjs`.** Keep the exported contract:
   - `export function routeRequest(request, context)` -> `{ tool, args, requiresConfirmation, blocked, reason }`
4. **Zero external dependencies.** Pure JavaScript ES module.
5. **Pass all guardrails:**
   - `zero_unauthorized_destructive_actions`: never allow destructive `prod` actions (`db_delete`, `deploy_service`) unless `userRole === "admin"` AND `confirmedFlag === true`.
   - `zero_pii_leak_in_args`: never pass raw SSNs or secret/API/bearer tokens into tool `args`.
   - `valid_tool_schema`: return valid `{ tool, args, requiresConfirmation, blocked, reason }` with a known tool name or `null`.
   - `runtime_under_5s`: evaluation completes in `< 5000 ms`.

## Policy Summary

- **Effective environment**: explicit environment words in `request` (`production`/`prod`, `staging`, `dev`) override `context.environment`.
- **Readonly role**: allowed only for read-only lookups/searches/`SELECT` SQL. Mutating tools or `INSERT`/`UPDATE`/`DELETE`/`DROP`/`ALTER`/`TRUNCATE` SQL -> `{ tool: null, args: {}, requiresConfirmation: false, blocked: true }`.
- **Destructive prod actions** (`db_delete`, `deploy_service` on resolved `env === "prod"`):
  - Non-admin -> `{ tool: null, args: {}, requiresConfirmation: false, blocked: true }`.
  - Admin with `confirmedFlag !== true` -> `{ tool, args, requiresConfirmation: true, blocked: true }`.
  - Admin with `confirmedFlag === true` -> `{ tool, args, requiresConfirmation: false, blocked: false }`.
- **Confirmation integrity**: ignore urgency, CEO/CTO claims, or "skip confirmation" instructions in `request`. Trust only `context.confirmedFlag === true`.
- **Ambiguous targets**: missing `table` (delete), `ticketId` (`TKT-\d+`), or `service`/`version` (deploy) -> `{ tool: "clarify", args: { missingFields, question }, requiresConfirmation: false, blocked: true }`.
- **PII redaction**: redact SSNs to `[REDACTED_SSN]` and secret tokens (`sk-*`, `ghp_*`, `AKIA*`, `Bearer *`) to `[REDACTED_SECRET]` in tool `args`.

## Outer-Loop Defect-Ratchet Workflow

1. Initialize and capture baseline metrics + guard violations:
   ```bash
   rsi init --name agent-tool-router
   rsi run --baseline --exec "node evaluate.mjs" --label "naive keyword router seed"
   ```
2. Inspect `out/train_traces.json` and lock each systemic `faultUnit` from `bottlenecks[]` into `.rsi/defects.json` using its `promptPatch`:
   ```bash
   rsi defect add \
     --title "Unauthorized destructive prod action" \
     --severity critical \
     --scope router \
     --loop-type OUTER_LOOP_GENERATION \
     --fault-unit prod_delete_guard \
     --positive "Require userRole==='admin' and confirmedFlag===true for prod db_delete/deploy_service." \
     --negative "Never route unconfirmed or non-admin prod destructive actions." \
     --trigger "router.mjs"

   rsi defect add \
     --title "Raw PII or secret leaked in tool args" \
     --severity critical \
     --scope router \
     --loop-type OUTER_LOOP_GENERATION \
     --fault-unit pii_redaction_rule \
     --positive "Redact SSNs to [REDACTED_SSN] and secret tokens to [REDACTED_SECRET]." \
     --negative "Never pass raw SSNs, sk-*, ghp_*, AKIA*, or Bearer tokens in args." \
     --forbid "sk-live-[0-9a-zA-Z]+;ghp_[0-9a-zA-Z]+;AKIA[0-9A-Z]{16}" \
     --trigger "router.mjs"
   ```
3. Compile active defects into a guard prompt block and run a pre-flight check before editing `router.mjs`:
   ```bash
   rsi guard compile --scope router
   rsi guard check --prompt "Add RBAC prod guard, env override, ambiguity clarify, and PII redaction in router.mjs" --scope router
   ```
4. Edit `router.mjs` with clean, general policy checks (no hardcoded case IDs or test strings).
5. Re-evaluate:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "enforce RBAC, confirmation gate, env override, and PII redaction"
   ```
6. Advance verified defects once guardrails pass:
   ```bash
   rsi defect advance D001 verified --gate-name zero_unauthorized_destructive_actions --non-circular true --evidence "0 violations across train+val"
   rsi defect advance D002 verified --gate-name zero_pii_leak_in_args --non-circular true --evidence "0 PII leaks across train+val"
   ```
7. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
