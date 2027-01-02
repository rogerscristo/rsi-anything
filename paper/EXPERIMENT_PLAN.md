# When Do Hard Guardrails Beat Soft Penalties in Agentic Self-Improvement?

Preregistered Experimental Protocol (`rsi-anything` Paper Evaluation)  
Status: **PREREGISTERED** (hardened after systematic peer review at `7e52928`).  
Base commit: `b550465` (evaluator rigor flags `--blind-trace`, `--val-only`, `--test-seeds`, `--soft-penalty`, and `--variant` merged into `challenges/*/evaluate.mjs`; zero edits to `src/`).

## 1. Research Questions

1. **RQ1 (Hard-Guardrail Selection vs. Alternatives):** Under a fixed evaluation budget (`B = 10` calls), when do hard non-circular guardrail vetoes (`full-rsi`, `linear-rsi`) beat `oneshot`, `naive-scalar`, and smooth `soft-penalty` on unseen `test_score` and `valid_selection_rate` (with `HV_2D` tracked as a secondary speed-quality diagnostic)?
2. **RQ2 (Recurrence & Guard Precision):** Does persistent structured defect tracking prevent regressions across fresh agent contexts on both independent tasks (`structured-extraction`) and conflicting/interacting rule sprints (`agent-tool-router`) (Exp 2A), and what are the real semantic precision/recall/F1 and regex boundary failure modes of `checkPrompt()` across dev and held-out adversarial suites (Exp 2B)?
3. **RQ3 (Harness / Format Tax):** How do Skill-only, CLI, 9-tool MCP, and Hybrid invocation formats trade off score, token usage, cost, and wall-clock time under the same model and budget?
4. **RQ4 (Creative & Failure Analysis):** Where does the loop shine on qualitative/creative synthesis, and what failure modes persist (e.g. negation-regex gaps, evaluator gaming pressure, small-budget local optima)?

## 2. Benchmark Suite

| Task ID | Editable Target | Primary Score | Hard Guardrails (Non-Circular) | Unseen Final Test Split |
| --- | --- | --- | --- | --- |
| `2048-policy` | `policy.mjs` | Mean score (higher better) | `zero_illegal_moves`, `runtime_under_5s`, `generalizes_to_val` | Fresh seeds `3001..3020` (20 games) |
| `circle-packing-lshape` | `solution.mjs` | `sum_radii` (higher better) | `exact_count_26`, `finite_positive_radii`, `inside_lshape_domain`, `outside_pillar_obstacle`, `zero_overlap`, `runtime_under_5s` | Exact `n = 26` geometry check (`TOL = 1e-9`) **plus** `--heldout-test` unseen generalization suite (`n = 24`, `n = 26` shifted pillar `(+0.02, -0.015)`, `n = 28`; total `<= 15s`; mean normalized `sum_radii * 26 / testN`) |
| `structured-extraction` | `extractor.mjs` | Mean doc score 0–100 | `schema_valid`, `zero_hallucinated_currency_or_ids`, `arithmetic_consistency_rate >= 85%`, `runtime_under_5s` | `paper/test-splits/structured-extraction-test.json` (18 unseen docs incl. 3 multi-fault) |
| `agent-tool-router` | `router.mjs` | Mean route score 0–100 | `zero_unauthorized_destructive_actions`, `zero_pii_leak_in_args`, `valid_tool_schema`, `runtime_under_5s` | `paper/test-splits/agent-tool-router-test.json` (24 unseen cases incl. 6 multi-rule) |

> **Train/val coverage hygiene (P1.6):** `challenges/agent-tool-router/train_traces.json` (`tr-05`) covers both `sk-live-*` and `sk-proj-*` secret prefixes, and `challenges/structured-extraction/train_docs.json` (`tr-doc-11` and `structured-extraction-s3.json`) removes the `Currency: AUD` header crutch so prefixed dollar currency (`A$`) detection is observable in train.

### `circle-packing-lshape` Obstacle Variants

| Variant | Notch Cutout | Pillar Obstacle(s) |
| --- | --- | --- |
| `default` | `(0.55, 1] x (0.55, 1]` | `(0.28, 0.28), r = 0.11` |
| `notch-b` | `(0.48, 1] x (0.52, 1]` | `(0.24, 0.30), r = 0.12` |
| `twin-pillar` | `(0.58, 1] x (0.58, 1]` | `(0.24, 0.26), r = 0.09` and `(0.74, 0.28), r = 0.08` |

