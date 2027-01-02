# Constrained Agentic Self-Improvement Under Tight Budgets ($B = 10$): Guardrail Regimes, Micro-Island Crossover, and Polarity Inversion in Pre-Flight Critics

**Author:** Rogers S. de Cristo  
**Artifact:** `rsi-anything` v0.3.0 (`https://github.com/rogerscristo/rsi-anything`)  
**Date:** January 2027

---

## Abstract

When large language model (LLM) coding agents optimize software artifacts under non-negotiable invariants and interactive developer budgets ($B = 10$ evaluations), naive constraint enforcement exhibits distinct, quantifiable failure modes. Rather than introducing an ungrounded general-purpose framework, we employ **`rsi-anything` v0.3.0**—a self-contained, file-backed dual-loop state machine requiring no embedded API keys—to isolate and characterize three principal empirical findings across **146 completed audited agent runs** (92 frozen `v0.2.0`-era baselines archived under tag `v2.2.0-paper`, 12 new `v0.3.0` `evo-rsi` runs, and 42 archival v2.0/v2.1 runs; 4 logged aborts excluded from summary statistics) and **400 deterministic prompt-guard cases** (Sets A–C: 300 unique `(prompt, scope)` cases and 297 distinct strings; blind Set D: 100 newly locked cases) spanning `GPT-5.6-Luna`, `Claude Sonnet 5.5`, and `SubQ Savant 1.4`, together with local `Qwen 2.5 3B` and `Qwen 2.5 7B` critics:

