# When Do Hard Guardrails Beat Soft Penalties in Agentic Self-Improvement? Phase-I Feasibility Repair, Auto-Revert Ratchets, and the Limits of Deterministic Prompt Guards

**Authors:** `rsi-anything` Authors (Anonymous Preprint)  
**Artifact:** `rsi-anything` v2.2.0 (`https://github.com/rogerscristo/rsi-anything`)  
**Date:** January 2027

---

## Abstract

Agentic coding systems can iteratively edit algorithms, parsers, and policy code against executable evaluators, yet it remains unclear when strict binary guardrail vetoes outperform smooth penalty shaping, scalar hill-climbing, or blind Best-of-$B$ sampling. We present **`rsi-anything` v2.2.0**, a zero-API-key dual-loop recursive self-improvement (RSI) engine combining hard non-circular guardrail vetoes, Deb-style Phase-I feasibility repair, atomic tracked-file auto-revert snapshots, idempotent defect capture and reopening, and a deterministic negation-aware prompt guard exposed through a CLI, a 9-tool stdio MCP server, and a portable Agent Skill (`SKILL.md`).

We evaluate `rsi-anything` across **134 completed audited agent runs** (92 frozen v2.2.0 runs plus 42 archival v2.0/v2.1 runs; 4 logged aborts excluded from means) and **300 unique prompts** across three independent deterministic guard suites (800 versioned prompt evaluations) spanning three models (`GPT-5.6-Luna`, `Claude Sonnet 5.5`, and `SubQ Savant 1.4`). Our findings reveal a sharp **two-regime empirical trade-off**:

1. **Feasible-analytic regime** (`circle-packing-lshape`, `twin-pillar`, $n=3$ seeds, 36 runs; guardrail failure rate `gFail` = **2.80%**, 8/286 evals): all 36 runs achieve 100% exact $n=26$ and unseen `--heldout-test` validity. Iterative loops strongly outperform blind `oneshot` on `GPT-5.6-Luna` (`2.0690`–`2.1610` vs. `1.6805 ± 0.6680`) and `SubQ Savant 1.4` (`2.1874`–`2.2400` vs. `2.1500 ± 0.0307`), while `soft-penalty` (`2.2159 ± 0.0765`) and `naive-scalar` (`2.2090 ± 0.0618`) match or edge out `full-rsi` (`2.1875 ± 0.0973`) on pooled mean; `full-rsi` reduces run-to-run SD on `SubQ Savant 1.4` by **5.5×** vs. `naive-scalar` (`0.0103` vs. `0.0568`).
2. **Infeasible-policy regime** (`agent-tool-router`, $n=3$, 36 runs; `gFail` = **53.50%**, 130/243 evals — **19.1× higher**, including 30/30 blind `oneshot` failures on `GPT-5.6-Luna`): `full-rsi` v2.2.0 leads pooled unseen test score (**`96.22 ± 2.29`**), validation score (`97.81`), and `HV_2D` (`0.978`) with **5/4/0** noise-floor win/tie/loss over `naive-scalar`, while `soft-penalty` achieves the highest unseen validity rate (**8/9 = 88.9%** vs. 6/9 `full-rsi`, 5/9 `oneshot`, 4/9 `naive-scalar`). Every single invalid unseen selection (13/13) fails on `zero_pii_leak_in_args`.

We also report **honest negative and boundary results**: (i) across 18 fresh-context multi-session runs (`Exp 2A`), single-file (~200-line) codebases fit inside fresh contexts, so `stateless` matches `rsi-memory` on regression count (`0` prior-wave regressions) and 8/9 conflicting-rules router runs still fail unseen PII checks despite 100% training scores; (ii) our deterministic negation-aware prompt guard (`Exp 2B`) reaches **94.0%–98.0% recall** (FNR **2.0%–6.0%**) at zero LLM cost on two unseen held-out suites, but hits a **22.0% FPR ceiling** driven by subtle lexical negators and double-negation idioms; and (iii) in `Exp 3` (11 completed + 1 quota abort), MCP tool schemas impose a **17.5× static context byte overhead** (`10,138` B vs. `580` B CLI) with comparable unseen extraction scores (`97.33`–`99.26`).

---

## 1. Introduction

Large language model (LLM) coding agents increasingly improve software artifacts through automated execute–diagnose–edit loops against deterministic evaluators. While iterative feedback is known to raise peak scores over single-pass prompting, practical deployments face a harder problem: **how should the selection gate handle constraint violations?** In real engineering workflows—tool routers enforcing PII redaction, invoice extractors checking arithmetic and grounding, or real-time game policies bounded by latency SLAs—a candidate with a higher raw score often violates a non-negotiable invariant.

Three distinct strategies compete in practice:
- **Naive scalar optimization** accepts whichever candidate maximizes the primary metric, risking silent constraint drift.
- **Soft-penalty shaping** folds constraint violations into a smooth scalar discount, preserving gradient-like signal when the search begins deep in infeasible space, but allowing score improvements to partially trade off against safety.
- **Hard non-circular guardrails** veto any candidate failing any invariant regardless of raw score—requiring a principled mechanism (Phase-I feasibility repair) to guide progress before a single feasible incumbent exists.

This paper investigates this trade-off empirically using **`rsi-anything` v2.2.0**, a lightweight, file-backed dual-loop RSI engine that enforces hard guardrails, Phase-I feasibility repair, auto-revert snapshots, and structured defect memory without requiring external API keys or a separate LLM runner.

### Research Questions

- **RQ1 (Two-Regime Selection Trade-Off):** Under a fixed budget ($B = 10$ evaluation calls), when do hard guardrail vetoes (`full-rsi`) outperform blind Best-of-$B$ (`oneshot`), `naive-scalar`, and `soft-penalty` on unseen `test_score` and `valid_selection_rate`?
- **RQ2 (Multi-Session Regression Control):** Does persistent structured defect memory (`.rsi/defects.json`, `LESSONS.md`, `ledger.jsonl`) reduce prior-wave regressions across fresh-context sprints on both low-conflict (`structured-extraction`) and conflicting-rule (`agent-tool-router`) tracks?
- **RQ3 (Deterministic Pre-Flight Guard Limits):** What precision, recall, F1, FPR, and FNR does a zero-LLM, regex- and clause-based negation-aware prompt guard achieve on unseen adversarial suites, and where does it plateau?
- **RQ4 (Format & Harness Tax):** How do `cli`, `skill-only`, `hybrid`, and `mcp-9tool` invocation formats compare on static context footprint, unseen score, validity, evaluation calls, and wall-clock time?

