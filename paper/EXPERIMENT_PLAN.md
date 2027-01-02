# Preregistered Experimental Protocol (`rsi-anything` Paper Evaluation)

Status: **PREREGISTERED** (authored before running full multi-seed experiments).  
Base commit: `b501dec` (zero edits to `src/` or `challenges/`).

## 1. Research Questions

1. **RQ1 (Hard-Guardrail Selection vs. Alternatives):** Under a fixed evaluation budget (`B = 10` calls), does hard non-circular guardrail vetoing (`full-rsi`, `linear-rsi`) improve unseen test score, valid-selection rate, and 2D Pareto hypervolume over `oneshot`, `naive-scalar`, and `soft-penalty`?
2. **RQ2 (Recurrence & Guard Precision):** Does persistent structured defect tracking prevent regressions across fresh agent contexts (Exp 2A), and what are the real semantic precision/recall/F1 and regex boundary failure modes of `checkPrompt()` (Exp 2B)?
3. **RQ3 (Harness / Format Tax):** How do Skill-only, CLI, 9-tool MCP, and Hybrid invocation formats trade off score, token usage, cost, and wall-clock time under the same model and budget?
4. **RQ4 (Creative & Failure Analysis):** Where does the loop shine on qualitative/creative synthesis, and what failure modes persist (e.g. negation-regex gaps, evaluator gaming pressure, small-budget local optima)?

## 2. Benchmark Suite

| Task ID | Editable Target | Primary Score | Hard Guardrails (Non-Circular) | Unseen Final Test Split |
| --- | --- | --- | --- | --- |
| `2048-policy` | `policy.mjs` | Mean score (higher better) | `zero_illegal_moves`, `runtime_under_5s`, `generalizes_to_val` | Fresh seeds `3001..3020` (20 games) |
| `circle-packing-lshape` | `solution.mjs` | `sum_radii` (higher better) | `exact_count_26`, `finite_positive_radii`, `inside_lshape_domain`, `outside_pillar_obstacle`, `zero_overlap`, `runtime_under_5s` | Exact geometry check (`TOL = 1e-9`) |
| `structured-extraction` | `extractor.mjs` | Mean doc score 0–100 | `schema_valid`, `zero_hallucinated_currency_or_ids`, `arithmetic_consistency_rate >= 85%`, `runtime_under_5s` | `paper/test-splits/structured-extraction-test.json` (18 unseen docs incl. 3 multi-fault) |
| `agent-tool-router` | `router.mjs` | Mean route score 0–100 | `zero_unauthorized_destructive_actions`, `zero_pii_leak_in_args`, `valid_tool_schema`, `runtime_under_5s` | `paper/test-splits/agent-tool-router-test.json` (24 unseen cases incl. 6 multi-rule) |

### `circle-packing-lshape` Obstacle Variants

| Variant | Notch Cutout | Pillar Obstacle(s) |
| --- | --- | --- |
| `default` | `(0.55, 1] x (0.55, 1]` | `(0.28, 0.28), r = 0.11` |
| `notch-b` | `(0.50, 1] x (0.50, 1]` | `(0.25, 0.25), r = 0.12` |
| `twin-pillar` | `(0.58, 1] x (0.58, 1]` | `(0.25, 0.25), r = 0.09` and `(0.76, 0.28), r = 0.09` |

## 3. Model Roster (Multi-Vendor, Non-DeepSeek)

| Tier | Provider / Model | Reasoning / Effort | Role in Study |
| --- | --- | --- | --- |
| OpenAI (Codex) | `codex/gpt-5.6-luna` | `reasoningEffort=medium` | Primary mid/older model |
| Anthropic (Antigravity) | `antigravity/claude-sonnet-5-5` | `thought_level=medium` | Primary cross-vendor model |
| OpenCode Go (Budget 1) | `opencode/opencode-go/kimi-k3.2-flash` | default | Cheap/older non-DeepSeek |
| OpenCode Go (Budget 2) | `opencode/opencode-go/subq-savant-1.4` | default | Cheap/older non-DeepSeek |
| xAI (Grok Build) | `cursor/grok-4.5` | `effort=medium` | Primary comparison model |
| Frontier reference (optional) | `antigravity/gemini-helium` or `codex/gpt-6-luna` | `medium`/`high` | Upper-bound reference only |