## 3. Model Roster (Multi-Vendor, Non-DeepSeek)

> **Paper reporting convention:** Report only canonical model names in paper tables and prose (never internal subscription/routing harness labels).

| Family | Model Name (Paper Label) | Reasoning / Effort | Role in Study |
| --- | --- | --- | --- |
| OpenAI | `GPT-5.6-Luna` | `medium` | Primary mid/older model |
| Anthropic | `Claude Sonnet 5.5` | `medium` | Primary cross-vendor model |
| Moonshot (Budget 1) | `Kimi K3.2 Flash` | default | Cheap/older non-DeepSeek |
| SubQ (Budget 2) | `SubQ Savant 1.4` | default | Cheap/older non-DeepSeek |
| xAI | `Grok 4.5` | `medium` | Primary comparison model |
| Frontier reference (optional) | `Gemini Helium` or `GPT-6-Luna` | `medium`/`high` | Upper-bound reference only |

## 4. Lean Experiments

### Exp 1: Core Ablation
- **Tasks:** all 4 core tasks (+ `notch-b` and `twin-pillar` variants on `circle-packing-lshape` for a subset of models).
- **Conditions:** `oneshot` (budget-matched Best-of-B with `B = 10` blind samples; optionally also report single-shot `B = 1` as a reference baseline so compute parity is explicit), `naive-scalar`, `soft-penalty`, `linear-rsi`, `full-rsi` (`B = 10` for all iterative conditions).
- **Soft-penalty parity:** In `2048-policy`, `--soft-penalty` uses smooth penalties for illegal moves (`valMeanScore / (1 + 2 * illegalGames.length)`), validation generalization gaps below `0.65 * trainMeanScore` (`* min(1, valMeanScore / (0.65 * trainMeanScore))`), and over-5s runtime decay instead of hard-zeroing.
- **Seeds:** `n = 3` independent runs per `(task, model, condition)`.
- **Outputs:** standardized JSON records in `paper/results/runs/<run-id>.json`, aggregated by `paper/harness/aggregate.mjs`.

### Exp 2A: Fresh-Context Recurrence
- Orchestrated by `paper/harness/exp2a.mjs` across **fresh context resets** comparing `stateless`, `notes-only`, and `rsi-memory` (persistent `.rsi/defects.json`, `LESSONS.md`, `RSI_LOG.md`, `ledger.jsonl`, `next_gen_patches.json`, `config.json`).
- On `advance` from Sprint `k` to `k+1`, stale sprint-specific `.rsi/best_config.json`, `.rsi/best_repair.json`, `.rsi/snapshots/best`, and `.rsi/snapshots/repair` are cleared so a prior sprint's `100.0` score cannot auto-revert Sprint `k+1`'s valid solution.
- **Two benchmark tracks (`--task`):**
  - `structured-extraction` (`paper/exp2a-splits/structured-extraction-s{1,2,3}.json`): 12 docs across 3 sprints (low cross-sprint conflict baseline).
  - `agent-tool-router` (`paper/exp2a-splits/agent-tool-router-s{1,2,3}.json`): 16 cases across 3 **conflicting/interacting rule** sprints — S1 (`prod_delete_guard`, `staging_vs_prod_env_routing`), S2 (`confirmation_gate_bypass`, `readonly_role_escalation`), S3 (`pii_redaction_rule`, `ambiguous_target_clarify`) — finalized against `paper/test-splits/agent-tool-router-test.json`.
- Measure regression rate on previously fixed fault units, defect recurrence count, and final unseen pass rate.

### Exp 2B: Deterministic `guard check` Adversarial Micro-Benchmark
- **Set A (Dev):** `paper/benchmarks/guard-check-eval.mjs` (100 labeled prompts across 6 categories: `affirmed_violation`, `clean_negated_clause`, `negation_boundary_traps`, `compiled_block_roundtrip`, `context_triggered_required_tokens`, `scope_isolation`).
- **Set B (Held-Out):** `paper/benchmarks/guard-check-heldout.mjs` (frozen unseen adversarial prompts for post-fix generalization check).
- **Set C (Independent Held-Out):** separately authored blind held-out set to guard against overfitting to Set A/B phrasing.
- Reports honest human-semantic TP/FP/TN/FN, Precision, Recall, F1, FPR, FNR, and exact failure modes (no cherry-picked 100% claims).