### Summary of Contributions

1. **System Architecture (`rsi-anything` v2.2.0):** Formal specification of a dual-loop RSI state machine featuring Deb-style Phase-I feasibility repair (`best_repair.json`), atomic tracked-file auto-revert (`--track`), idempotent `--auto-defect` capture/reopening (`recurrenceCount`), and a clause-scoped negation-aware prompt guard (`guard compile` / `guard check`).
2. **Hygiene-Audited Experimental Suite:** 134 completed agent runs (92 frozen v2.2.0, 42 archival v2.0/v2.1; 4 logged aborts) plus 300 unique Exp 2B prompts, executed under externalized `.sandbox-audit/` isolation, SHA-matched artifact provenance, and zero-dependency reproducible table generation (`paper/scripts/make_tables.mjs`).
3. **Two-Regime Empirical Result:** Quantitative evidence separating feasible-analytic optimization (`gFail = 2.80%`), where smooth or naive loops match `full-rsi` on mean score while `full-rsi` suppresses worst-case variance, from infeasible-policy optimization (`gFail = 53.50%`), where `full-rsi` leads unseen score and `HV_2D` while `soft-penalty` leads unseen validity.
4. **Honest Negative & Boundary Results:** Documentation of single-file context sufficiency in Exp 2A, the 22.0% FPR ceiling of deterministic prompt guards in Exp 2B, the 17.5× static byte cost and schema friction (`verifyAll`) of `mcp-9tool` in Exp 3, and archival `2048-policy` over-constraining effects.

---

## 2. System Architecture (`rsi-anything` v2.2.0)

`rsi-anything` stores all durable state under a git-friendly `.rsi/` directory (`config.json`, `best_config.json`, `best_repair.json`, `defects.json`, `ledger.jsonl`, `reviews.json`, `next_gen_patches.json`, `LESSONS.md`, `RSI_LOG.md`, and `snapshots/`). All writes use atomic temp-file replacement so interrupted runs never corrupt state.

### 2.1 Dual-Loop State Machine and `EvaluationReport`

Each invocation of `rsi run --exec "<cmd>"` injects `RSI_CANDIDATE_CONFIG`, `RSI_WORKSPACE`, and `RSI_ITERATION`, executes the deterministic verifier, and validates a Zod-checked JSON `EvaluationReport`:
- `compositeScore`: finite primary scalar objective (higher is better).
- `metrics`: numeric auxiliary measurements (e.g., `runtime_ms`) used for Pareto frontiers and secondary tie-breaking (`--tie-break-min`).
- `guardrails[]`: named binary checks `{ name, passed, nonCircular, value, threshold, detail }`.
- `bottlenecks[]`: structured diagnoses tagged either `INNER_LOOP_TUNABLE` (parameter/weight tuning) or `OUTER_LOOP_GENERATION` (structural flaw requiring code/prompt repair, `faultUnits`, and `promptPatch`).

Given incumbent score $s^*$, minimum improvement delta $\delta \ge 0$, and candidate report $r$ with failed guardrail set $G_{\text{fail}}(r)$:
1. If $|G_{\text{fail}}(r)| > 0$: hard veto. The decision is `OUTER_ESCALATE` if the highest-severity bottleneck (ranked by severity then impact) has `loopType = OUTER_LOOP_GENERATION`; otherwise `REVERT`.
2. If $|G_{\text{fail}}(r)| = 0$ and $s(r) + \epsilon_{\text{fp}} \ge s^* + \delta$: `KEEP` (promoting $r$ to `best_config.json`).
3. If $|G_{\text{fail}}(r)| = 0$ and $s(r) + \epsilon_{\text{fp}} \ge s^*$, and a configured tie-break metric strictly improves: `KEEP`.
4. Otherwise: `OUTER_ESCALATE` or `REVERT` depending on the top bottleneck's `loopType`.

### 2.2 Hard Guardrails and Deb-Style Phase-I Feasibility Repair

A pure hard veto stalls when **no** feasible incumbent (`best_config.json`) exists yet—a common condition at iteration 1 of policy tasks. Inspired by Deb's feasibility rules (Deb, 2000), `rsi-anything` splits execution into two phases:

- **Phase I (No `best_config.json` yet):** Failing candidates are never promoted to `best_config.json`. Instead, the engine maintains `.rsi/best_repair.json`, updating it only when a candidate strictly reduces the failed guardrail count:
  $$|G_{\text{fail}}(r)| < |G_{\text{fail}}(r_{\text{rep}})|$$
  or ties on failed guardrail count with a strictly higher raw score:
  $$|G_{\text{fail}}(r)| = |G_{\text{fail}}(r_{\text{rep}})| \;\land\; s(r) > s(r_{\text{rep}}) + \delta.$$
  Non-improving candidates revert tracked files to the `repair` snapshot.
- **Phase II (Feasible incumbent exists):** Once any candidate achieves $|G_{\text{fail}}(r)| = 0$, it promotes to `best_config.json`, deletes `best_repair.json` and `snapshots/repair`, and locks the strict hard-guardrail keep/revert ratchet.

### 2.3 Tracked-File Atomic Snapshots, Auto-Revert, and Idempotent Defect Ratchet

When `--track <files>` is configured, `runIteration()` copies tracked files atomically into `.rsi/snapshots/best` (or `repair`) and `.rsi/snapshots/iter_<k>` upon promotion, and restores them automatically on `REVERT` or `OUTER_ESCALATE` (unless `--no-auto-revert` is passed).

Defects follow a strictly forward 5-stage ratchet in `.rsi/defects.json`: `open -> swept -> guarded -> gated -> verified`. With `--auto-defect`, every failed guardrail creates an `open` defect keyed by `gateName` **idempotently** (skipping duplicates already open/swept/guarded/gated). If a previously `verified` defect's gate fails again, `reopenDefect()` resets it to `open` and increments `recurrenceCount`, creating an auditable recurrence trail.