1. **Meta-Rule Polarity Inversion and Scale Conservatism in Small-LLM Guard Cascades (400 prompts, 300 unseen across Sets B/C and blind Set D):** Sub-millisecond deterministic clause-scoped rules attain `96.0%` unseen recall (`0.05 ms/prompt`) but plateau at a `23.33%` unseen false-positive rate (FPR; `35/150`; `87.54%` F1). Appending a local `Qwen 2.5 3B` Stage-2 judge under naive `violates` framing against dynamically compiled negative engineering rules (*"Never do X"*) **degrades F1 below zero-inference-cost lexical matching** (`87.54% → 82.32%` unseen; Set B `87.04% → 79.59%`, Set D `86.49% → 81.13%`). Replacing the negative meta-rule with **asymmetric rule routing** (retaining `missing_required` deterministically), **single-polarity affirmative target stance classification** (`ADVOCATES` vs. `PROHIBITS_OR_REJECTS`), and **compiled-block stripping parity** achieves **`0.00%` unseen FPR (`0/150` unseen, `0/200` total; `100.00%` precision)** and increases unseen F1 to **`92.47%`** (`+4.93` percentage points over lexical matching; `+7.13` percentage points on blind Set D to `93.62%`). Replication on `Qwen 2.5 7B` reproduces **`0.00%` FPR across all 400 prompts (`0/400` combined clean evaluations across 3B+7B)** and improves Dev Set A (`96.91% → 97.96%`), **yet exhibits non-monotonic scale conservatism** on unseen suites (recall `86.00% → 78.00%`, F1 `92.47% → 87.64%` at **`1.94×` unseen latency**), rendering `Qwen 2.5 3B` strictly Pareto-dominant. Because `triggered` mode evaluates only Stage-1 positives, unseen false-negative rate (FNR) increases from `4.00% → 14.00%` (`3B`) and `22.00%` (`7B`), transforming a high-recall lexical screen into a zero-false-positive pre-execution filter.
2. **Two-Regime Constrained Selection and Continuous Phase-I Repair (72 core and 33 archival selection runs):** In the feasible-analytic regime (`circle-packing-lshape` `twin-pillar`, core `gFail = 2.8%`, `8/286`), all 36 core runs satisfy exact and held-out constraints; pooled iterative means remain indistinguishable within noise, whereas `full-rsi` reduces standard deviation on `SubQ Savant 1.4` by a factor of **`4.8×–5.5×`**. In the infeasible-policy regime (`agent-tool-router`, core `gFail = 53.5%`, `130/243`, including `30/30` blind `oneshot` failures on `GPT-5.6-Luna`), Deb-style Phase-I repair (`best_repair.json`; extended in `v0.3.0` with continuous `violationMagnitude` `REPAIR_KEEP`) resolves infeasibility stalls across engine generations, yet pooled core test-score margins (`+1.24` to `+1.70` points) remain within the `2.0`-point noise floor while per-model scores and out-of-distribution (OOD) validity diverge: `full-rsi` outperforms all baselines above noise on `GPT-5.6-Luna` (`0/3` unseen valid) and outperforms `soft-penalty` on `Claude Sonnet 5.5` (`+2.96` points), whereas `soft-penalty` outperforms `full-rsi` on `SubQ Savant 1.4` (`+2.63` points) and achieves the highest pooled unseen validity (**`8/9 = 88.9%`** vs. `6/9`).
3. **Micro-Budget (`B = 10`) Three-Island Quality-Diversity Evolution (`evo-rsi`, 12 runs):** Attaching a minimal-dependency passive three-island state machine (`15×` below *ShinkaEvolve*'s $B = 150$, $\sim 400\times$ below *AlphaEvolve*) attains **`12/12` valid unseen selections**, **the highest `HV_2D` on `3/4` matched cells**, **the highest unseen test score (`97.92 ± 0.60`)** on `agent-tool-router` with `Claude Sonnet 5.5`, and a **`+0.0331` held-out generalization improvement** (`2.2399` vs. `2.2068`; exact `n=26` `+0.0209`) on `twin-pillar` with `SubQ Savant 1.4`—while documenting **ceiling-plateau `minImprovementDelta` crossover rejection** and budget dilution on `agent-tool-router` with `SubQ Savant 1.4` (`94.07 ± 1.36` vs. `97.02 ± 2.52` for `full-rsi`).

Finally, a concise **Deployment Boundaries and Negative Results** section summarizes Experiment 2A (single-file ~200-LOC memory sufficiency, `0` regressions in both `stateless` and `rsi-memory`, `8/9` unseen PII failures despite `100%` sprint scores) and Experiment 3 (CLI vs. `SKILL.md` vs. MCP static byte footprint, including `v0.3.0`'s compacted **`6,112 B`** nine-tool MCP schema, a `39.7%` reduction from `10,138 B`).

---

## 1. Introduction

Autonomous coding agents increasingly refine algorithms, parsers, and policy code through automated execute–diagnose–edit loops guided by deterministic evaluators. While large-budget evolutionary program search—*FunSearch* ($\sim 10^6$ evaluations; Romera-Paredes et al., 2024), *AlphaEvolve* ($\sim 4{,}000+$ evaluations; Novikov et al., 2025), and *ShinkaEvolve* ($B = 150$ evaluations; Lange et al., 2025)—achieves strong peak performance, interactive developer workflows operate under substantially tighter budgets ($B \approx 10$ evaluations) and frequently originate from **infeasible** policy baselines in which safety invariants are violated outright.

Individual building blocks—Deb's (2000) feasibility rules, regex-to-LLM cascades, MAP-Elites islands, and CLI-versus-MCP schema audits—have been extensively investigated in prior work (2023–2026). Rather than introducing an ungrounded general-purpose framework, this paper employs **`rsi-anything` v0.3.0** as a controlled, minimal-dependency experimental harness to isolate **three principal empirical findings and regime boundaries** under stringent budgets ($B = 10$):

1. **Meta-rule polarity inversion and scale conservatism in pre-flight critics (Experiments 2B and 2B-v3):** Pre-flight prompt guards enforce dynamically compiled engineering rules (*"Never force push to main"*) rather than fixed harm taxonomies (*Llama Guard*, *WildGuard*, *ShieldGemma*). Querying a local `Qwen 2.5 3B` model on whether a prompt `violates` a negated rule induces double-negation entailment failures (*"refrain from X"* vs. *"Never do X"*), reducing unseen F1 **below** zero-inference-cost lexical matching (`87.54% → 82.32%`). We eliminate this failure mode via asymmetric rule routing, single-polarity affirmative target-stance decomposition, and compiled-block stripping parity—attaining **`0.00%` unseen FPR** across both `3B` and `7B` models—and identify **non-monotonic scale conservatism**, wherein `7B` underperforms `3B` on unseen F1 (`87.64%` vs. `92.47%`) at `1.94×` latency.
2. **Two-regime guardrail crossover and Phase-I repair (Experiments 1A/1B and archival suites):** Under strict three-split hygiene (`train` traces, blind scalar `val`, untouched `test`), we contrast feasible-analytic (`gFail = 2.8%`) and infeasible-policy (`gFail = 53.5%`) regimes, quantifying when continuous Phase-I repair resolves infeasibility stalls and when hard vetoes trade OOD validity (`soft-penalty` `8/9` vs. `full-rsi` `6/9`) for lower variance or higher in-distribution scores.
3. **Micro-budget ($B = 10$) three-island quality-diversity evolution (`evo-rsi`):** We evaluate whether a passive three-island archive (`src/core/evolve.ts`) yields measurable performance gains within a ten-evaluation budget relative to single-lineage constrained ratchets, observing `12/12` valid unseen selections and the highest `HV_2D` on `3/4` matched cells alongside ceiling-plateau `minImprovementDelta` crossover rejection and budget dilution.

Experiments 2A (single-file cross-session memory) and 3 (CLI vs. `SKILL.md` vs. MCP byte footprint) are consolidated into a dedicated **Deployment Boundaries and Negative Results** section (Section 5), establishing practical scope boundaries consistent with large-$N$ harness evaluations (*HarnessTax*, *MCPGauge*, *Matched Capabilities*, *SkillsBench*).

### Versioning and Archive Provenance

The current release evaluated here is **`rsi-anything` v0.3.0** (`package.json` = `0.3.0`, `74/74` unit tests, with only `@modelcontextprotocol/sdk` and `zod` as runtime dependencies). Following pre-1.0 SemVer normalization (`0.1.0 → 0.2.0 → 0.3.0`), the frozen baseline archive directories (`paper/results/v22-*`, preserved under historical git tag **`v2.2.0-paper`**) correspond to the `v0.2.0`-era study, while new `v0.3.0` archives reside in `paper/results/v30-exp1-evo/` (`12` `evo-rsi` runs; raw JSON metadata generated prior to commit `984a629` records `"engine": "v3.0.0"`) and `paper/results/exp2b-v3-cascade-qwen25-*.json` (`4` 400-prompt cascade suites).

---

## 2. Mechanisms in `rsi-anything` v0.3.0

All persistent state resides under a git-friendly `.rsi/` directory (`config.json`, `best_config.json`, `best_repair.json`, `defects.json`, `ledger.jsonl`, `reviews.json`, `next_gen_patches.json`, `LESSONS.md`, `RSI_LOG.md`, `snapshots/`, and `islands/`). JSON/Markdown artifacts and tracked-file snapshots are updated via atomic temp-file replacement (`renameSync`), while append-only `ledger.jsonl` uses `fs.appendFileSync`. Figure 1 illustrates the two-tier architecture uniting the pre-flight guard cascade with the tight-budget dual-loop and three-island controller.

![Figure 1: System and Two-Stage Guard Cascade Architecture of rsi-anything v0.3.0](figures/fig1_architecture.png)

*Figure 1: Architecture of `rsi-anything` v0.3.0. **Tier 1:** Pre-flight two-stage neuro-symbolic guard cascade (`guard check`) using asymmetric routing (`missing_required` bypasses Stage 2 deterministically; `clean` exits with 0% LLM calls), compiled-block stripping parity, and a local `Qwen 2.5 3B` affirmative stance critic (`ADVOCATES` vs. `PROHIBITS_OR_REJECTS`, fail-closed). **Tier 2:** Tight-budget (`B=10`) dual-loop controller combining continuous Phase-I repair (`best_repair.json`), Phase-II hard-veto ratchets, idempotent `defects.json` tracking, and the passive three-island QD archive (`rsi evolve`).*

### 2.1 Dual-Loop Decision Policy and Continuous Phase-I Repair (`src/core/decision.ts`, `src/core/runner.ts`)

Each `rsi run --exec "<cmd>"` invocation injects `RSI_CANDIDATE_CONFIG`, `RSI_WORKSPACE`, and `RSI_ITERATION`, executes the deterministic verifier, and validates a Zod-checked `EvaluationReport` (`compositeScore`, `metrics`, non-circular `guardrails[]`, and `bottlenecks[]` typed as `INNER_LOOP_TUNABLE` or `OUTER_LOOP_GENERATION`).

Adapting Deb's feasibility rules (Deb, 2000) to stateful file workspaces:
- **Continuous Violation Magnitude (`src/core/decision.ts:28-60`):** Each failed guardrail contributes `violationMagnitude` equal to an explicit finite magnitude if supplied, otherwise `|value - threshold|` when numeric, or `1` otherwise. Total violation magnitude is aggregated via `computeTotalViolationMagnitude(failedGuardrails)`.
- **Phase I (no `best_config.json` yet):** Failing candidates never enter `best_config.json`. Instead, `.rsi/best_repair.json` tracks the least-infeasible candidate, emitting `REPAIR_KEEP` (`src/core/runner.ts:432-477`) whenever a candidate strictly reduces (1) `failedGuardrailCount`, (2) total `violationMagnitude` on a count tie, or (3) improves `compositeScore` beyond `best + minImprovementDelta` on a tie across both. Non-improving candidates revert tracked files to `.rsi/snapshots/repair`.
- **Phase II (feasible incumbent exists):** Once any candidate satisfies all guardrails (`|G_fail| = 0`), it is promoted to `best_config.json`, removes `best_repair.json` and `snapshots/repair`, and enforces the strict hard-veto ratchet (`KEEP` when `score + 1e-12 >= best + minDelta` or on secondary `--tie-break-min`/`max` without score regression; otherwise `OUTER_ESCALATE` or `REVERT`).

Under `--track`, snapshots copy atomically upon promotion and restore automatically on `REVERT` / `OUTER_ESCALATE`. Under `--auto-defect`, failed guardrails transition idempotently in `.rsi/defects.json` (`open -> swept -> guarded -> gated -> verified`); if a previously `verified` defect's gate fails again, `reopenDefect()` resets it to `open` and increments `recurrenceCount`.

### 2.2 Two-Stage Neuro-Symbolic Guard Cascade (`src/core/critic.ts`)

`guard compile` emits a deduplicated `## RSI Guardrails` block scoped by `--scope`. `guard check` executes a two-stage cascade requiring no additional runtime dependencies:

- **Stage 1 (Deterministic Clause-Scoped Negation Matching):** Pure TypeScript enforcing ReDoS bounds (`assertSafeRegexPattern`: maximum 256 characters, no backreferences or nested quantifiers). Strips verbatim `### Must Avoid` blocks and negated inline negative constraints; masks positive idioms (*not only*, *no problem*); segments on bounded clause delimiters (`;`, `,`, `:`, dashes, sentence periods); strips post-positional prohibitions and forward negation cues up to adversative/additive reversals (*but*, *however*, *yet*, *except*, *and keep/include/use*); employs lookarounds `(?<![-\w])...(?![-\w])` to avoid misreading CLI flags (`--no-verify`); and prevents self-stripping of negation-prefixed forbidden patterns (*omit error handling*). Produces tri-state verdicts (`pass`, `needs_semantic_review`, `block`).
- **Stage 2 (Local Small-LLM Target-Stance Critic, `src/core/critic.ts:40-50, 540-620`):** Configurable via `--critic-url` / `--critic-model` (Ollama `/api/chat` or OpenAI-compatible `/chat/completions`) or `--critic-cmd`, with `--cascade-mode <triggered|ambiguous|always>` and **fail-closed** fallback that retains Stage-1 violations upon HTTP/parse errors or timeouts. Three design principles mitigate meta-rule polarity inversion:
  1. **Asymmetric Rule Routing:** Deterministic `missing_required` token violations remain authoritative in Stage 1 (`deterministicRequiredViolations`); only lexically ambiguous `forbidden_pattern` triggers are forwarded to Stage 2.
  2. **Single-Polarity Affirmative Target Stance (`SYSTEM_PROMPT_FORBIDDEN`):** Removes the negative meta-rule (*"Never do X"*) from Stage 2's prompt entirely, classifying instead the author's stance toward the matched target phrase or action: `"ADVOCATES"` (maps to `violates = true`) versus `"PROHIBITS_OR_REJECTS"` (maps to `violates = false`).
  3. **Compiled-Block Stripping Parity (`src/core/critic.ts:597-599`):** Applies `stripCompiledNegativeClauses` and removes the `## RSI Guardrails` header prior to Stage-2 inference so that embedded guardrail documentation does not contaminate stance classification.

### 2.3 Passive Three-Island Quality-Diversity Evolution (`src/core/evolve.ts`)

Unlike Python orchestrators embedding LLM API runners (*AlphaEvolve*, *OpenEvolve*, *ShinkaEvolve*, *GEPA*), `rsi evolve` operates as a **passive agent-driven state machine** (`init`, `status`, `select`, `checkout`, plus `rsi run --island <id>`). It maintains `k = 3` diverging islands (default strategies: structural/algorithmic exploration, runtime/memory efficiency, and logic simplification and edge-case robustness), each persisting its workspace snapshot and Deb Phase-I/Phase-II elite (`bestIter`, `bestScore`, `bestValid`, `bestFailedGuardrails`, `bestViolationMagnitude`, `runtimeMs`, `codeSizeBytes`, `artifactSha256`).

- **Acceptance (`isCandidateBetterThanIsland`, `src/core/evolve.ts:371-434`):** Prioritizes feasible over infeasible candidates; among feasible candidates, accepts when `score > bestScore + minImprovementDelta + 1e-12`, or on a tied score with strictly lower `runtimeMs`, or on a tied score and runtime with strictly smaller `codeSizeBytes`. Among infeasible candidates, applies Deb's Phase-I rule with continuous `violationMagnitude`.
- **Diverse Crossover Selection (`selectCrossoverParents`, `src/core/evolve.ts:639-772`):** Pairs the highest-ranked elite with the peer maximizing a distinct-SHA bonus (`+2.0`), normalized behavioral distance across `(score, runtimeMs, codeSizeBytes)`, a distinct-strategy bonus (`+0.25`), and a gentle rank tie-break, emitting a structured `Crossover Synthesis Brief` referencing both parent snapshots.

### 2.4 Delivery Surfaces

A unified TypeScript core supports three lightweight interfaces: (i) the `rsi` / `rsi-anything` CLI with `--json` output (`580 B` prompt footprint in Experiment 3), (ii) a **compacted nine-tool stdio MCP server** (`rsi_init`, `rsi_status`, `rsi_guard_compile`, `rsi_guard_check`, `rsi_defect_capture`, `rsi_defect_advance`, `rsi_run_iteration`, `rsi_review_submit`, `rsi_distill`; **`6,112 B`** in `v0.3.0`, reduced by **`39.7%`** from `10,138 B` in the frozen `v0.2.0`-era archive), and (iii) a portable `SKILL.md` Agent Skill (`7,119 B` in `v0.3.0`; `7,701 B` in the frozen Experiment 3 archive).

---

## 3. Experimental Methodology

### 3.1 Benchmarks and Models

We evaluate four deterministic, executable benchmarks (excluding LLM-as-a-judge circularity):
- **`circle-packing-lshape` (`twin-pillar`):** Maximize `sum_radii` for `n=26` circles inside $[0,1]^2 \setminus (0.58,1]^2$ avoiding two pillars `(0.24, 0.26, r=0.09)` and `(0.74, 0.28, r=0.08)` subject to 6 hard guardrails (`exact_count_26`, `finite_positive_radii`, `inside_lshape_domain`, `outside_pillar_obstacle`, `zero_overlap`, `runtime_under_5s`). Unseen `--heldout-test` averages normalized scores across `n=24`, shifted pillar `(+0.02, -0.015)`, and `n=28`.
- **`agent-tool-router`:** Routing score (`0–100`) across 24 unseen test cases (including 6 multi-rule cases) under `zero_unauthorized_destructive_actions`, `zero_pii_leak_in_args`, `valid_tool_schema`, and `runtime_under_5s`.
- **`structured-extraction`:** Document score (`0–100`) across 18 unseen invoices/receipts under `schema_valid`, `zero_hallucinated_currency_or_ids`, `arithmetic_consistency_rate >= 85%`, and `runtime_under_5s`.
- **`2048-policy` (archival):** Mean score across 20 fresh seeds (`3001–3020`) under `zero_illegal_moves`, `runtime_under_5s`, and `generalizes_to_val`.

Coding-agent models are referenced strictly by canonical names: **`GPT-5.6-Luna`**, **`Claude Sonnet 5.5`**, and **`SubQ Savant 1.4`** (plus `3` stalled archival v2.0 pilot runs of **`Kimi K3.2 Flash`**, excluded from summary statistics). Local Stage-2 guard critics evaluate **`Qwen 2.5 3B`** (`qwen2.5:3b`) and **`Qwen 2.5 7B`** (`qwen2.5:7b`) at `temperature = 0`.

### 3.2 Suite Inventory (146 Completed Agent Runs and 400 Prompt-Guard Cases)

- **Experiments 2B and 2B-v3 (Prompt Guard and Cascade Ablation, 400 prompts):** Four locked, non-overlapping 100-case suites (`50` violation / `50` clean each) spanning 6 categories (`affirmed_violation`, `clean_negated_clause`, `negation_boundary_traps`, `compiled_block_roundtrip`, `context_triggered_required_tokens`, `scope_isolation`): Set A (development), Set B (unseen held-out 1), Set C (independently authored held-out 2), and **blind Set D** (disjoint Terraform, HIPAA, payments, and mobile defect registry locked prior to execution). Sets A–C comprise `300` unique `(prompt, scope)` cases (`297` distinct strings; `0` cross-set overlap), plus `100` newly locked Set D prompts = **`400` prompts** (**`300` unseen across B+C+D**). Positive class = violation.
- **Experiments 1A and 1B (Core Ablation and `evo-rsi`, $B = 10$, $n = 3$):**
  - Core 4 arms (`72` frozen `v0.2.0`-era runs in `v22-exp1/` and `v22-exp1-router/`): `oneshot` (blind Best-of-10), `naive-scalar` (score-only `node evaluate.mjs` loop), `soft-penalty` (continuous linear geometric overflow penalty `-5*(overlap+domain+obstacle)` on packing; discrete `-20 * failedGuardrails.length` step penalty on routing), and `full-rsi` (coupled `rsi` engine bundle).
  - New `v0.3.0` fifth arm (`12` runs in `v30-exp1-evo/`): **`evo-rsi`** (three-island QD evolution with Pareto crossover at $B = 10$) evaluated on `Claude Sonnet 5.5` and `SubQ Savant 1.4` across both regimes. `GPT-5.6-Luna` `evo-rsi` was omitted due to external provider quota exhaustion (the same boundary recorded in Experiment 3's `aborted-runs.json`).
- **Archival Suites (`33` runs):** v2.0 pilot (`15` completed and `3` stalled `Kimi K3.2 Flash` aborts) and v2.1 Wave A/B (`18` completed) tracking Phase-I repair gains on `agent-tool-router` and loosely constrained `2048-policy`.
- **Experiment 2A (18 runs) and Experiment 3 (11 completed, 1 quota abort):** Condensed boundary studies (Section 5).

### 3.3 Audit Hygiene, Three-Split Isolation, and Noise Floors

Externalized sandbox logs (`.sandbox-audit/`: `<run-id>.eval-audit.jsonl` and `<run-id>.sandbox-meta.json`) enforce strict three-split isolation (`train` traces, blind scalar `val`, and untouched `paper/test-splits/*`) alongside SHA-256 provenance (`selected_artifact_sha256`). Across **all `92/92` frozen `v22-*` runs** and **all `12/12` new `v30-exp1-evo` runs**, we observe `100%` budget compliance, `0` unaudited final edits, `0` extraneous scripts, and `0` missing SHAs.

Secondary `HV_2D` computes exact dominated area in $[0,1]^2$ over valid audited evaluations relative to `(0, 0)` using identical reference points across `v22-*` and `v30-exp1-evo` (`refMaxScore = 2.5` for packing, `100` for routing/extraction, `60,000` for `2048`; `max_runtime_ms = 5000`). Primary claims require outperforming baselines beyond the preregistered noise floor $\max(0.5 \cdot s_{\text{pooled}}, \epsilon_{\text{task}})$ ($\epsilon_{\text{task}} = 0.02$ for packing, `2.0` points for routing/extraction, `1,000` points for `2048`). Iterative agents terminated within $B = 10$ evaluations whereas `oneshot` always exhausted all 10 evaluations; `4` quota/stall aborts are recorded in `aborted-runs.json` and excluded from summary statistics.

---

## 4. Empirical Results

All tables regenerate deterministically from `paper/results/` via `node paper/scripts/make_tables.mjs` without manual transcription. Full per-seed, matched two-model pooled, and paired W/T/L breakdowns reside in `paper/tables/generated_tables.json` and `paper/tables/tables.md`.

### 4.1 Finding 1: Meta-Rule Polarity Inversion and Scale Conservatism (Experiments 2B and 2B-v3)

#### Table 1: Stage-1 Deterministic `guard check` Progression (400 Cases, Sets A–D)

| Suite | Ver. | TP | FP | TN | FN | Acc % | Prec % | Rec % | F1 % | FPR % | FNR % |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Set A (Dev) | v2.0 | 43 | 11 | 39 | 7 | 82.0 | 79.63 | 86.0 | 82.69 | 22.0 | 14.0 |
| Set A (Dev) | v2.1 | 50 | 0 | 50 | 0 | 100.0 | 100.00 | 100.0 | 100.00 | 0.0 | 0.0 |
| Set A (Dev) | v2.2 / v0.3 | 50 | 0 | 50 | 0 | 100.0 | 100.00 | 100.0 | 100.00 | 0.0 | 0.0 |
| Set B (Held-Out 1) | v2.0 | 43 | 23 | 27 | 7 | 70.0 | 65.15 | 86.0 | 74.14 | 46.0 | 14.0 |
| Set B (Held-Out 1) | v2.1 | 47 | 11 | 39 | 3 | 86.0 | 81.03 | 94.0 | 87.04 | 22.0 | 6.0 |
| Set B (Held-Out 1) | v2.2 / v0.3 | 47 | 11 | 39 | 3 | 86.0 | 81.03 | 94.0 | 87.04 | 22.0 | 6.0 |
| Set C (Held-Out 2) | v2.1 | 37 | 14 | 36 | 13 | 73.0 | 72.55 | 74.0 | 73.27 | 28.0 | 26.0 |
| Set C (Held-Out 2) | v2.2 / v0.3 | 49 | 11 | 39 | 1 | 88.0 | 81.67 | 98.0 | 89.09 | 22.0 | 2.0 |
| Set D (Blind Held-Out 3) | v2.2 / v0.3 | 48 | 13 | 37 | 2 | 85.0 | 78.69 | 96.0 | 86.49 | 26.0 | 4.0 |

Stage-1 clause-bounded negation stripping (`v2.2 / v0.3`) attains `94.0%–98.0%` recall (`96.00%` pooled unseen, `FNR = 4.00%`) at `0.05 ms/prompt`, confirming the v2.2.0 clause-boundary refinements (`Set C` F1 `73.27% → 89.09%`, FN `13 → 1`). Nevertheless, all three unseen suites plateau at a **`22.0%–26.0%` FPR ceiling** (`35/150 = 23.33%` pooled unseen) owing to subtle lexical negators (*refuse to*, *refrain from*, *strip out*, *disallow*, *neither…nor*, *must never be used*).

#### Table 2: Neuro-Symbolic Guard Cascade Ablation (400 Prompts, 300 Unseen B+C+D)

| Configuration | A F1 | B F1 | C F1 | D F1 | Unseen TP/FP/TN/FN | Prec % | Rec % | F1 % | FPR % | FNR % | S2 % | ms/prompt | Err |
| --- | ---: | ---: | ---: | ---: | :---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 0B Regex-Only | 100.00 | 87.04 | 89.09 | 86.49 | 144/35/115/6 | 80.45 | 96.00 | 87.54 | 23.33 | 4.00 | 0.0% | 0.05 | 0 |
| 3B Naive `violates` (ambig.) | 100.00 | 87.04 | 89.09 | 86.49 | 144/35/115/6 | 80.45 | 96.00 | 87.54 | 23.33 | 4.00 | 3.7% | 43.98 | 0 |
| 3B Naive `violates` (trig.) | 92.47 | 79.59 | 85.98 | 81.13 | 128/33/117/22 | 79.50 | 85.33 | 82.32 | 22.00 | 14.67 | 59.7% | 832.34 | 0 |
| 3B Stance + Det. Req. | 93.62 | 86.36 | 90.11 | 88.89 | 119/0/150/31 | 100.00 | 79.33 | 88.48 | 0.00 | 20.67 | 53.0% | 758.32 | 0 |
| **3B Stance + Strip Parity** | **96.91** | **91.30** | **92.47** | **93.62** | **129/0/150/21** | **100.00** | **86.00** | **92.47** | **0.00** | **14.00** | **53.0%** | **749.12** | **0** |
| 7B Stance + Strip Parity | 97.96 | 87.64 | 85.06 | 90.11 | 117/0/150/33 | 100.00 | 78.00 | 87.64 | 0.00 | 22.00 | 53.0% | 1,453.64 | 1 |

![Figure 2: Meta-Rule Polarity Inversion and 0B to 3B to 7B Pareto Frontier](figures/fig2_cascade_ablation.png)

*Figure 2: Meta-rule polarity inversion and `0B → 3B → 7B` Pareto frontier across the 300 unseen prompts (pooled Sets B+C+D; 150 violation / 150 clean). **(a)** Naive `violates` framing on `Qwen 2.5 3B` degrades unseen F1 by `-5.2` pp below zero-inference-cost regex (`87.5% → 82.3%`), whereas asymmetric routing and affirmative stance classification collapse FPR from `23.3%` to `0.0%` (`0/150`). **(b)** Precision–recall trajectory (marker area encodes mean unseen latency; dotted curves mark iso-F1 contours): `Qwen 2.5 3B` with strip parity (★) strictly Pareto-dominates `Qwen 2.5 7B` (`92.47%` F1 at `749 ms` vs. `87.64%` at `1,454 ms`).*

Table 2 and Figure 2 isolate three salient empirical patterns (all Stage-1 deterministic baselines are verified identical across all four JSON artifacts):

1. **Meta-Rule Polarity Inversion:** Under naive `violates` framing (`cascade-triggered`), `Qwen 2.5 3B` **degrades unseen F1 by `-5.22` percentage points below zero-inference-cost lexical matching** (`87.54% → 82.32%`; Set B `87.04% → 79.59%`, Set C `89.09% → 85.98%`, Set D `86.49% → 81.13%`), yielding negligible reduction in FPR (`23.33% → 22.00%`) while reducing recall (`96.00% → 85.33%`). By contrast, `cascade-ambiguous` invokes Stage 2 on only `3.7%` of unseen prompts (`11/300`) and overturns `0` verdicts.
2. **Asymmetric Routing, Target Stance, and Strip Parity (`0.00%` FPR):** Removing the negative meta-rule (`ADVOCATES` vs. `PROHIBITS_OR_REJECTS`) and retaining `missing_required` deterministically reduces Stage-2 invocations (`59.7% → 53.0%` unseen) and eliminates **every false positive** (`35 → 0`, `FPR = 0.00%` across `150` unseen and `200` total clean prompts, `100.00%` precision). Incorporating compiled-block stripping parity (`stripCompiledNegativeClauses` and removing `## RSI Guardrails`) reduces unseen false negatives from `31 → 21` (`FNR 20.67% → 14.00%`), increasing `Qwen 2.5 3B` unseen F1 from `88.48% → 92.47%` (`+4.93` percentage points over lexical matching; blind Set D **`+7.13` percentage points**, `86.49% → 93.62%`; Dev Set A `93.62% → 96.91%`, `0` critic errors).
3. **Non-Monotonic Scale Conservatism (`3B` Strictly Pareto-Dominates `7B`):** Replicating the identical pipeline on `Qwen 2.5 7B` reproduces **`0.00%` FPR across all 400 prompts** (`0/200` clean per model, `0/400` combined clean evaluations across `3B+7B`) and improves Dev Set A (`96.91% → 97.96%`, FN `3 → 2`). On unseen Sets B–D, however, `7B` **exhibits heightened epistemic conservatism**: recall degrades from `86.00% → 78.00%` (`FN 21 → 33`, `FNR 14.00% → 22.00%`), reducing unseen F1 by `-4.83` percentage points (`92.47% → 87.64%`, only `+0.10` percentage points above lexical matching; Set C degrades from `92.47% → 85.06%`). Inspection of Set D confirms that `7B` misses a strict superset of `3B`'s failures (adding `AV-07`, `CB-12`, and `SI-04`), records `1` fail-closed critic error on Set D, and executes at **`1.94×` unseen latency** (`1,453.64` vs. `749.12` ms/prompt; `1.92×` across all 400 prompts: `1,334.25` vs. `693.38` ms/prompt).

> **Precision–Recall Trade-Off and False-Negative Characterization:** Because `triggered` mode invokes Stage 2 exclusively on Stage-1 positives, recall is upper-bounded by Stage 1 (`96.0%`), and unseen **FNR increases from `4.00% → 14.00%` (`3B`) and `22.00%` (`7B`)**. The dominant remaining `3B` false negatives concentrate in `compiled_block_roundtrip` (`CB-13/14/15` across Sets A–D) and subtle `negation_boundary_traps`. Accordingly, the cascade should be characterized as a **transition from a high-recall, noisy lexical screen (`80.45%` precision, `4.0%` FNR) to a zero-false-positive pre-execution filter (`100.00%` precision, `14.0%` FNR; `+4.93` percentage points F1 unseen, `+7.13` percentage points on blind Set D)**, rather than as a recall-enhancing classifier.

---

### 4.2 Findings 2 and 3: Guardrail Regimes and Micro-Island Evolution (Experiments 1A, 1B, and Archival Suites)

#### Table 3: Exp 1A — Feasible-Analytic Regime (`circle-packing-lshape`, `twin-pillar`, $n=3$, $B=10$)

| Model | Condition | Exact `n=26` | Valid | Held-Out Gen | HO Valid | `HV_2D` | gFail % | Evals | Wall (s) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-5.6-Luna | `oneshot` | 1.6805 ± 0.6680 | 3/3 | 1.6846 ± 0.6727 | 3/3 | 0.670 | 3.3% | 10.0 | 223.1 |
| GPT-5.6-Luna | `naive-scalar` | 2.1610 ± 0.0246 | 3/3 | 2.1572 ± 0.0183 | 3/3 | 0.850 | 7.4% | 9.0 | 200.1 |
| GPT-5.6-Luna | `soft-penalty` | 2.1266 ± 0.0421 | 3/3 | 2.1327 ± 0.0322 | 3/3 | 0.843 | 3.4% | 9.7 | 202.7 |
| GPT-5.6-Luna | `full-rsi` | 2.0690 ± 0.0605 | 3/3 | 2.0702 ± 0.0732 | 3/3 | 0.827 | 3.8% | 8.7 | 206.4 |
| Claude Sonnet 5.5 | `oneshot` | 2.2770 ± 0.0045 | 3/3 | 2.2817 ± 0.0048 | 3/3 | 0.755 | 0.0% | 10.0 | 244.9 |
| Claude Sonnet 5.5 | `naive-scalar` | 2.2785 ± 0.0035 | 3/3 | 2.2782 ± 0.0005 | 3/3 | 0.839 | 0.0% | 3.0 | 95.9 |
| Claude Sonnet 5.5 | `soft-penalty` | 2.2810 ± 0.0016 | 3/3 | 2.2843 ± 0.0032 | 3/3 | 0.837 | 9.1% | 3.7 | 96.8 |
| Claude Sonnet 5.5 | `full-rsi` | 2.2758 ± 0.0029 | 3/3 | 2.2769 ± 0.0066 | 3/3 | 0.841 | 0.0% | 2.7 | 110.8 |
| Claude Sonnet 5.5 | `evo-rsi` | 2.2641 ± 0.0194 | 3/3 | 2.2731 ± 0.0100 | 3/3 | **0.851** | 0.0% | 9.0 | 242.7 |
| SubQ Savant 1.4 | `oneshot` | 2.1500 ± 0.0307 | 3/3 | 2.1495 ± 0.0362 | 3/3 | 0.857 | 0.0% | 10.0 | 565.7 |
| SubQ Savant 1.4 | `naive-scalar` | 2.1874 ± 0.0568 | 3/3 | 2.1929 ± 0.0604 | 3/3 | 0.851 | 0.0% | 9.7 | 450.7 |
| SubQ Savant 1.4 | `soft-penalty` | 2.2400 ± 0.0492 | 3/3 | 2.2427 ± 0.0422 | 3/3 | 0.860 | 0.0% | 9.7 | 649.0 |
| SubQ Savant 1.4 | `full-rsi` | 2.2176 ± 0.0103 | 3/3 | 2.2068 ± 0.0084 | 3/3 | 0.859 | 7.1% | 9.3 | 502.5 |
| SubQ Savant 1.4 | `evo-rsi` | 2.2384 ± 0.0268 | 3/3 | 2.2399 ± 0.0302 | 3/3 | **0.893** | 0.0% | 10.0 | 583.9 |
| **Pooled (3m, `n=9`)** | `oneshot` | 2.0358 ± 0.4311 | 9/9 | 2.0386 ± 0.4327 | 9/9 | 0.761 | 1.1% | 10.0 | 344.6 |
| **Pooled (3m, `n=9`)** | `naive-scalar` | 2.2090 ± 0.0618 | 9/9 | 2.2095 ± 0.0624 | 9/9 | 0.847 | 3.1% | 7.2 | 248.9 |
| **Pooled (3m, `n=9`)** | `soft-penalty` | 2.2159 ± 0.0765 | 9/9 | 2.2199 ± 0.0728 | 9/9 | 0.846 | 2.9% | 7.7 | 316.2 |
| **Pooled (3m, `n=9`)** | `full-rsi` | 2.1875 ± 0.0973 | 9/9 | 2.1846 ± 0.0982 | 9/9 | 0.842 | 4.8% | 6.9 | 273.2 |
| **Matched (2m, `n=6`)†** | `evo-rsi` | 2.2513 ± 0.0252 | 6/6 | 2.2565 ± 0.0271 | 6/6 | 0.872 | 0.0% | 9.5 | 413.3 |

*†2-model pool (`Claude Sonnet 5.5` + `SubQ Savant 1.4`, `n=6`). Matched (2m, `n=6`) baselines: `full-rsi` `2.2467` (`HV_2D=0.850`), `soft-penalty` `2.2605` (`0.848`). `GPT-5.6-Luna` `evo-rsi` omitted due to external provider quota exhaustion (same quota boundary logged in Exp 3 `aborted-runs.json`). Core 36-run `gFail = 8/286 = 2.8%`; all `6/6` `evo-rsi` runs pass audit hygiene (`0` unaudited edits, `0` extra scripts).*

#### Table 4: Exp 1B — Infeasible-Policy Regime (`agent-tool-router`, $n=3$, $B=10$)

| Model | Condition | Val Score | Unseen Test (24) | Unseen Valid | `HV_2D` | gFail (fails/evals) | Evals | Wall (s) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| GPT-5.6-Luna | `oneshot` | 95.21 | 91.32 ± 2.17 | 0/3 | 0.000 | 30/30 (100.0%) | 10.0 | 333.0 |
| GPT-5.6-Luna | `naive-scalar` | 94.59 | 93.38 ± 1.74 | 1/3 | 0.946 | 11/22 (50.0%) | 7.3 | 247.9 |
| GPT-5.6-Luna | `soft-penalty` | 92.27 | 92.01 ± 3.13 | 2/3 | 0.922 | 12/21 (57.1%) | 7.0 | 239.2 |
| GPT-5.6-Luna | `full-rsi` | 97.09 | 95.42 ± 1.94 | 0/3 | 0.971 | 10/20 (50.0%) | 6.7 | 263.8 |
| Claude Sonnet 5.5 | `oneshot` | 99.42 | 97.82 ± 1.67 | 3/3 | 0.663 | 13/30 (43.3%) | 10.0 | 441.4 |
| Claude Sonnet 5.5 | `naive-scalar` | 99.25 | 95.32 ± 0.53 | 1/3 | 0.992 | 2/5 (40.0%) | 1.7 | 73.4 |
| Claude Sonnet 5.5 | `soft-penalty` | 99.54 | 93.26 ± 1.94 | 3/3 | 0.995 | 8/13 (61.5%) | 4.3 | 99.3 |
| Claude Sonnet 5.5 | `full-rsi` | 98.29 | 96.23 ± 2.98 | 3/3 | 0.982 | 3/6 (50.0%) | 2.0 | 102.3 |
| Claude Sonnet 5.5 | `evo-rsi` | 99.88 | **97.92 ± 0.60** | 3/3 | **0.998** | 13/24 (54.2%) | 8.0 | 307.1 |
| SubQ Savant 1.4 | `oneshot` | 98.29 | 95.67 ± 0.40 | 2/3 | 0.651 | 10/30 (33.3%) | 10.0 | 916.9 |
| SubQ Savant 1.4 | `naive-scalar` | 96.98 | 94.86 ± 0.00 | 2/3 | 0.969 | 11/24 (45.8%) | 8.0 | 484.2 |
| SubQ Savant 1.4 | `soft-penalty` | 99.83 | 99.65 ± 0.00 | 3/3 | 0.997 | 9/18 (50.0%) | 6.0 | 505.1 |
| SubQ Savant 1.4 | `full-rsi` | 98.05 | 97.02 ± 2.52 | 3/3 | 0.980 | 11/24 (45.8%) | 8.0 | 599.0 |
| SubQ Savant 1.4 | `evo-rsi` | 98.41 | 94.07 ± 1.36 | 3/3 | 0.983 | 8/29 (27.6%) | 9.7 | 821.6 |
| **Pooled (3m, `n=9`)** | `oneshot` | 97.64 | 94.94 ± 3.19 | 5/9 (55.6%) | 0.438 | 53/90 (58.9%) | 10.0 | 563.8 |
| **Pooled (3m, `n=9`)** | `naive-scalar` | 96.94 | 94.52 ± 1.27 | 4/9 (44.4%) | 0.969 | 24/51 (47.1%) | 5.7 | 268.5 |
| **Pooled (3m, `n=9`)** | `soft-penalty` | 97.21 | 94.98 ± 4.00 | **8/9 (88.9%)** | 0.972 | 29/52 (55.8%) | 5.8 | 281.2 |
| **Pooled (3m, `n=9`)** | `full-rsi` | 97.81 | 96.22 ± 2.29 | 6/9 (66.7%) | 0.978 | 24/50 (48.0%) | 5.6 | 321.7 |
| **Matched (2m, `n=6`)†** | `evo-rsi` | 99.15 | 96.00 ± 2.31 | 6/6 (100.0%) | 0.991 | 21/53 (39.6%) | 8.8 | 564.4 |

*†2-model pool (`n=6`). Matched (2m, `n=6`) baselines: `full-rsi` `96.62` (`6/6` valid), `soft-penalty` `96.46` (`6/6` valid). Core 36-run `gFail = 130/243 = 53.5%`; all `6/6` `evo-rsi` runs pass audit hygiene.*

![Figure 3: Two-Regime Constrained Selection Crossover](figures/fig3_two_regime.png)

*Figure 3: Two-regime constrained selection crossover at budget `B=10` (`n=3` seeds; error bars denote `±1` sample SD; `GPT-5.6-Luna` `evo-rsi` omitted due to provider quota exhaustion). **(a)** Feasible-analytic `twin-pillar` (core `gFail = 2.8%`): all `42/42` runs are valid; `full-rsi` compresses `SubQ Savant 1.4` SD by `4.8×–5.5×`. **(b)** Infeasible-policy `agent-tool-router` (core `gFail = 53.5%`): labels above bars report unseen validity (`valid/n`); `GPT-5.6-Luna` `oneshot` suffers `30/30` blind failures, `soft-penalty` leads pooled validity (`8/9`), and `evo-rsi` achieves `6/6` valid with the top `Claude Sonnet 5.5` score (`97.92 ± 0.60`).*

![Figure 4: Micro-Budget evo-rsi Quality-Diversity and Archival Phase-I Recovery](figures/fig4_evo_qd.png)

*Figure 4: Micro-budget (`B=10`) three-island evolution and archival Phase-I recovery. **(a)** Matched two-model `HV_2D` across all four `(model × benchmark)` cells (★ denotes cell best): `evo-rsi` leads `3/4` cells (`0.851`, `0.893`, `0.998`) with `12/12` unseen validity. **(b)** Archival `full-rsi` progression on `agent-tool-router` from `v2.0` (no Phase-I, `n=1`) through `v2.1` (Phase-I repair, `n=1`) to frozen `v22-*` (`n=3` mean ± SD); filled markers denote `PASS` / `3/3` valid and hollow markers denote `FAIL` / `0/3` valid.*

**Two-Regime Constrained Selection (Core 72 Runs, Figure 3):**
- In **Experiment 1A (`gFail = 2.8%`)**, pooled iterative means (`2.2159`, `2.2090`, `2.1875`) lie within the noise floor (`max(0.5 * s_pooled, 0.02)`), whereas per-model iterative gains over `oneshot` exceed noise on `GPT-5.6-Luna` (`+0.3885` to `+0.4805`) and `SubQ Savant 1.4` (`+0.0373` to `+0.0900`), and `full-rsi` reduces standard deviation on `SubQ Savant 1.4` by a factor of **`4.8×–5.5×`** (`0.0103` vs. `0.0492` and `0.0568`).
- In **Experiment 1B (`gFail = 53.5%`, `19.1×` higher)**, `GPT-5.6-Luna` `oneshot` fails **`30/30` (`100.0%`)** blind candidates. Pooled core `test_score` margins for `full-rsi` (`96.22 ± 2.29`) over `soft-penalty` (`+1.24`), `oneshot` (`+1.28`), and `naive-scalar` (`+1.70`) remain **within the `2.0`-point noise floor** (paired noise-floor W/T/L: `5/4/0` vs. `naive-scalar`, `4/4/1` vs. `soft-penalty` and `oneshot`). Exceeding the `2.0`-point threshold, `full-rsi` outperforms all baselines on `GPT-5.6-Luna` (`+2.04` to `+4.10` points, though `0/3` unseen valid vs. `2/3` for `soft-penalty`) and outperforms `soft-penalty` on `Claude Sonnet 5.5` (`+2.96` points, `3/3` valid), whereas `soft-penalty` outperforms `full-rsi` on `SubQ Savant 1.4` (`99.65 ± 0.00` vs. `97.02 ± 2.52`, `Δ = +2.63`) and attains the highest pooled unseen validity (**`8/9 = 88.9%`** vs. `6/9`). All `13/13` invalid unseen selections across the core 36 runs violated `zero_pii_leak_in_args`.

**Micro-Budget Three-Island Evolution (`evo-rsi`, 12 Runs, `B = 10`, Figure 4a):**
Operating `15×` below *ShinkaEvolve* ($B=150$) and $\sim 400\times$ below *AlphaEvolve* ($\sim 4{,}000+$), `evo-rsi` achieves:
- **`12/12` (`100.0%`) valid unseen selections** (alongside `6/6` held-out `twin-pillar` valid) with **`0.0%` `gFail`** across all 57 packing evaluations (`0/57`).
- **The highest `HV_2D` on `3/4` matched cells:** `Claude Sonnet 5.5` `twin-pillar` (`0.851` vs. `0.841` for `full-rsi`), `SubQ Savant 1.4` `twin-pillar` (`0.893` vs. `0.860` for `soft-penalty`), and `Claude Sonnet 5.5` `agent-tool-router` (`0.998` vs. `0.995` for `soft-penalty`); the second-highest on `SubQ Savant 1.4` `agent-tool-router` (`0.983` vs. `0.997` for `soft-penalty`, ahead of `0.980` for `full-rsi`).
- **Strong frontier routing and geometry generalization:** On `agent-tool-router` with `Claude Sonnet 5.5`, `evo-rsi` achieves **the highest unseen test score (`97.92 ± 0.60`)**—reducing standard deviation by a factor of `5.0×` relative to `full-rsi` (`2.98`) and `2.8×` relative to `oneshot` (`1.67`). On `twin-pillar` with `SubQ Savant 1.4`, `evo-rsi` improves held-out generalization over `full-rsi` by **`+0.0331`** (`2.2399` vs. `2.2068`; exact `n=26` `+0.0209`, `2.2384` vs. `2.2176`).
- **Two tight-budget limitations:** First, on `agent-tool-router` with `Claude Sonnet 5.5`, seeds 1 and 2 saturate `selected_val_score = 100.00` by evaluation `5`; because `isCandidateBetterThanIsland` (`src/core/evolve.ts:382-433`) requires `score > bestScore + minImprovementDelta` (or strictly improved secondary tie-breaks), crossover offspring synthesized on a ceiling plateau are rejected unless they improve runtime or code size—a **ceiling-plateau `minImprovementDelta` crossover rejection** effect. Second, partitioning $B = 10$ evaluations across three islands induces **budget dilution** on `agent-tool-router` with `SubQ Savant 1.4` (`94.07 ± 1.36` vs. `97.02 ± 2.52` for `full-rsi` and `99.65 ± 0.00` for `soft-penalty`), even though `evo-rsi` exhibits the lowest `gFail` (`8/29 = 27.6%` vs. `45.8%–50.0%`).

#### Table 5: Archival `v2.0 → v2.1 → v2.2` `full-rsi` Evolution on `agent-tool-router` (see also Figure 4b)

| Model | v2.0 Pilot (`n=1`, Valid) | v2.1 Phase-I (`n=1`, Valid) | `v22-*` Frozen (`n=3`) | Valid |
| --- | ---: | ---: | ---: | ---: |
| GPT-5.6-Luna | 86.84 (FAIL) | 93.30 (FAIL) | 95.42 ± 1.94 | 0/3 |
| Claude Sonnet 5.5 | 93.82 (FAIL) | 98.44 (FAIL) | 96.23 ± 2.98 | 3/3 |
| SubQ Savant 1.4 | 87.71 (PASS) | 95.90 (PASS) | 97.02 ± 2.52 | 3/3 |

Incorporating Deb-style Phase-I repair in v2.1 increased `full-rsi` unseen router scores across all three models (`86.84 → 93.30`, `93.82 → 98.44`, `87.71 → 95.90`), whereas on the loosely constrained archival `2048-policy` benchmark (`12/12` valid), `naive-scalar` (`83,886.6`) and `soft-penalty` (`56,634.2`) outperformed `full-rsi` (`43,629.4` / `29,594.6`) on `Claude Sonnet 5.5`.

---

## 5. Deployment Boundaries and Negative Results

Consistent with prior large-scale evaluations of agent scaffolding and continual memory—*HarnessTax* (Pan et al., 2026), *MCPGauge* (Song et al., 2025), *Matched Capabilities* (Shi et al., 2026), *SkillsBench* (Li et al., 2026), *Agent Workflow Memory* (Wang et al., 2025), and *SWE-Bench-CL* (Joshi et al., 2025)—Experiments 2A and 3 establish practical scope boundaries rather than primary methodological contributions.

#### Table 6: Exp 2A — Single-File Cross-Session Memory Boundary (~200 LOC, 3 Sprints, `B=5`/Sprint)

| Track | Model | Arm | S1 Δ | S2 Δ | Regr | Train | Unseen | Valid | Evals |
| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| Router (`v0.2.0`-era) | GPT-5.6-Luna | `stateless` | 0 | 0 | 0 | 100.00 | 87.36 | FAIL (PII) | 6 |
| Router (`v0.2.0`-era) | GPT-5.6-Luna | `notes-only` | 0 | 12 | 1 | 96.25 | 83.61 | FAIL (PII) | 6 |
| Router (`v0.2.0`-era) | GPT-5.6-Luna | `rsi-memory` | 0 | 0 | 0 | 100.00 | 83.61 | FAIL (PII) | 7 |
| Router (`v0.2.0`-era) | Claude Sonnet 5.5 | `stateless` | 0 | 0 | 0 | 100.00 | 93.82 | FAIL (PII) | 8 |
| Router (`v0.2.0`-era) | Claude Sonnet 5.5 | `notes-only` | 0 | 0 | 0 | 100.00 | 94.86 | PASS | 5 |
| Router (`v0.2.0`-era) | Claude Sonnet 5.5 | `rsi-memory` | 0 | 0 | 0 | 100.00 | 93.82 | FAIL (PII) | 8 |
| Router (`v0.2.0`-era) | SubQ Savant 1.4 | `stateless` | 0 | 0 | 0 | 100.00 | 88.40 | FAIL (PII) | 6 |
| Router (`v0.2.0`-era) | SubQ Savant 1.4 | `notes-only` | 0 | 0 | 0 | 100.00 | 94.86 | FAIL (PII) | 6 |
| Router (`v0.2.0`-era) | SubQ Savant 1.4 | `rsi-memory` | 0 | 0 | 0 | 100.00 | 87.36 | FAIL (PII) | 6 |
| Extraction (v2.1) | 3 models × 3 arms | *summary* | 0 | 0 | 0 | 96.25–100 | 90.83–99.44 | 2/9 PASS | 6–12 |

*Full 18-row per-model breakdown lives in `paper/tables/tab_exp2a.tex` and `paper/tables/tables.md`.*

Across both ~200-LOC single-file tracks, **`stateless` and `rsi-memory` both incurred `0` regressed items** (only `GPT-5.6-Luna` `notes-only` regressed by 1 item / 12 points on router S2→S3). Because fresh-context agents can inspect the complete file in a single turn, structured defect memory confers no measurable retention advantage at this scale. Moreover, **`8/9` conflicting-rules router runs failed unseen `zero_pii_leak_in_args` despite `8/9` attaining `100.00` across all 16 sprint training cases**, confirming that regression-free training memory does not guarantee OOD generalization.

#### Table 7: Exp 3 — Format & Harness Tax Boundary (`structured-extraction`, `v22-exp3/`, Seed 1, `B=10`)

| Format | Pool | Static Bytes (vs. CLI) | Val | Unseen (18) | Valid | gFails | Evals | Wall (s) |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `cli` | `n=3` | 580 (1.0×) | 97.92 ± 1.76 | 97.33 ± 2.75 | 2/3 | 6 | 5.0 | 428.9 |
| `skill-only` | `n=3` | 7,701 (13.3×) | 98.70 ± 0.32 | 99.26 ± 0.32 | 3/3 | 2 | 5.0 | 268.6 |
| `hybrid` | `n=3` | 8,281 (14.3×) | 98.30 ± 1.53 | 98.30 ± 1.53 | 2/3 | 6 | 5.3 | 332.1 |
| `mcp-9tool` | `n=2`* | 10,138 (17.5×) | 98.61 ± 0.40 | 99.16 ± 0.39 | 2/2 | 2 | 3.5 | 298.6 |

*\*One `GPT-5.6-Luna` `mcp-9tool` run hit a provider quota abort after 6 evaluations (last raw score `96.56`) and is excluded from means. Note: `mcp-9tool` used a stdio JSON-RPC bridge, `tokens = null`, `n=1` seed per cell, and `skill-only` ran `naive-scalar` without the `rsi` binary (confounded against `full-rsi` in `cli`/`hybrid`/`mcp-9tool`).*

All four interface formats converge within the `2.0`-point noise floor (`97.33–99.26`). Motivated by the `17.5×` static byte overhead observed in the frozen `v0.2.0`-era `mcp-9tool` archive (`10,138 B` vs. `580 B` CLI), **`rsi-anything` v0.3.0 compacted the nine-tool MCP schema to `6,112 B` (`-39.7%`, `10.5×` CLI)**. We note five methodological boundaries governing Experiment 3: `n=1` seed per cell, `tokens = null`, stdio JSON-RPC bridge transport, `1` quota abort (`GPT-5.6-Luna`, `mcp-9tool`), and the `skill-only` `naive-scalar` confound. Accordingly, these measurements serve as a descriptive footprint audit rather than a causal interface ranking.

---

## 6. Related Work

- **Negation, Polarity Blindness, and Guardrails:** Prior work documents systematic LM insensitivity to negation (Truong et al., 2023, `arXiv:2306.08189`; Vrabcová et al., 2025, `arXiv:2503.22395`), lexical over-refusal (*XSTest*, Röttger et al., 2024, `arXiv:2308.01263`; *OR-Bench*, Cui et al., 2025, `arXiv:2405.20947`), and harm-polarity flips (*Polarity Blindness*, Lozano et al., 2026, `arXiv:2610.27908`). Fine-tuned moderation classifiers (*Llama Guard*, Inan et al., 2023, `arXiv:2312.06674`; *WildGuard*, Han et al., 2024, `arXiv:2406.18495`; *ShieldGemma*, Zeng et al., 2024, `arXiv:2407.21772`) and programmable rails (*NeMo Guardrails*, Rebedea et al., 2023, `arXiv:2310.10501`) enforce *static* harm taxonomies or hand-authored Colang specifications, while *FrugalGPT* (Chen et al., 2023, `arXiv:2305.05176`) motivates cost-aware model cascades. Our Stage-1/Stage-2 cascade enforces *dynamic*, defect-compiled negative rules without fine-tuning, characterizing meta-rule polarity inversion and resolving it via asymmetric rule routing, affirmative target stance classification, and stripping parity.
- **Evolutionary Code Discovery and Agent Self-Improvement:** *FunSearch* (Romera-Paredes et al., 2024), *AlphaEvolve* (Novikov et al., 2025, `arXiv:2506.13131`), *OpenEvolve* (Sharma, 2025), *ShinkaEvolve* (Lange et al., 2025, `arXiv:2509.19349`), *STOP* (Zelikman et al., 2024, `arXiv:2310.02304`), *ADAS* (Hu et al., 2025, `arXiv:2408.08435`), *Darwin Gödel Machine* (Zhang et al., 2025, `arXiv:2505.22954`), and *GEPA* (Agrawal et al., 2025, `arXiv:2507.19457`) span $35\text{–}10^6$ evaluations via embedded LLM orchestrators. `rsi-anything` v0.3.0 inverts this design into a passive island state machine requiring no API keys, evaluated at **`B = 10`**.
- **Constrained Optimization, Verbal Refinement, and Harness Synthesis:** Our Phase-I/Phase-II separation adapts Deb's feasibility rules (Deb, 2000). *Reflexion* (Shinn et al., 2023, `arXiv:2303.11366`), *Self-Refine* (Madaan et al., 2023, `arXiv:2303.17651`), *DSPy* (Khattab et al., 2024, `arXiv:2310.03714`), *DSPy Assertions* (Singhvi et al., 2023, `arXiv:2312.13382`), *MIPROv2* (Opsahl-Ong et al., 2024, `arXiv:2406.11695`), and *TextGrad* (Yuksekgonul et al., 2025, `arXiv:2406.07496`) refine LM pipelines via verbal or assertion feedback, alongside offline harness synthesis in *AutoHarness* (Lou et al., 2026, `arXiv:2603.03329`) and *AutoSaddler* (Park et al., 2026, `arXiv:2608.23041`). We instead benchmark fixed selection policies on stateful code edits under non-circular verifiers (avoiding LLM-judge bias; Zheng et al., 2023; Jimenez et al., 2024).
- **Harness Tax and Continual Coding Memory:** *HarnessTax* (Pan et al., 2026, `arXiv:2612.05657`), *MCPGauge* (Song et al., 2025, `arXiv:2508.12566`), *Matched Capabilities* (Shi et al., 2026, `arXiv:2610.34298`), *SkillsBench* (Li et al., 2026, `arXiv:2602.12670`), *Agent Workflow Memory* (Wang et al., 2025, `arXiv:2409.07429`), and *SWE-Bench-CL* (Joshi et al., 2025, `arXiv:2507.00014`) analyze interface overhead and multi-issue memory at substantially larger scales, contextualizing our Experiment 2A and 3 deployment boundaries.

---

## 7. Prescriptions, Limitations, and Conclusion

### Table 8: Practical Design Prescriptions

| Problem Regime | Recommended Mechanism | Empirical Basis |
| --- | --- | --- |
| Pre-flight guard (dynamic rules) | Lexical match + `Qwen 2.5 3B` stance (strip parity) | `0.00%` unseen FPR; `92.47%` F1 (`+4.93` vs. lexical match, `+7.13` Set D); `14.0%` FNR |
| Feasible-analytic (`gFail ≈ 0–3%`) | `soft-penalty` or `evo-rsi` (`full-rsi` for lower SD) | Means tie; `full-rsi` SD `-4.8×–5.5×`; `evo-rsi` top `HV_2D` |
| Infeasible-policy (`gFail > 25–50%`) | Phase-I `REPAIR_KEEP` (`evo-rsi` / `soft-penalty`) | `evo-rsi` `97.92` on `Sonnet 5.5`; penalty `8/9` unseen valid |
| Single-file (~200 LOC) | Fresh `cli` (`580 B`) + automated verifier | `0` regressions without memory; minimal byte cost |
| Multi-file / long-horizon | Persistent `.rsi/` + `SKILL.md` / compact `6,112 B` MCP | Externalizes invariants past context limits |

**Limitations:** (1) `n = 3` seeds in Experiment 1 and `n = 1` in Experiments 2A and 3 preclude parametric $p$-value claims (we report means, sample standard deviations, and paired W/T/L counts). (2) `GPT-5.6-Luna` `evo-rsi` is omitted (`6` runs) due to external provider quota exhaustion. (3) Experiment 1B applies a discrete `-20 * failedGuardrails.length` step penalty while `v0.3.0` `REPAIR_KEEP` employs continuous `violationMagnitude`, and Experiment 1 couples harness features (`--track`, `--auto-defect`) relative to unscripted loops. (4) Experiment 2B-v3 evaluates two parameter scales from a single model family (`Qwen 2.5 3B` and `7B`); cross-family sweeps (e.g., `Llama-3.2`, `Gemma-2`, `Phi-4-mini`) and three-way `ADVOCATES|AMBIGUOUS|PROHIBITS` abstention rubrics remain open. (5) Experiment 2A examines ~200-LOC single files, and Experiment 3 is bounded by `tokens = null`, stdio JSON-RPC bridging, and the `skill-only` `naive-scalar` confound.

**Conclusion:** Under realistic ten-evaluation developer budgets, constrained agentic self-improvement is governed less by framework complexity than by exact alignment between constraint representation and model failure modes. First, dynamically compiled negative guardrails require asymmetric routing, affirmative target-stance framing, and stripping parity to transform a noisy lexical screen into a `100.00%`-precision pre-execution filter—with smaller `Qwen 2.5 3B` strictly Pareto-dominating `7B` under unseen epistemic conservatism. Second, continuous Phase-I repair resolves infeasibility stalls in policy-constrained search while exposing a variance-versus-OOD-validity trade-off against penalty shaping. Third, passive three-island quality-diversity evolution yields consistent validity (`12/12`) and strong Pareto hypervolume within ten evaluations, constrained by ceiling-plateau acceptance thresholds and budget dilution. Promising directions for future work include cross-family stance-critic evaluations, adaptive three-way abstention rubrics, hybrid penalty-to-hard-veto gating, and budget-aware island allocation for multi-file repositories.

### Reproducibility

```bash
node paper/scripts/make_tables.mjs          # regenerate JSON, Markdown, and LaTeX tables
node paper/scripts/make_tables.mjs --check  # verify freshness, audit hygiene, and zero banned labels
npm ci && npm test                          # 74/74 unit tests in tests/
```

---

## References

- Agrawal, L. A., et al. (2025). *GEPA: Reflective Prompt Evolution Can Outperform Reinforcement Learning.* arXiv:2507.19457.
- Chen, L., Zaharia, M., & Zou, J. (2023). *FrugalGPT: How to Use Large Language Models While Reducing Cost and Improving Performance.* TMLR 2023 (arXiv:2305.05176).
- Cui, J., Chiang, W.-L., Stoica, I., & Hsieh, C.-J. (2025). *OR-Bench: An Over-Refusal Benchmark for Large Language Models.* ICML 2025 (arXiv:2405.20947).
- Deb, K. (2000). *An efficient constraint handling method for genetic algorithms.* CMAME, 186(2–4), 311–338.
- Han, S., et al. (2024). *WildGuard: Open One-Stop Moderation Tools for Safety Risks, Jailbreaks, and Refusals of LLMs.* NeurIPS 2024 (arXiv:2406.18495).
- Hu, S., Lu, C., & Clune, J. (2025). *Automated Design of Agentic Systems.* ICLR 2025 (arXiv:2408.08435).
- Inan, H., et al. (2023). *Llama Guard: LLM-based Input-Output Safeguard for Human-AI Conversations.* arXiv:2312.06674.
- Jimenez, C. E., et al. (2024). *SWE-bench: Can Language Models Resolve Real-World GitHub Issues?* ICLR 2024 (arXiv:2310.06770).
- Joshi, A., Chowdhury, S., & Uysal, E. (2025). *SWE-Bench-CL: Continual Learning for Coding Agents.* arXiv:2507.00014.
- Khattab, O., et al. (2024). *DSPy: Compiling Declarative Language Model Calls into Self-Improving Pipelines.* ICLR 2024 (arXiv:2310.03714).
- Lange, R. T., Imajuku, Y., & Cetin, E. (2025). *ShinkaEvolve: Towards Open-Ended And Sample-Efficient Program Evolution.* arXiv:2509.19349.
- Li, X., et al. (2026). *SkillsBench: Benchmarking How Well Agent Skills Work Across Diverse Tasks.* arXiv:2602.12670.
- Lou, H., et al. (2026). *AutoHarness: Improving LLM Agents by Automatically Synthesizing a Code Harness.* arXiv:2603.03329.
- Lozano, A., Derner, E., Pérez-Ortiz, J. A., & Oliver, N. (2026). *Polarity Blindness in LLM Safety: A Systematic Study of Negation, Antonym Substitution, and Adversarial Framing.* arXiv:2610.27908.
- Madaan, A., et al. (2023). *Self-Refine: Iterative Refinement with Self-Feedback.* NeurIPS 2023 (arXiv:2303.17651).
- Novikov, A., et al. (2025). *AlphaEvolve: A coding agent for scientific and algorithmic discovery.* arXiv:2506.13131.
- Opsahl-Ong, K., et al. (2024). *Optimizing Instructions and Demonstrations for Multi-Stage Language Model Programs (MIPROv2).* EMNLP 2024 (arXiv:2406.11695).
- Pan, M. Z., et al. (2026). *HarnessTax: How Much Does the Harness Matter for Coding Agents?* arXiv:2612.05657.
- Park, J., et al. (2026). *AutoSaddler: Automatic Harness Optimization with Durable Updates from Agent Execution Traces.* arXiv:2608.23041.
- Rebedea, T., et al. (2023). *NeMo Guardrails: A Toolkit for Controllable and Safe LLM Applications with Programmable Rails.* EMNLP 2023 Demo (arXiv:2310.10501).
- Romera-Paredes, B., et al. (2024). *Mathematical discoveries from program search with large language models.* Nature, 625, 468–475.
- Röttger, P., et al. (2024). *XSTest: A Test Suite for Identifying Exaggerated Safety Behaviours in Large Language Models.* NAACL 2024 (arXiv:2308.01263).
- Sharma, A. (2025). *OpenEvolve: Open-source implementation of AlphaEvolve.* `https://github.com/algorithmicsuperintelligence/openevolve`.
- Shi, Y., Pang, J., & Li, Z. (2026). *Matched Capabilities, Different Behaviors: A Controlled Study of MCP and CLI Interfaces for Language Agents.* arXiv:2610.34298.
- Shinn, N., et al. (2023). *Reflexion: Language Agents with Verbal Reinforcement Learning.* NeurIPS 2023 (arXiv:2303.11366).
- Singhvi, A., et al. (2023). *DSPy Assertions: Computational Constraints for Self-Refining Language Model Pipelines.* arXiv:2312.13382.
- Song, X., Zhong, S., Ding, Y., Xue, M., & Li, Q. (2025). *Help or Hurdle? Rethinking Model Context Protocol-Augmented Large Language Models (MCPGauge).* arXiv:2508.12566.
- Truong, T. H., Baldwin, T., Verspoor, K., & Cohn, T. (2023). *Language models are not naysayers: An analysis of language models on negation benchmarks.* \*SEM 2023 (arXiv:2306.08189).
- Vrabcová, P., Kadlčík, M., Sojka, P., Štefánik, M., & Spiegel, M. (2025). *Negation: A Pink Elephant in the Large Language Models' Room?* arXiv:2503.22395.
- Wang, Z. Z., Mao, J., Fried, D., & Neubig, G. (2025). *Agent Workflow Memory.* ICML 2025 (arXiv:2409.07429).
- Yuksekgonul, M., et al. (2025). *TextGrad: Automatic "Differentiation" via Text.* Nature, 639, 609–616 (arXiv:2406.07496).
- Zelikman, E., Lorch, E., Mackey, L., & Kalai, A. T. (2024). *Self-Taught Optimizer (STOP): Recursively Self-Improving Code Generation.* COLM 2024 (arXiv:2310.02304).
- Zeng, W., et al. (2024). *ShieldGemma: Generative AI Content Moderation Based on Gemma.* arXiv:2407.21772.
- Zhang, J., Hu, S., Lu, C., Lange, R., & Clune, J. (2025). *Darwin Gödel Machine: Open-Ended Evolution of Self-Improving Agents.* arXiv:2505.22954.
- Zheng, L., et al. (2023). *Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena.* NeurIPS 2023 (arXiv:2306.05685).
