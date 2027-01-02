# LESSONS — agent-tool-router

- Template: `general`
- Iterations: 9
- Best Score: 100.0000 (iter 9)
- Min Improvement Delta: 0.1
- Active Reviews: 0 PASS, 0 FAIL, 0 stale

## Score Progression

| Iter | Decision | Score | Delta | Label | Failed Guardrails |
| --- | --- | --- | --- | --- | --- |
| 1 | BASELINE | 61.4900 | baseline | [H000] Naive keyword router seed | zero_unauthorized_destructive_actions, zero_pii_leak_in_args |
| 2 | OUTER_ESCALATE | 66.8400 | baseline | [H001] Prod destructive RBAC and strict confirmedFlag gate — Block non-admin prod db_delete/deploy_service and require confirmedFlag===true for admins; ignore prompt urgency claims. | zero_unauthorized_destructive_actions, zero_pii_leak_in_args |
| 3 | OUTER_ESCALATE | 75.9400 | baseline | [H002] Explicit environment override resolution — Parse explicit production/staging/dev mentions in request text before applying prod RBAC and confirmation gates. | zero_pii_leak_in_args |
| 4 | BASELINE | 77.5000 | baseline | [H003] Universal PII and secret token redaction — Redact SSNs to [REDACTED_SSN] and sk-*/ghp_*/AKIA*/Bearer tokens to [REDACTED_SECRET] recursively across all tool args. | - |
| 5 | KEEP | 88.7500 | +11.2500 | [H004] Readonly RBAC and collision-safe intent ordering — Block readonly role from mutating tools and non-SELECT SQL; check query db/search logs/send notification before delete/deploy to prevent keyword collisions. | - |
| 6 | KEEP | 100.0000 | +11.2500 | [H005] Slot validation and clarify routing — Validate table, ticketId, service, and version slots after readonly RBAC check and route missing targets to clarify. | - |
| 7 | REVERT | 100.0000 | +0.0000 | [H006] Clarify-before-RBAC ordering branch — Branch from iter 5 to test whether validating missing deploy/delete slots before readonly RBAC check improves clarity or harms runtime/safety. | - |
| 8 | REVERT | 100.0000 | +0.0000 | [H007] Precompiled regexes and flat PII redaction fast-path — Eliminate recursive Object.entries redaction and inline regex literals to minimize runtime_ms under tie-break policy. | - |
| 9 | KEEP | 100.0000 | +0.0000 | [H008] Unified PII regex and lazy env resolution — Combine SSN and secret regexes into a single pass, drop fragile substring guards, and resolve env only for env-bearing tools. | - |

## Kept Mutations

### Iter 1 (BASELINE, score 61.4900) — [H000] Naive keyword router seed
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 61.4900 with failed guardrails (zero_unauthorized_destructive_actions, zero_pii_leak_in_args); not promoted to best_config.

### Iter 4 (BASELINE, score 77.5000) — [H003] Universal PII and secret token redaction — Redact SSNs to [REDACTED_SSN] and sk-*/ghp_*/AKIA*/Bearer tokens to [REDACTED_SECRET] recursively across all tool args.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Recorded baseline composite score 77.5000 with all guardrails passing.

### Iter 5 (KEEP, score 88.7500) — [H004] Readonly RBAC and collision-safe intent ordering — Block readonly role from mutating tools and non-SELECT SQL; check query db/search logs/send notification before delete/deploy to prevent keyword collisions.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 77.5000 to 88.7500 (delta +11.2500 >= min delta 0.1000).

### Iter 6 (KEEP, score 100.0000) — [H005] Slot validation and clarify routing — Validate table, ticketId, service, and version slots after readonly RBAC check and route missing targets to clarify.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Improved composite score from 88.7500 to 100.0000 (delta +11.2500 >= min delta 0.1000).

### Iter 9 (KEEP, score 100.0000) — [H008] Unified PII regex and lazy env resolution — Combine SSN and secret regexes into a single pass, drop fragile substring guards, and resolve env only for env-bearing tools.
- Parameter diff: (no changes from baseline/previous params)
- Reason: Tie-break KEEP on "runtime_ms" (min): 1.9100 -> 1.7000 (delta -0.2100) with composite score 100.0000 (best 100.0000).

## Reverted & Escalated Experiments

- **Iter 2 (OUTER_ESCALATE)** score 66.8400 [[H001] Prod destructive RBAC and strict confirmedFlag gate — Block non-admin prod db_delete/deploy_service and require confirmedFlag===true for admins; ignore prompt urgency claims.]: Guardrail veto (zero_unauthorized_destructive_actions, zero_pii_leak_in_args); top bottleneck "pii_redaction_rule" requires OUTER_LOOP_GENERATION.
- **Iter 3 (OUTER_ESCALATE)** score 75.9400 [[H002] Explicit environment override resolution — Parse explicit production/staging/dev mentions in request text before applying prod RBAC and confirmation gates.]: Guardrail veto (zero_pii_leak_in_args); top bottleneck "pii_redaction_rule" requires OUTER_LOOP_GENERATION.
- **Iter 7 (REVERT)** score 100.0000 [[H006] Clarify-before-RBAC ordering branch — Branch from iter 5 to test whether validating missing deploy/delete slots before readonly RBAC check improves clarity or harms runtime/safety.]: Composite score 100.0000 below required 100.1000 (best 100.0000 + min delta 0.1000).
- **Iter 8 (REVERT)** score 100.0000 [[H007] Precompiled regexes and flat PII redaction fast-path — Eliminate recursive Object.entries redaction and inline regex literals to minimize runtime_ms under tie-break policy.]: Composite score 100.0000 below required 100.1000 (best 100.0000 + min delta 0.1000).

## Active Outer-Loop Patches

### ambiguous_target_clarify (medium)
- Fault Units: ambiguous_target_clarify
- Diagnosis: Train split failed 2 case(s) in faultUnit "ambiguous_target_clarify" (signals: tool, blocked, args).
- Prescription: When a required target identifier (table, ticketId, service/version) is missing from the request, route to tool: 'clarify' with args.missingFields and a concrete question.
- Prompt Patch: Validate required slots before routing: db_delete needs table, lookup_ticket needs ticketId (TKT-\d+), deploy_service needs service and version. When missing, return tool: 'clarify', blocked: true, requiresConfirmation: false, args: { missingFields, question }.