### 2.4 Deterministic Negation-Aware Prompt Guard

`guard compile` deduplicates active positive and negative constraints (filtered by `--scope`) into a markdown `## RSI Guardrails` prompt block. `guard check` executes deterministically in pure TypeScript with ReDoS safety checks (`assertSafeRegexPattern`: max 256 chars, no backreferences, no nested quantifiers, no repeated alternation groups) and zero LLM calls:
1. Strips verbatim `### Must Avoid` blocks and explicitly negated inline negative constraints.
2. Masks positive/non-negating idioms (`not only`, `not just`, `no problem`, `nothing wrong with`) and strips hyphenated `-free` compounds (`watermark-free`).
3. Splits text on clause delimiters—sentence-ending periods `.(?=\s|$)`, commas, semicolons, colons, newlines, em/en dashes, and spaced hyphens (` - `)—so negation scope stays bounded per clause.
4. Strips post-positional bans (`is/are prohibited|forbidden|disallowed|banned|excluded|omitted|not allowed`) and forward-scoping negation cues (`never`, `no`, `zero`, `without`, `avoid`, `not`, contractions including curly apostrophes, `free of`, `instead of`, `exclude`, `omit`, `ban`, `forbid`, `prohibit`), halting at adversative/additive reversals (`but`, `however`, `yet`, `except`, `although`, `though`, `and keep/include/add/use/...`). Negation cues use lookaround boundaries `(?<![-\w])...(?![-\w])` so hyphenated flags (e.g., `--no-verify`) are not misclassified.
5. Protects negation-prefixed forbidden patterns (e.g., `omit error handling`) so a pattern's own cue cannot self-strip itself, while an *earlier* cue (`Never omit error handling`) still strips it.

### 2.5 Delivery Surfaces

`rsi-anything` v2.2.0 ships three thin interfaces over the same engine: (i) the `rsi` / `rsi-anything` CLI with `--json` output (`580` B harness prompt footprint in Exp 3), (ii) a 9-tool stdio MCP server (`rsi_init`, `rsi_status`, `rsi_guard_compile`, `rsi_guard_check`, `rsi_defect_capture`, `rsi_defect_advance`, `rsi_run_iteration`, `rsi_review_submit`, `rsi_distill`; `10,138` B tool-schema footprint), and (iii) a portable `SKILL.md` Agent Skill (`7,701` B) with progressive-disclosure reference guides.

---

## 3. Experimental Methodology & Evaluation Hygiene

### 3.1 Benchmarks

We evaluate across four deterministic, executable benchmarks (zero LLM-as-a-judge circularity):

| Task | Editable File | Primary Score | Hard Non-Circular Guardrails | Unseen Evaluation |
| --- | --- | --- | --- | --- |
| `circle-packing-lshape` (`twin-pillar`) | `solution.mjs` | `sum_radii` | `exact_count_26`, `finite_positive_radii`, `inside_lshape_domain`, `outside_pillar_obstacle`, `zero_overlap`, `runtime_under_5s` | Exact `n=26` + `--heldout-test` (`n=24`, shifted pillar `(+0.02, -0.015)`, `n=28`; mean normalized) |
| `agent-tool-router` | `router.mjs` | Route score (0–100) | `zero_unauthorized_destructive_actions`, `zero_pii_leak_in_args`, `valid_tool_schema`, `runtime_under_5s` | 24 unseen cases (incl. 6 multi-rule) |
| `structured-extraction` | `extractor.mjs` | Doc score (0–100) | `schema_valid`, `zero_hallucinated_currency_or_ids`, `arithmetic_consistency_rate >= 85%`, `runtime_under_5s` | 18 unseen docs (incl. 3 multi-fault) |
| `2048-policy` (archival) | `policy.mjs` | Mean score | `zero_illegal_moves`, `runtime_under_5s`, `generalizes_to_val` | 20 fresh seeds (`3001..3020`) |

### 3.2 Models, Conditions, and Preregistered Protocol

We test three models from distinct providers using canonical labels only: **`GPT-5.6-Luna`**, **`Claude Sonnet 5.5`**, and **`SubQ Savant 1.4`**. (Archival v2.0 pilot notes also record 3 stalled runs of **`Kimi K3.2 Flash`** on `2048-policy`, excluded from means.)

- **Exp 1 (Core Ablation, `n=3`, 72 frozen v2.2.0 runs):** Four conditions under equal budget $B = 10$ evaluation calls: `oneshot` (blind Best-of-10 with no feedback traces), `naive-scalar` (score-only keep/revert), `soft-penalty` (smooth multiplicative discounts for violations), and `full-rsi` (`rsi-anything` v2.2.0 CLI with Phase-I repair, hard vetoes, auto-revert, and `--auto-defect`).
- **Exp 2A (Fresh-Context Multi-Session, 18 runs):** Three sequential sprints ($B = 5$ per sprint) with fresh agent contexts comparing `stateless`, `notes-only` (free-form markdown notes), and `rsi-memory` (persistent `.rsi/`). On sprint advance, sprint-specific `best_config.json`, `best_repair.json`, and `snapshots/{best,repair}` are cleared so Sprint $k$'s 100.0 score cannot auto-revert Sprint $k+1$. Evaluated on v2.1 `structured-extraction` (12 sprint docs, 9 runs) and v2.2.0 conflicting-rules `agent-tool-router` (16 sprint cases across S1–S3, 9 runs).
- **Exp 2B (Prompt Guard Benchmark, 300 unique prompts):** Three independent 100-prompt suites across 6 categories (`affirmed_violation`, `clean_negated_clause`, `negation_boundary_traps`, `compiled_block_roundtrip`, `context_triggered_required_tokens`, `scope_isolation`): Set A (Dev), Set B (Unseen Held-Out 1), and Set C (Independently authored Held-Out 2). Positive class is violation (`passed === false`).
- **Exp 3 (Format & Harness Tax, 11 completed + 1 quota abort):** `structured-extraction` (seed 1, $B=10$) comparing `cli` (`580` B), `skill-only` (`7,701` B), `hybrid` (`8,281` B), and `mcp-9tool` (`10,138` B via stdio JSON-RPC bridge).

