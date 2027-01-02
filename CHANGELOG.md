# Changelog

All notable changes to `rsi-anything` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.0] - 2027-01-02

### Added

- **Zero-Dependency Multi-Island Quality-Diversity Evolution (`rsi evolve`)**:
  - New `src/core/evolve.ts` and CLI subcommands `rsi evolve init`, `status`,
    `select`, and `checkout`, plus `rsi run --island <id>`.
  - Supports diverging island strategies, Pareto-diverse parent selection with
    synthesis briefs, and snapshot restoration under tight evaluation budgets
    (`B = 10`).
  - Archived 12 `evo-rsi` runs in `paper/results/v30-exp1-evo/` (`12/12` valid
    unseen selections across `Claude Sonnet 5.5` and `SubQ Savant 1.4`).
- **Zero-Dependency Two-Stage Neuro-Symbolic Guard Cascade (`src/core/critic.ts`)**:
  - Added `--critic-url`, `--critic-model`, `--critic-api-key`, `--critic-cmd`,
    `--cascade-mode <triggered|ambiguous|always>`, and `--critic-timeout-ms` to
    `rsi guard check` (and `criticUrl`/`criticModel`/`criticCmd`/`cascadeMode`
    to `rsi_guard_check`).
  - Uses direct affirmative-stance framing with a local Ollama critic
    (`qwen2.5:3b` / `Qwen 2.5 3B`): across 300 unseen prompts (Sets B/C/D,
    `paper/results/exp2b-v3-cascade-qwen25-3b-clean.json`), FPR dropped from
    `23.33%` to `0.00%` (`100.0%` precision, `86.0%` recall, `92.47%` F1).
- **Continuous Phase-I Feasibility Margin (`REPAIR_KEEP`)**:
  - Tracks `.rsi/best_repair.json` with `violationMagnitude` progress before a
    feasible incumbent exists.
- **Atomic Tracked-File Snapshots & Auto-Revert**:
  - Added `--track`, `--no-auto-revert`, `--from-iter <iter|best|repair>`, and
    `rsi checkout <iter|best|repair>`.
- **Idempotent Defect Ratchet**:
  - Added `--auto-defect` (reopens verified defects on regression with
    `recurrenceCount`) and one-step `rsi defect verify <id>`.
- **Tri-State Prompt Guard Verdicts & Pareto Diverse Selection**:
  - `guard check` now emits `pass`, `needs_semantic_review`, or `block` (plus
    `--advisory`).
  - `frontier` / `archive` now supports `--select-diverse` for branching.
- **Zero New Dependencies**:
  - Kept runtime dependencies strictly to `@modelcontextprotocol/sdk` and `zod`.
  - Unit test suite expanded to **74/74 passing tests**.

### Changed

- **Compact 9-Tool MCP Server Schema**:
  - Trimmed static tool-schema footprint from `10,138 B` down to **`6,112 B`**.
  - Added `fromIter`, `trackedFiles`, `autoDefect`, `verifyAll`,
    `includeFrontier`, and `advisory` support.
- **Single Source of Truth for Runtime Version**:
  - CLI (`rsi --version`) and MCP server (`rsi mcp`) now read `VERSION`
    directly from `package.json` via `src/version.ts` (zero new dependencies).
  - Reset pre-1.0 SemVer progression to `0.1.0` -> `0.2.0` -> `0.3.0`.

## [0.2.0] - 2027-01-02

### Added

- **Benchmark Expansion (18 Open-Ended Benchmarks)**:
  - Expanded `challenges/` to 18 unscripted benchmarks across visual/creative
    RSI, algorithmic discovery, outer-loop defect ratchets, and external coding
    and ML wrappers.
- **Phase-I, Auto-Revert & Guard Foundations**:
  - Initial Phase-I repair tracking, auto-revert ratchet, and deterministic
    prompt guard evaluation foundations used in the empirical study.
- **Frozen Research Paper Archive**:
  - Frozen research paper archive (`paper/PAPER.md`, `paper/paper.tex`,
    `paper/scripts/make_tables.mjs`) covering 134 audited agent runs and 300
    Exp 2B prompt cases across `GPT-5.6-Luna`, `Claude Sonnet 5.5`, and
    `SubQ Savant 1.4`. Preserved under historical git tag `v2.2.0-paper`.

## [0.1.0] - 2027-01-01

### Added

- **Core Dual-Loop RSI Engine (`rsi` CLI & `rsi-anything` package)**:
  - File-backed `.rsi/` state directory (`config.json`, `best_config.json`,
    `defects.json`, `ledger.jsonl`, `reviews.json`, `next_gen_patches.json`,
    `RSI_LOG.md`, `LESSONS.md`).
  - Commands: `init`, `status`, `guard compile`, `guard check`, `defect add`,
    `defect advance`, `defect list`, `run`, `review submit`, `review list`,
    `distill`, `doctor`, `connect`, and `mcp` (all with `--dir` and `--json`).
  - Standard `EvaluationReport` contract with `RSI_CANDIDATE_CONFIG` and
    `RSI_WORKSPACE` environment injection for `--exec` evaluators.
- **Lean Stdio MCP Server (`rsi mcp`)**:
  - 9 focused tools: `rsi_init`, `rsi_status`, `rsi_guard_compile`,
    `rsi_guard_check`, `rsi_defect_capture`, `rsi_defect_advance`,
    `rsi_run_iteration`, `rsi_review_submit`, and `rsi_distill`.
- **Portable Agent Skill (`skills/rsi-anything/`)**:
  - Open Agent Skills spec `SKILL.md` with progressive-disclosure references
    for dual-loop protocol, defect ratchet & negation-aware guards, and blind
    bar & independent review.
- **Multi-Harness Connectivity Guides (`docs/harnesses/`)**:
  - Copy-pasteable setup recipes for proprietary harnesses (`PROPRIETARY.md`),
    open-source harnesses (`OPENSOURCE.md`), and custom/generic agents
    (`GENERIC.md`), plus `docs/FORMAT_TRADEOFFS.md` and `docs/REFERENCES.md`.
- **Four Sanitized Runnable Examples (`examples/`)**:
  - `2d-sprite-rsi`, `media-prompt-guard-rsi`, `agent-eval-rsi`, and
    `ui-visual-parity-rsi` with zero-dependency Node.js evaluators and
    `run-demo.sh` walkthroughs.
- **Open-Source Community & CI Scaffolding**:
  - MIT `LICENSE`, `CONTRIBUTING.md`, `CODE_OF_CONDUCT.md`, `SECURITY.md`,
    GitHub issue/PR templates, and Node 20/22 GitHub Actions CI workflow.
