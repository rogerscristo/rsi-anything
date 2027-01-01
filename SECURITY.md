# Security Policy

## Supported Versions

Security fixes are provided for the latest minor release on `main`.

| Version | Supported |
| ------- | --------- |
| `0.1.x` | Yes       |
| `< 0.1` | No        |

## Reporting a Vulnerability

Do **not** open a public GitHub issue for security vulnerabilities.

Instead, report vulnerabilities privately via GitHub's **Private Vulnerability
Reporting** (Security tab -> *Report a vulnerability*). Please include:

- A clear description of the vulnerability and its potential impact.
- Minimal reproduction steps or a proof-of-concept using synthetic data.
- The affected command, MCP tool, or example script and runtime version (`node -v`).

Maintainers aim to acknowledge reports within 72 hours and coordinate a fix
and disclosure timeline with you.

## Security Model & Guidance for Operators

`rsi-anything` operates on local workspace state inside `.rsi/` and runs over
stdio when invoked as an MCP server (`rsi mcp`). Operators should keep these
boundaries in mind:

- **Command execution (`rsi run --exec` and `rsi_run_iteration.exec`)**: Both
  the CLI `--exec` flag and the MCP `rsi_run_iteration` tool's `exec` argument
  run a shell command in the workspace root (`dir`). Only connect trusted MCP
  clients and only supply trusted evaluator commands—never pass unsanitized
  external input into `exec`. Evaluator commands are killed after a default
  60-second timeout (configurable via `--timeout-ms` / `timeoutMs`).
- **MCP path arguments (`dir`, `artifactPath`)**: Tool parameters such as
  `dir`, `scoreFile`, and `artifactPath` are resolved directly against the local
  filesystem. Operators automating downstream actions should restrict MCP client
  access to trusted local processes and verify paths stay inside the intended
  workspace.
- **Regex guardrails & ReDoS hardening**: `forbiddenPatterns` (and regex
  `contextTriggers`) are statically restricted to at most 256 characters, with
  no backreferences (`\1`–`\9`), no nested quantifiers, and no repeated
  alternation groups. Even with these checks, treat defect registries and
  pattern lists as trusted input.
- **Workspace isolation**: State files in `.rsi/` (`config.json`,
  `defects.json`, `ledger.jsonl`, `reviews.json`, etc.) may contain prompts,
  evaluation notes, or defect root causes. Treat `.rsi/` according to your
  repository's sensitivity classification and never commit secrets or credentials
  into `.rsi/`.
- **Independent review logs**: `rsi review submit` records artifact paths and
  evidence strings for auditability. Verify that artifact paths remain inside
  the intended workspace before automating downstream steps.
- **MCP transport**: The bundled MCP server communicates over local `stdio`
  and does not bind a network port by default.