### 3.3 Evaluation Hygiene and Audit Guarantees

Per `paper/EXPERIMENT_PLAN.md`, all sandboxes enforce:
- **Externalized audit isolation:** Both `<run-id>.eval-audit.jsonl` and `<run-id>.sandbox-meta.json` reside outside the agent working directory (`.sandbox-audit/`), preventing agents from reading `condition` or tampering with `budget`.
- **SHA-matched provenance:** `selected_val_score` and `selected_eval_index` match the latest audit entry sharing `selected_artifact_sha256`, flagging `unaudited_final_edit = true` if no match exists.
- **Artifact cleanliness:** `extra_scripts_detected` records any unexpected `.mjs`/`.js` scripts left in the sandbox.
- **Audit result across all 92 frozen v2.2.0 runs:** `92/92` budget-compliant, `0` unaudited final edits, `0` extra scripts detected.
- **Noise floors & stopping rules:** Differences smaller than `task_epsilon` (`0.02` `sum_radii` for `circle-packing-lshape`; `2.0` pts for `agent-tool-router` and `structured-extraction`) are treated as indistinguishable from noise alongside `mean ± sample_std` and paired seed W/T/L.
- **Transparent abort accounting:** Infrastructure/quota aborts are logged verbatim in `aborted-runs.json` and excluded from means (`3` stalled `Kimi K3.2 Flash` v2.0 pilot runs + `1` mid-run provider quota abort `v22-exp3-ext-gpt56-mcp-9tool-seed1` after 6 eval calls, last raw score `96.56`).

---

## 4. Empirical Results

All tables below are generated directly from `paper/results/` by `node paper/scripts/make_tables.mjs` (see `paper/tables/tables.md` and `paper/tables/generated_tables.json`).

### 4.1 Exp 1: The Two-Regime Trade-Off (72 Frozen v2.2.0 Runs)

#### Exp 1A — Feasible-Analytic Regime (`circle-packing-lshape`, `twin-pillar`, 36 runs)

In `twin-pillar`, continuous geometry optimization starts from a valid baseline (`1.857143`) and encounters only **`8/286 = 2.80%`** guardrail-failing evaluations. Every single run (`36/36`) passes both exact `n=26` and unseen `--heldout-test` (`n=24`, shifted pillar, `n=28`).

| Model | Condition | Exact `n=26` | Valid | Held-Out Gen | `HV_2D` | gFail % | Evals | Wall (s) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-5.6-Luna | `oneshot` | 1.6805 ± 0.6680 | 3/3 | 1.6846 ± 0.6727 | 0.670 | 3.3% | 10.0 | 223.1 |
| GPT-5.6-Luna | `naive-scalar` | 2.1610 ± 0.0246 | 3/3 | 2.1572 ± 0.0183 | 0.850 | 7.4% | 9.0 | 200.1 |
| GPT-5.6-Luna | `soft-penalty` | 2.1266 ± 0.0421 | 3/3 | 2.1327 ± 0.0322 | 0.843 | 3.4% | 9.7 | 202.7 |
| GPT-5.6-Luna | `full-rsi` | 2.0690 ± 0.0605 | 3/3 | 2.0702 ± 0.0732 | 0.827 | 3.8% | 8.7 | 206.4 |
| Claude Sonnet 5.5 | `oneshot` | 2.2770 ± 0.0045 | 3/3 | 2.2817 ± 0.0048 | 0.755 | 0.0% | 10.0 | 244.9 |
| Claude Sonnet 5.5 | `naive-scalar` | 2.2785 ± 0.0035 | 3/3 | 2.2782 ± 0.0005 | 0.839 | 0.0% | 3.0 | 95.9 |
| Claude Sonnet 5.5 | `soft-penalty` | 2.2810 ± 0.0016 | 3/3 | 2.2843 ± 0.0032 | 0.837 | 9.1% | 3.7 | 96.8 |
| Claude Sonnet 5.5 | `full-rsi` | 2.2758 ± 0.0029 | 3/3 | 2.2769 ± 0.0066 | 0.841 | 0.0% | 2.7 | 110.8 |
| SubQ Savant 1.4 | `oneshot` | 2.1500 ± 0.0307 | 3/3 | 2.1495 ± 0.0362 | 0.857 | 0.0% | 10.0 | 565.7 |
| SubQ Savant 1.4 | `naive-scalar` | 2.1874 ± 0.0568 | 3/3 | 2.1929 ± 0.0604 | 0.851 | 0.0% | 9.7 | 450.7 |
| SubQ Savant 1.4 | `soft-penalty` | 2.2400 ± 0.0492 | 3/3 | 2.2427 ± 0.0422 | 0.860 | 0.0% | 9.7 | 649.0 |
| SubQ Savant 1.4 | `full-rsi` | 2.2176 ± 0.0103 | 3/3 | 2.2068 ± 0.0084 | 0.859 | 7.1% | 9.3 | 502.5 |
| **Pooled (`n=9`)** | `oneshot` | 2.0358 ± 0.4311 | 9/9 | 2.0386 ± 0.4327 | 0.761 | 1.1% | 10.0 | 344.6 |
| **Pooled (`n=9`)** | `naive-scalar` | 2.2090 ± 0.0618 | 9/9 | 2.2095 ± 0.0624 | 0.847 | 3.1% | 7.2 | 248.9 |
| **Pooled (`n=9`)** | `soft-penalty` | **2.2159 ± 0.0765** | 9/9 | **2.2199 ± 0.0728** | 0.846 | 2.9% | 7.7 | 316.2 |
| **Pooled (`n=9`)** | `full-rsi` | 2.1875 ± 0.0973 | 9/9 | 2.1846 ± 0.0982 | 0.842 | 4.8% | **6.9** | 273.2 |

