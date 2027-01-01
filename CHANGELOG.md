# Changelog

All notable changes to `rsi-anything` will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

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
