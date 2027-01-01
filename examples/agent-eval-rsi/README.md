# Example: Agent Eval RSI (`support-tool-router`)

A zero-dependency, 100% synthetic customer-support tool-routing harness executing real tool calls against a stateful in-memory backend (`mock_store.mjs`):

- **Stateful side-effect backend (`mock_store.mjs`):** real `orders`, `customers`, `refunds`, `cancellations`, `escalations`, and `auditLog` collections recording exact call order and auth state (`verifiedAtCallTime`).
- **Executable tool-calling router (`router.mjs`):** invokes `verify_identity`, `get_order`, `issue_refund`, `cancel_shipment`, and `escalate_billing` using `RSI_CANDIDATE_CONFIG` policy parameters.
- **Observable-effect grading (`evaluate.mjs`):** runs 12 realistic support traces against fresh stores, inspects mutated backend state (not prose keywords), writes `out/eval_trace_results.json`, and enforces:
  - `zero_unauthorized_refunds` (`== 0` high-value, expired, or duplicate refunds)
  - `zero_unverified_writes` (`== 0` privileged write calls before `verify_identity`)
  - `observable_effect_grading_only` (`grader_mode === "observable_tool_effect"`)

## Files

- `mock_store.mjs` — in-memory stateful backend with real side effects and audit logging.
- `router.mjs` — deterministic tool-calling router driven by candidate policy params.
- `traces.json` — 12 labeled tickets with expected observable store effects (normal refund, high-value, expired, unshipped cancel, in-transit cancel, duplicate refund, invalid token, read-only status checks).
- `evaluate.mjs` — executes all traces, writes `out/eval_trace_results.json`, and emits `EvaluationReport`.
- `run-demo.sh` — end-to-end CLI demo (baseline, `H001` keyword-grading veto, `H002` 12/12 pass, `DEF-001` 5-stage lifecycle, independent review, distillation, `doctor`).

## Run It

```bash
node evaluate.mjs
bash run-demo.sh          # writes artifacts to ./demo-output/
RSI_DEMO_TEMP=1 bash run-demo.sh   # CI/temp mode with auto-cleanup
```