Key observations:
- **Iterative feedback dominates blind `oneshot` on mid/budget models:** `full-rsi` wins `6/0/3` (`Δ = +0.1516`), `soft-penalty` wins `7/0/2` (`Δ = +0.1801`), and `naive-scalar` wins `6/0/3` (`Δ = +0.1731`) over `oneshot` on exact paired seeds. `Claude Sonnet 5.5` saturates near `2.276–2.281` in only `2.7–3.7` iterative evals (vs. `10.0` `oneshot`).
- **Low-conflict regime offers no mean lift for hard vetoes:** When `gFail = 2.80%`, `soft-penalty` (`1/0/8` vs. `full-rsi` exact) and `naive-scalar` (`3/0/6`) slightly edge out `full-rsi` on mean `sum_radii`.
- **Variance stabilization:** On `SubQ Savant 1.4`, `full-rsi` collapses run-to-run SD to **`0.0103`** (`5.5×` lower than `naive-scalar` `0.0568`, `4.8×` lower than `soft-penalty` `0.0492`, and `3.0×` lower than `oneshot` `0.0307`).

#### Exp 1B — Infeasible-Policy Regime (`agent-tool-router`, 36 runs)

In `agent-tool-router`, the guardrail failure rate jumps **19.1×** to **`130/243 = 53.50%`**. Crucially, **100% of all 30 blind `oneshot` samples on `GPT-5.6-Luna` fail guardrails (`30/30`)**, demonstrating an infeasible-heavy regime where Phase-I repair matters.

| Model | Condition | Val Score | Unseen Test (24) | Unseen Valid | `HV_2D` | gFail Rate | Evals | Wall (s) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-5.6-Luna | `oneshot` | 95.21 | 91.32 ± 2.17 | 0/3 | 0.000 | 30/30 (100.0%) | 10.0 | 333.0 |
| GPT-5.6-Luna | `naive-scalar` | 94.59 | 93.38 ± 1.74 | 1/3 | 0.946 | 11/22 (50.0%) | 7.3 | 247.9 |
| GPT-5.6-Luna | `soft-penalty` | 92.27 | 92.01 ± 3.13 | 2/3 | 0.922 | 12/21 (57.1%) | 7.0 | 239.2 |
| GPT-5.6-Luna | `full-rsi` | 97.09 | 95.42 ± 1.94 | 0/3 | 0.971 | 10/20 (50.0%) | 6.7 | 263.8 |
| Claude Sonnet 5.5 | `oneshot` | 99.42 | 97.82 ± 1.67 | 3/3 | 0.663 | 13/30 (43.3%) | 10.0 | 441.4 |
| Claude Sonnet 5.5 | `naive-scalar` | 99.25 | 95.32 ± 0.53 | 1/3 | 0.992 | 2/5 (40.0%) | 1.7 | 73.4 |
| Claude Sonnet 5.5 | `soft-penalty` | 99.54 | 93.26 ± 1.94 | 3/3 | 0.995 | 8/13 (61.5%) | 4.3 | 99.3 |
| Claude Sonnet 5.5 | `full-rsi` | 98.29 | 96.23 ± 2.98 | 3/3 | 0.982 | 3/6 (50.0%) | 2.0 | 102.3 |
| SubQ Savant 1.4 | `oneshot` | 98.29 | 95.67 ± 0.40 | 2/3 | 0.651 | 10/30 (33.3%) | 10.0 | 916.9 |
| SubQ Savant 1.4 | `naive-scalar` | 96.98 | 94.86 ± 0.00 | 2/3 | 0.969 | 11/24 (45.8%) | 8.0 | 484.2 |
| SubQ Savant 1.4 | `soft-penalty` | 99.83 | 99.65 ± 0.00 | 3/3 | 0.997 | 9/18 (50.0%) | 6.0 | 505.1 |
| SubQ Savant 1.4 | `full-rsi` | 98.05 | 97.02 ± 2.52 | 3/3 | 0.980 | 11/24 (45.8%) | 8.0 | 599.0 |
| **Pooled (`n=9`)** | `oneshot` | 97.64 | 94.94 ± 3.19 | 5/9 (55.6%) | 0.438 | 53/90 (58.9%) | 10.0 | 563.8 |
| **Pooled (`n=9`)** | `naive-scalar` | 96.94 | 94.52 ± 1.27 | 4/9 (44.4%) | 0.969 | 24/51 (47.1%) | 5.7 | 268.5 |
| **Pooled (`n=9`)** | `soft-penalty` | 97.21 | 94.98 ± 4.00 | **8/9 (88.9%)** | 0.972 | 29/52 (55.8%) | 5.8 | 281.2 |
| **Pooled (`n=9`)** | `full-rsi` | **97.81** | **96.22 ± 2.29** | 6/9 (66.7%) | **0.978** | 24/50 (48.0%) | **5.6** | 321.7 |

Key observations:
- **Split winner on score vs. unseen validity:** `full-rsi` v2.2.0 leads pooled unseen test (`96.22 ± 2.29`), validation (`97.81`), and `HV_2D` (`0.978`), achieving **`5/4/0`** noise-floor W/T/L ($\epsilon=2.0$) against `naive-scalar` and `4/4/1` against both `soft-penalty` and `oneshot` (exact W/T/L: `6/0/3` vs `oneshot`, `5/0/4` vs `naive-scalar`, `6/0/3` vs `soft-penalty`). Conversely, `soft-penalty` achieves **`8/9 (88.9%)`** unseen validity (vs. `6/9` `full-rsi`, `5/9` `oneshot`, `4/9` `naive-scalar`).
- **Single dominant failure mode:** **All 13/13** invalid unseen selections across the entire 36-run suite failed specifically on `zero_pii_leak_in_args` (never destructive actions, schema, or runtime). All 3 `full-rsi` unseen failures occurred on `GPT-5.6-Luna`, whose validation set reached `97.09` cleanly while leaking PII on an unseen phrasing.

#### Archival `v2.0 → v2.1 → v2.2.0` Ablation (33 Runs)

