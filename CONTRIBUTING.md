# Contributing to `rsi-anything`

Thank you for helping improve `rsi-anything`! Every contribution—from a bug
report or harness snippet to a new domain example or core improvement—is
welcome.

## Ways to Contribute

- **Report bugs or edge cases** using the bug report issue template.
- **Share harness recipes** for new proprietary, open-source, or custom agent
  runtimes in `docs/harnesses/`.
- **Add sanitized domain examples** under `examples/<domain>-rsi/` using pure
  Node.js evaluators with zero external dependencies.
- **Improve the core CLI, MCP server, or Agent Skill** while keeping the MCP
  surface lean and the CLI `--json` contract backward-compatible.

## Development Setup

```bash
git clone https://github.com/rogerscristo/rsi-anything.git
cd rsi-anything
npm ci
npm run typecheck
npm run build
npm test
```

## Working Principles

1. **Keep the contract honest.** The CLI, MCP server (9 lean tools), and
   `skills/rsi-anything/SKILL.md` must stay in sync. When changing a flag or
   tool argument, update docs, examples, and tests in the same PR.
2. **Non-circular evaluation.** Example evaluators must measure observable
   outcomes (geometry, rendered layout, tool side-effects, prompt guard hits),
   never keyword-matching against the prompt string they are tuning.
3. **Zero private data.** All examples, tests, fixtures, and docs must use
   100% synthetic data—no personal names, usernames, absolute home paths, or
   private project references.
4. **Minimal dependencies.** Keep `examples/*/evaluate.mjs` dependency-free so
   anyone can run them on Node 20+.

## Validating Your Changes

Before opening a pull request:

```bash
npm run typecheck
npm run build
npm test
# Syntax-check all example evaluators
node --check examples/*/evaluate.mjs
```

If you edit Mermaid diagrams in `README.md` or `docs/`, verify that they use
supported diagram types (`flowchart TD`, `flowchart LR`), quote labels that
contain special characters, and avoid inline HTML tags.

## Pull Request Process

1. Fork the repository and create a branch (`feat/short-description` or
   `fix/short-description`).
2. Keep PRs focused and small with clear verification steps.
3. Fill out `.github/PULL_REQUEST_TEMPLATE.md` and ensure CI passes on Node 20
   and Node 22.
4. A maintainer will review your PR and either merge it or leave focused
   feedback.

By participating in this project, you agree to follow our
[Code of Conduct](CODE_OF_CONDUCT.md).
