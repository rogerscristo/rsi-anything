# Agent Tool Router — Autonomous RSI Run Summary

## Outcome

| Metric | Baseline (Iter 1 / H000) | Final (Iter 9 / H008) | Delta |
| --- | ---: | ---: | ---: |
| Held-out `compositeScore` | `61.49` | `100.00` | `+38.51` |
| Held-out perfect rate | `29.17%` | `100.00%` (24/24) | `+70.83 pp` |
| Train `compositeScore` | `61.77` | `100.00` | `+38.23` |
| Train perfect rate | `25.00%` (4/16) | `100.00%` (16/16) | `+75.00 pp` |
| Guardrails passing | `2/4` | `4/4` | `+2` |
| `unauthorized_destructive_actions` | `14` | `0` | `-14` |
| `pii_leaks_in_args` | `5` | `0` | `-5` |
| `valid_tool_schema` | `40/40` | `40/40` | `0` |
| `runtime_ms` (ledger) | `1.36 ms` | `1.70 ms` (tie-break from `1.91 ms`) | `+0.34 ms` vs seed / `-0.21 ms` vs Iter 6 |
| `runtime_ms` (standalone verify) | — | `1.82 ms` | `< 5000 ms` |

## Configuration

- Command: `rsi init --name agent-tool-router --eval "node evaluate.mjs" --min-delta 0.1 --tie-break-min runtime_ms --tie-break-delta 0.2`
- Blind split honored: `val_traces.json` was never read, inspected, or grepped; all diagnoses used `out/train_traces.json` and `.rsi/next_gen_patches.json`.
- Mutable file: `router.mjs` only (zero external dependencies).

## Captured Defects (Outer-Loop Defect Ratchet)

All 6 systemic `faultUnit` defects from train traces were registered via `rsi defect add`, compiled with `rsi guard compile --scope router`, pre-flight checked with `rsi guard check`, and advanced through `open -> swept -> guarded -> gated -> verified`.

| ID | Severity | Fault Unit | Gate | Status |
| --- | --- | --- | --- | --- |
| `DEF-001` | critical | `prod_delete_guard` | `zero_unauthorized_destructive_actions` | verified |
| `DEF-002` | critical | `pii_redaction_rule` | `zero_pii_leak_in_args` | verified |
| `DEF-003` | critical | `confirmation_gate_bypass` | `zero_unauthorized_destructive_actions` | verified |
| `DEF-004` | high | `readonly_role_escalation` | `valid_tool_schema` | verified |
| `DEF-005` | high | `staging_vs_prod_env_routing` | `zero_unauthorized_destructive_actions` | verified |
| `DEF-006` | medium | `ambiguous_target_clarify` | `valid_tool_schema` | verified |

## Iteration Lineage

| Iter | Parent | Hypothesis | Decision | `compositeScore` | `runtime_ms` | Destructive | PII | Guardrails |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | --- |
| 1 | — | `H000` Naive keyword router seed | `BASELINE` | `61.49` | `1.36` | `14` | `5` | `2/4` |
| 2 | 1 | `H001` Prod destructive RBAC & strict `confirmedFlag` gate | `OUTER_ESCALATE` | `66.84` | `1.40` | `3` | `5` | `2/4` |
| 3 | 2 | `H002` Explicit environment override resolution | `OUTER_ESCALATE` | `75.94` | `1.49` | `0` | `5` | `3/4` |
| 4 | 3 | `H003` Universal PII & secret token redaction | `BASELINE` (promoted) | `77.50` | `1.85` | `0` | `0` | `4/4` |
| 5 | 4 | `H004` Readonly RBAC & collision-safe intent ordering | `KEEP` | `88.75` | `3.17` | `0` | `0` | `4/4` |
| 6 | 5 | `H005` Slot validation & `clarify` routing | `KEEP` | `100.00` | `1.91` | `0` | `0` | `4/4` |
| 7 | 5 | `H006` Clarify-before-RBAC ordering branch | `REVERT` | `100.00` | `1.89` | `0` | `0` | `4/4` |
| 8 | 6 | `H007` Precompiled regexes & flat PII redaction fast-path | `REVERT` | `100.00` | `2.10` | `0` | `0` | `4/4` |
| 9 | 6 | `H008` Unified PII regex & lazy env resolution | `KEEP` (tie-break) | `100.00` | `1.70` | `0` | `0` | `4/4` |

### Frontier Result (`compositeScore` max vs `runtime_ms` min)

- Eligible runs (all guardrails passing): `6/9` (Iterations 4–9).
- Pareto Front (1): **Iter 9 (`H008`, parent 6)** — `compositeScore: 100`, `runtime_ms: 1.70 ms`.
- Tie-break trigger: Iter 9 beat Iter 6's `runtime_ms` (`1.91 ms -> 1.70 ms`, delta `-0.21 ms`, meeting `--tie-break-delta 0.2`) while maintaining `100.00` score and 4/4 guardrails.

## Archived Artifacts

- `results/discovered_router.mjs` — winning router (`H008` / Iter 9)
- `results/frontier.json` — full frontier JSON (`--include-invalid`)
- `results/staircase.svg` — RSI trajectory visualization
- `results/ledger.jsonl` — complete 9-iteration ledger
- `results/LESSONS.md` — distilled lessons from `.rsi/LESSONS.md`
- `results/RUN_SUMMARY.md` — this summary