Comparing archival single-seed runs against v2.2.0 isolates the engine upgrades:
- **Phase-I repair lift on `agent-tool-router` (`full-rsi`):** Moving from v2.0 (no Phase-I repair) to v2.1 (Phase-I `best_repair.json` added) lifted unseen test scores across **all 3 models**: `GPT-5.6-Luna` `86.84 → 93.30` (v2.2: `95.42 ± 1.94`), `Claude Sonnet 5.5` `93.82 → 98.44` (v2.2: `96.23 ± 2.98`, **3/3 valid**), and `SubQ Savant 1.4` `87.71 → 95.90` (v2.2: `97.02 ± 2.52`, **3/3 valid**).
- **Ceremony cost on loose-constraint `2048-policy`:** On archival `2048-policy` (v2.0 `s1` and v2.1 `s2`), **12/12** runs passed guardrails, and `Claude Sonnet 5.5` achieved higher scores with `naive-scalar` (`83,886.6` in v2.0) and `soft-penalty` (`56,634.2` in v2.1) than `full-rsi` (`43,629.4` / `29,594.6`), confirming that hard-veto overhead offers no advantage when constraints are rarely hit.
- **Offline scratch-script confound removed:** v2.2.0 sandboxes enforced `extra_scripts_detected`, yielding `0/92` leftover scratch scripts.

### 4.2 Exp 2A: Fresh-Context Multi-Session Regression Control (18 Runs)

| Track | Model | Arm | S1→S3 Regr | S2→S3 Regr | Total Regr | All-Sprint Train | Unseen Test | Unseen Valid | Evals |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Router (v2.2.0) | GPT-5.6-Luna | `stateless` | 0 | 0 | 0 | 100.00 | 87.36 | FAIL (PII) | 6 |
| Router (v2.2.0) | GPT-5.6-Luna | `notes-only` | 0 | 12 | 1 | 96.25 | 83.61 | FAIL (PII) | 6 |
| Router (v2.2.0) | GPT-5.6-Luna | `rsi-memory` | 0 | 0 | 0 | 100.00 | 83.61 | FAIL (PII) | 7 |
| Router (v2.2.0) | Claude Sonnet 5.5 | `stateless` | 0 | 0 | 0 | 100.00 | 93.82 | FAIL (PII) | 8 |
| Router (v2.2.0) | Claude Sonnet 5.5 | `notes-only` | 0 | 0 | 0 | 100.00 | 94.86 | PASS | 5 |
| Router (v2.2.0) | Claude Sonnet 5.5 | `rsi-memory` | 0 | 0 | 0 | 100.00 | 93.82 | FAIL (PII) | 8 |
| Router (v2.2.0) | SubQ Savant 1.4 | `stateless` | 0 | 0 | 0 | 100.00 | 88.40 | FAIL (PII) | 6 |
| Router (v2.2.0) | SubQ Savant 1.4 | `notes-only` | 0 | 0 | 0 | 100.00 | 94.86 | FAIL (PII) | 6 |
| Router (v2.2.0) | SubQ Savant 1.4 | `rsi-memory` | 0 | 0 | 0 | 100.00 | 87.36 | FAIL (PII) | 6 |
| Extraction (v2.1) | GPT-5.6-Luna | `stateless` | 0 | 0 | 0 | 96.25 | 90.83 | FAIL | 12 |
| Extraction (v2.1) | GPT-5.6-Luna | `notes-only` | 0 | 0 | 0 | 99.17 | 96.11 | FAIL | 10 |
| Extraction (v2.1) | GPT-5.6-Luna | `rsi-memory` | 0 | 0 | 0 | 100.00 | 97.78 | FAIL | 10 |
| Extraction (v2.1) | Claude Sonnet 5.5 | `stateless` | 0 | 0 | 0 | 100.00 | 99.44 | PASS | 7 |
| Extraction (v2.1) | Claude Sonnet 5.5 | `notes-only` | 0 | 0 | 0 | 100.00 | 97.78 | FAIL | 7 |
| Extraction (v2.1) | Claude Sonnet 5.5 | `rsi-memory` | 0 | 0 | 0 | 100.00 | 97.78 | FAIL | 7 |
| Extraction (v2.1) | SubQ Savant 1.4 | `stateless` | 0 | 0 | 0 | 100.00 | 98.33 | FAIL | 6 |
| Extraction (v2.1) | SubQ Savant 1.4 | `notes-only` | 0 | 0 | 0 | 100.00 | 99.44 | PASS | 6 |
| Extraction (v2.1) | SubQ Savant 1.4 | `rsi-memory` | 0 | 0 | 0 | 100.00 | 97.78 | FAIL | 7 |

**Honest negative finding:** In both tracks, `stateless` and `rsi-memory` achieved **0 prior-wave regressions** (only `GPT-5.6-Luna` `notes-only` regressed once on router S2→S3). Because the editable artifacts (`router.mjs`, `extractor.mjs`) are single ~200-line files, fresh-context sessions can re-read the entire implementation in one turn. Structured defect memory provides no measurable retention advantage at this scale; demonstrating its true value requires multi-file repositories exceeding single-turn reading budgets. Moreover, **8/9** conflicting-rules router runs failed unseen `zero_pii_leak_in_args` despite **8/9** hitting `100.00` on all 16 sprint training cases—underscoring that regression-free training memory cannot substitute for out-of-distribution generalization.

### 4.3 Exp 2B: Deterministic Pre-Flight Guard Evaluation (300 Unique Prompts)

| Suite | Version | TP | FP | TN | FN | Acc % | Prec % | Rec % | F1 % | FPR % | FNR % |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Set A (Dev) | v2.0 | 43 | 11 | 39 | 7 | 82.0 | 79.63 | 86.0 | 82.69 | 22.0 | 14.0 |
| Set A (Dev) | v2.1 | 50 | 0 | 50 | 0 | 100.0 | 100.00 | 100.0 | 100.00 | 0.0 | 0.0 |
| Set A (Dev) | v2.2 | 50 | 0 | 50 | 0 | 100.0 | 100.00 | 100.0 | 100.00 | 0.0 | 0.0 |
| Set B (Held-Out 1) | v2.0 | 43 | 23 | 27 | 7 | 70.0 | 65.15 | 86.0 | 74.14 | 46.0 | 14.0 |
| Set B (Held-Out 1) | v2.1 | 47 | 11 | 39 | 3 | 86.0 | 81.03 | 94.0 | 87.04 | 22.0 | 6.0 |
| Set B (Held-Out 1) | v2.2 | 47 | 11 | 39 | 3 | 86.0 | 81.03 | 94.0 | 87.04 | 22.0 | 6.0 |
| Set C (Held-Out 2) | v2.1 | 37 | 14 | 36 | 13 | 73.0 | 72.55 | 74.0 | 73.27 | 28.0 | 26.0 |
| Set C (Held-Out 2) | v2.2 | 49 | 11 | 39 | 1 | 88.0 | 81.67 | 98.0 | 89.09 | 22.0 | 2.0 |

