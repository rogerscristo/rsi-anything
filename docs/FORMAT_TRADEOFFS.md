# Format Tradeoffs: CLI vs. MCP vs. Skill vs. Hybrid

Should you connect `rsi-anything` as a **Skill**, an **MCP server**, a **CLI**,
or a **Hybrid**? The right choice depends on token budget (HarnessTax),
determinism, portability, and multi-agent ergonomics.

> Research on coding-agent harnesses (*HarnessTax*, Pan et al., arXiv:2612.05657)
> shows that bloated tool schemas, oversized system prompts, and unused
> scaffolding can multiply execution costs severalfold with little or no gain
> in task success rate. `rsi-anything` is intentionally designed to avoid
> paying that tax unnecessarily.

## Comparison Matrix

| Dimension | Skill-Only (`SKILL.md`) | MCP-Only (`rsi mcp`) | CLI-Only (`rsi --json`) | Hybrid (Skill + CLI/MCP) |
| --- | --- | --- | --- | --- |
| **Baseline Token Overhead** | Very low (only `name` + `description` at startup; progressive disclosure on demand) | Low-to-moderate (9 lean tool schemas sent each turn) | Near zero (no extra schemas; invoked via existing bash tool) | Low (tiny skill trigger + either CLI or 9 lean MCP tools) |
| **Deterministic Enforcement** | Weak (model can forget a step or misformat JSON) | Strong (typed tool validation, explicit error responses) | Strong (exit codes + strict JSON stdout + CI scriptable) | Strongest (protocol guidance + deterministic execution) |
| **Portability Across Harnesses** | Very high (works in any Agent Skills host or system prompt) | High (any MCP stdio client) | Universal (any shell, Python, CI, cron, or container) | High (one package, choose transport per harness) |
| **No-Shell Environments** | Limited (can advise, cannot run evaluators) | Strong (runs over stdio where shell tools are restricted) | Unavailable | Available via MCP |
| **Multi-Agent / Fresh-Context Safety** | Moderate (relies on agent reading `.rsi/` consistently) | Strong (atomic engine updates to `.rsi/` files) | Strong (identical engine, easy to script in orchestrators) | Strongest (shared `.rsi/` state + clear `generator != reviewer` contract) |
| **Human & CI Auditability** | Low | Moderate (inspect client logs + `.rsi/`) | Very high (copy-pasteable shell commands in CI logs) | Very high |

## Why `rsi-anything` Keeps MCP to 9 Lean Tools

Many MCP servers expose 40–100 micro-tools, forcing every turn of an agent loop
to carry thousands of tokens of unused JSON schema. `rsi-anything` intentionally
caps its MCP surface at **9 cohesive tools**:

1. `rsi_init`
2. `rsi_status`
3. `rsi_guard_compile`
4. `rsi_guard_check`
5. `rsi_defect_capture`
6. `rsi_defect_advance`
7. `rsi_run_iteration`
8. `rsi_review_submit`
9. `rsi_distill`

Read-only diagnostics (`doctor`, `defect list`, `review list`, `connect`) stay
on the CLI so the MCP tool catalog remains small, clear, and cheap per turn.

## Practical Recommendations

- **Using a minimalist harness (Pi, OMP, Codex CLI, Aider, CI scripts)?**
  Use **Skill + CLI `--json`**. You get zero MCP schema tax and 100% reproducible
  shell commands.
- **Using an IDE / desktop agent with MCP (Claude Desktop, Cursor, Windsurf, VS Code, Zed, Cline, Roo Code, Goose)?**
  Use **Skill + MCP (`rsi mcp`)**. The skill encodes *when and why* to run the
  dual loop and defect ratchet; the 9 MCP tools enforce state transitions cleanly.
- **Running multi-agent loops (T3 Code, LangGraph, CrewAI, AutoGen)?**
  Use **Hybrid** with separate identities: the generator calls `rsi_guard_check`
  and writes candidates; an independent reviewer calls `rsi_review_submit` with
  `generator != reviewer`; the engine persists truth inside `.rsi/`.
- **Avoid Skill-Only for production ratchets.** A prose prompt without a
  deterministic guard checker (`rsi guard check`), append-only ledger
  (`ledger.jsonl`), or real evaluator script (`evaluate.mjs`) drifts back into
  prompt-only guessing.