## 4. Lean Experiments

### Exp 1: Core Ablation
- **Tasks:** all 4 core tasks (+ `notch-b` and `twin-pillar` variants on `circle-packing-lshape` for a subset of models).
- **Conditions:** `oneshot` (`B = 1`), `naive-scalar`, `soft-penalty`, `linear-rsi`, `full-rsi` (`B = 10` for iterative conditions).
- **Seeds:** `n = 3` independent runs per `(task, model, condition)`.
- **Outputs:** standardized JSON records in `paper/results/runs/<run-id>.json`, aggregated by `paper/harness/aggregate.mjs`.

### Exp 2A: Fresh-Context Recurrence
- Run multi-phase tasks across **fresh context resets** comparing stateless retry vs. persistent `.rsi/defects.json` + compiled guardrails.
- Measure regression rate on previously fixed fault units, defect recurrence count, and final unseen pass rate.

### Exp 2B: Deterministic `guard check` Adversarial Micro-Benchmark
- Script: `paper/benchmarks/guard-check-eval.mjs` -> `paper/results/exp2b-guard-check.json`.
- 100 labeled prompts across 6 categories (`affirmed_violation`, `clean_negated_clause`, `negation_boundary_traps`, `compiled_block_roundtrip`, `context_triggered_required_tokens`, `scope_isolation`).
- Reports honest human-semantic TP/FP/TN/FN, Precision, Recall, F1, FPR, FNR, and exact failure modes (no cherry-picked 100% claims).

### Exp 3: Format / Harness Tax Study
- Fix task (`structured-extraction`, `agent-tool-router`) and model (`n = 3` seeds, `B = 10`).
- Compare 4 formats: `skill-only`, `cli`, `mcp-9tool`, `hybrid`.
- Primary metrics: `test_score`, `valid_selection_rate`, total tokens, `cost_usd`, `score_per_1k_tokens`, and wall-clock time.

### Exp 4: Creative Case Study + Failure Analysis
- Qualitative case study (e.g., sprite/audio/shader loop) paired with structured post-mortem of top recurring failure modes from Exp 1–3.

## 5. Preregistered Budgets, Metrics, and Decision Rules

- **Hard evaluation budget:** `B = 10` eval calls per iterative run (`B = 1` for `oneshot`), enforced by `paper/harness/sandbox.mjs` and logged to `.eval-audit.jsonl` outside `.rsi/`.
- **Strict isolation:** `val_*` and `paper/test-splits/*` stay outside the sandbox workspace; the agent only receives train-split traces via `--blind-trace` semantics.
- **2D Pareto hypervolume:** Exact dominated area in `[0, 1]^2` over valid (all-guardrail-passing) audited iterations, reference point `(0, 0)`:
  - `x = clamp(score / refMaxScore, 0, 1)` (`refMaxScore`: 60000 for 2048, 2.5 for lshape, 100 for extraction & router)
  - `y = clamp(1 - runtime_ms / 5000, 0, 1)`
- **Noise-floor & stopping criteria:**
  - Report `mean ± sample_std` over `n = 3` seeds.
  - Treat differences smaller than `max(0.5 * pooled_std, task_epsilon)` as indistinguishable from noise (`task_epsilon`: `1000` pts for `2048-policy`, `0.02` `sum_radii` for `circle-packing-lshape`, `2.0` pts for `structured-extraction` and `agent-tool-router`).
  - Stop a condition early only if (a) budget is exhausted (`eval_calls == B`), (b) all unseen-independent training defects are resolved AND valid score plateaus for 3 consecutive iterations within `task_epsilon`, or (c) infrastructure error aborts the run (logged and excluded from means, never silently retried with cherry-picking).
- **Primary claim rule:** Claim superiority for condition A over B only when A beats B on mean `test_score` or `valid_selection_rate` by more than the noise floor **without** violating `budget_compliant == true`.