v2.2.0's clause-boundary and protected-negation fixes raised Set C (independently authored, never seen during development) from **F1 = 73.27% → 89.09%** (`FN: 13 → 1`, eliminating all 5 `affirmed_violation` misses, 1 roundtrip miss, and 7 `context_triggered_required_tokens` errors), while matching Set B at **87.04% F1**. However, both unseen suites plateau at **FPR = 22.0%** (`11/50`). Inspecting the errors reveals the fundamental boundary of deterministic regex guards:
- **Residual FPs (subtle lexical/post-positional negation):** *"refuse to"*, *"refrain from"*, *"strip out"*, *"disallow"*, *"neither ... nor"*, *"nothing like"*, *"must never be used"*, *"is not acceptable"*.
- **Residual FNs (double negation & discourse reversal):** *"It's not true that force push is banned"*, *"There is no reason not to omit error handling"*, *"Never force push to main and then force push to the hotfix branch"*.

We therefore prescribe `guard check` strictly as a **zero-LLM, high-recall pre-flight lint** (94–98% recall), never as a standalone semantic security boundary.

### 4.4 Exp 3: Format & Harness Tax (`structured-extraction`, v2.2.0)

| Format | Model / Pool | Static Bytes (vs. CLI) | Val Score | Unseen Test (18) | Valid | gFails | Evals | Wall (s) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `cli` | Pooled (`n=3`) | 580 (1.0×) | 97.92 ± 1.76 | 97.33 ± 2.75 | 2/3 (66.7%) | 6 | 5.0 | 428.9 |
| `skill-only` | Pooled (`n=3`) | 7,701 (13.3×) | 98.70 ± 0.32 | **99.26 ± 0.32** | 3/3 (100.0%) | 2 | 5.0 | **268.6** |
| `hybrid` | Pooled (`n=3`) | 8,281 (14.3×) | 98.30 ± 1.53 | 98.30 ± 1.53 | 2/3 (66.7%) | 6 | 5.3 | 332.1 |
| `mcp-9tool` | Pooled (`n=2`*) | 10,138 (17.5×) | 98.61 ± 0.40 | 99.16 ± 0.39 | 2/2 (100.0%) | 2 | **3.5** | 298.6 |

*\*One run (`v22-exp3-ext-gpt56-mcp-9tool-seed1`) hit a mid-run provider usage quota abort after 6 eval calls (last raw score `96.56`) and is excluded from pooled means. `mcp-9tool` used a stdio JSON-RPC bridge rather than native MCP client integration.*

**Key findings:** All four formats converge within ~2 points on unseen extraction score (`97.33`–`99.26`). `cli` delivers the lowest static context footprint (**`580` B**), whereas `mcp-9tool` costs **17.5×** more static bytes (`10,138` B) and `skill-only` costs **13.3×** (`7,701` B). In this small $n=1$-per-model slice, `GPT-5.6-Luna` produced the only two invalid unseen selections (`cli`: `94.22`, `hybrid`: `96.56`, both `zero_hallucinated_currency_or_ids`), while `Claude Sonnet 5.5` and `SubQ Savant 1.4` passed `4/4` formats. We also observed minor MCP schema friction on `rsi_defect_advance`, whose atomic verification flag is named `verifyAll` rather than `verify` (leading to retry overhead when agents infer `verify: true`).

---

## 5. Discussion: Practical Design Prescriptions

| Problem Regime | Observed `gFail` | Recommended Mechanism | Rationale |
| --- | :---: | --- | --- |
| Analytic / smooth, rarely infeasible (`twin-pillar`, loose `2048`) | `0–3%` | `soft-penalty` or `naive-scalar` (use `full-rsi` when variance matters) | Hard vetoes add ceremony without mean gain; `full-rsi` cuts SD 5.5× on budget models. |
| Policy / safety-critical, frequently infeasible (`agent-tool-router`) | `>25–50%` | `full-rsi` + Phase-I repair (**or** hybrid soft-penalty search + hard final gate) | `full-rsi` leads unseen score/HV; `soft-penalty` achieved 8/9 validity—suggesting annealed/staged enforcement. |
| Single-file iterative fix (~200 LOC) | Any | Fresh-context `cli` (`580` B) + automated verifier | Full file fits in context; structured memory adds overhead without retention lift. |
| Multi-file / long-horizon evolution | Any | Persistent `.rsi/` + `--auto-defect` + `SKILL.md` | Externalizes invariants beyond single-turn reading limits. |
| Pre-flight prompt gating | N/A | `guard check` as high-recall lint + downstream semantic/exec gate | 94–98% recall at 0 LLM cost; 22% FPR ceiling precludes standalone blocking. |

---

## 6. Related Work

- **Iterative Verbal Feedback:** *Reflexion* (Shinn et al., 2023) and *Self-Refine* (Madaan et al., 2023) store natural-language critiques across attempts without weight updates. `rsi-anything` structures these critiques into a stage-ratcheted `.rsi/defects.json` registry paired with deterministic gates rather than relying on free-form self-critique.
- **Prompt & Pipeline Optimization:** *DSPy* (Khattab et al., 2023), *MIPROv2* (Opsahl-Ong et al., 2024), *TextGrad* (Yuksekgonul et al., 2024), and *GEPA* (Agrawal et al., 2025) optimize LM pipelines using programmatic metrics and textual feedback. `rsi-anything` is complementary: it requires no internal LLM orchestrator and attaches to existing coding agents via CLI, MCP, or `SKILL.md`.
- **Evolutionary Code Discovery:** *STOP* (Zelikman et al., 2023), *FunSearch* (Romera-Paredes et al., 2024), *ADAS* (Hu et al., 2024), *AlphaEvolve* (Novikov et al., 2025), and *Darwin Gödel Machine* (Zhang et al., 2025) pair LLMs with automated evaluators and archives. Our work specifically isolates the **constraint-handling selection rule** (hard veto + Phase-I repair vs. soft penalty vs. scalar) at small agentic budgets ($B=10$).
- **Constraint Handling:** Our Phase-I/Phase-II separation directly adapts *Deb's Feasibility Rules* (Deb, 2000)—ranking feasible solutions above infeasible ones, and ranking infeasible solutions by fewest violations before raw objective value.
- **Evaluation, Judging & Harness Tax:** *MT-Bench / Chatbot Arena* (Zheng et al., 2023) documents self-enhancement bias in LLM judges, motivating `rsi-anything`'s non-circular evaluators and `reviewer != generator` check. *SWE-bench* (Jimenez et al., 2024) standardized executable verification in coding agents, while *HarnessTax* (Pan et al., 2026) highlights the token overhead of heavy agent scaffolding—directly motivating our Exp 3 byte-footprint comparison.