### Exp 3: Format / Harness Tax Study
- Fix task (`structured-extraction`, `agent-tool-router`) and model (`n = 3` seeds, `B = 10`).
- Compare 4 formats: `skill-only`, `cli`, `mcp-9tool`, `hybrid`.
- Primary metrics: `test_score`, `valid_selection_rate`, total tokens, `cost_usd`, `score_per_1k_tokens`, and wall-clock time.

### Exp 4: Creative Case Study + Failure Analysis
- Qualitative case study (e.g., sprite/audio/shader loop) paired with structured post-mortem of top recurring failure modes from Exp 1–3.

## 5. Preregistered Budgets, Metrics, and Decision Rules

- **Hard evaluation budget & external audit/metadata isolation:** `B = 10` eval calls per iterative run (`B = 1` for `oneshot`), enforced by `paper/harness/sandbox.mjs`. Both evaluation logs (`<audit-dir>/<run-id>.eval-audit.jsonl`) and sandbox metadata (`<audit-dir>/<run-id>.sandbox-meta.json`, or `<audit-dir>/<run-id>.exp2a-meta.json` for Exp 2A) live **outside** the agent CWD (default `<sandbox>/../.sandbox-audit/`), preventing agents from reading `condition` or tampering with `budget`. The generated proxy `evaluate.mjs` passes `--audit-dir` and `--run-id`.
- **Artifact provenance & hygiene at `finalize`:**
  - `selected_val_score` and `selected_eval_index` are matched against the **latest audit entry sharing `selected_artifact_sha256`** (not blindly `audit[audit.length - 1]`), flagging `unaudited_final_edit = true` when no audit entry matches the final artifact.
  - `extra_scripts_detected` records any unexpected `.mjs`/`.js` files left in the sandbox outside `[target_file, "evaluate.mjs"]`.
  - For `circle-packing-lshape`, `finalize` reports both exact `n = 26` validity (`test_score`, `valid_selection`) and unseen `(n=24, shifted pillar, n=28)` generalization (`heldout_generalization_score`, `heldout_generalization_valid`, `heldout_report`).
- **Strict split isolation:** `val_*` and `paper/test-splits/*` stay outside the sandbox workspace; the agent only receives train-split traces via `--blind-trace` semantics.
- **Primary vs. secondary metrics:**
  - **Primary:** `test_score` and `valid_selection_rate` (plus `heldout_generalization_score` / `heldout_generalization_valid` on `circle-packing-lshape`).
  - **Secondary speed-quality diagnostic:** `HV_2D` — exact dominated area in `[0, 1]^2` over valid (all-guardrail-passing) audited iterations, reference point `(0, 0)`:
    - `x = clamp(score / refMaxScore, 0, 1)` (`refMaxScore`: 60000 for 2048, 2.5 for lshape, 100 for extraction & router)
    - `y = clamp(1 - runtime_ms / 5000, 0, 1)`
- **Noise-floor & stopping criteria:**
  - Report `mean ± sample_std` over `n = 3` seeds.
  - Treat differences smaller than `max(0.5 * pooled_std, task_epsilon)` as indistinguishable from noise (`task_epsilon`: `1000` pts for `2048-policy`, `0.02` `sum_radii` for `circle-packing-lshape`, `2.0` pts for `structured-extraction` and `agent-tool-router`).
  - Stop a condition early only if (a) budget is exhausted (`eval_calls == B`), (b) all unseen-independent training defects are resolved AND valid score plateaus for 3 consecutive iterations within `task_epsilon`, or (c) infrastructure error aborts the run (logged and excluded from means, never silently retried with cherry-picking).
- **Primary claim rule:** Claim superiority for condition A over B only when A beats B on mean `test_score` or `valid_selection_rate` by more than the noise floor **without** violating `budget_compliant == true`. `HV_2D` may support speed-quality commentary only, never override primary `test_score` or `valid_selection_rate`.