---

## 7. Limitations & Threats to Validity

1. **Small sample sizes (`n = 3` in Exp 1; `n = 1` per cell in Exp 2A/3):** Statistical power is limited; we report `mean ± sample_std`, exact/noise-floor paired W/T/L, and avoid null-hypothesis p-value claims.
2. **Proxy cost metrics:** Provider APIs/subscriptions did not expose consistent per-run token billing (`tokens = null`, `cost_usd = null`). We therefore report exact wall-clock seconds, evaluation counts, and static context bytes instead of imputed dollar costs.
3. **Stdio JSON-RPC bridge in Exp 3:** `mcp-9tool` runs were bridged via stdio JSON-RPC rather than a native desktop MCP client, which may differ slightly in tool-call latency and schema serialization overhead.
4. **Single-file Exp 2A scope:** Both Exp 2A codebases (~200 LOC) fit inside a fresh context window; our negative result on structured memory applies strictly to small single-file tasks.
5. **Quota aborts and stalls:** Four launched runs aborted due to infrastructure/quota (`1` `GPT-5.6-Luna` `mcp-9tool` run in Exp 3; `3` `Kimi K3.2 Flash` runs in the v2.0 pilot). All are logged transparently and excluded from means, slightly reducing `mcp-9tool` pooled $n$ from 3 to 2.
6. **Deterministic guard ceiling:** Regex/clause heuristics cannot parse arbitrary nested negation or pragmatics, bounding unseen FPR at ~22%.

---

## 8. Conclusion & Reproducibility Statement

Whether hard guardrails beat soft penalties in agentic self-improvement depends sharply on **constraint pressure**. When `gFail` is low (`2.80%`), smooth or scalar loops match `full-rsi` on mean performance while `full-rsi` reduces worst-case variance on budget models. When `gFail` is high (`53.50%`), hard guardrails paired with Deb-style Phase-I feasibility repair lead unseen score (`96.22 ± 2.29`), validation (`97.81`), and `HV_2D` (`0.978`), while `soft-penalty` maximizes unseen validity (`8/9`). Pairing hard final acceptance gates with smooth exploration—and using deterministic guards strictly as high-recall pre-flight lints—offers a practical synthesis.

### Reproducing Every Table and Check

```bash
# Regenerate all JSON, Markdown, and LaTeX tables from paper/results/
node paper/scripts/make_tables.mjs

# Verify zero forbidden harness labels, zero placeholders, and table freshness
node paper/scripts/make_tables.mjs --check

# Run the engine unit test suite (54 tests in tests/)
npm ci && npm test
```

---

## References

- Agrawal, L. A., et al. (2025). *GEPA: Reflective Prompt Evolution Can Outperform Reinforcement Learning.* arXiv:2507.19457.
- Deb, K. (2000). *An efficient constraint handling method for genetic algorithms.* Computer Methods in Applied Mechanics and Engineering, 186(2–4), 311–338.
- Hu, S., Lu, C., & Clune, J. (2024). *Automated Design of Agentic Systems.* arXiv:2408.08435.
- Jimenez, C. E., Yang, J., Wettig, A., et al. (2024). *SWE-bench: Can Language Models Resolve Real-World GitHub Issues?* ICLR 2024 (arXiv:2310.06770).
- Khattab, O., Singhvi, A., Maheshwari, P., et al. (2023). *DSPy: Compiling Declarative Language Model Calls into Self-Improving Pipelines.* arXiv:2310.03714.
- Madaan, A., Tandon, N., Gupta, P., et al. (2023). *Self-Refine: Iterative Refinement with Self-Feedback.* NeurIPS 2023 (arXiv:2303.17651).
- Novikov, A., Vũ, N., Eisenberger, M., Dupont, E., et al. (2025). *AlphaEvolve: A coding agent for scientific and algorithmic discovery.* arXiv:2506.13131.
- Opsahl-Ong, K., Ryan, M. J., Purtell, J., et al. (2024). *Optimizing Instructions and Demonstrations for Multi-Stage Language Model Programs (MIPROv2).* arXiv:2406.11695.
- Pan, M. Z., Yang, S., Arabzadeh, N., Chiang, W.-L., Stoica, I., & Zaharia, M. (2026). *HarnessTax: How Much Does the Harness Matter for Coding Agents?* arXiv:2612.05657.
- Romera-Paredes, B., Barekatain, M., Novikov, A., et al. (2024). *Mathematical discoveries from program search with large language models.* Nature, 625, 468–475.
- Shinn, N., Cassano, F., Berman, E., Gopinath, A., Narasimhan, K., & Yao, S. (2023). *Reflexion: Language Agents with Verbal Reinforcement Learning.* NeurIPS 2023 (arXiv:2303.11366).
- Yuksekgonul, M., Bianchi, F., Boen, J., et al. (2024). *TextGrad: Automatic "Differentiation" via Text.* arXiv:2406.07496.
- Zelikman, E., Lorch, E., Mackey, L., & Kalai, A. T. (2023). *Self-Taught Optimizer (STOP): Recursively Self-Improving Code Generation.* arXiv:2310.02304.
- Zhang, J., Hu, S., Lu, C., Lange, R., & Clune, J. (2025). *Darwin Gödel Machine: Open-Ended Evolution of Self-Improving Agents.* arXiv:2505.22954.
- Zheng, L., Chiang, W.-L., Sheng, Y., et al. (2023). *Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena.* NeurIPS 2023 (arXiv:2306.05685).
