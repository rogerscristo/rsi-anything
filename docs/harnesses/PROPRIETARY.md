# Connecting Proprietary Agent Harnesses

`rsi-anything` exposes the same dual-loop engine via **MCP (`rsi mcp`)**,
**portable Agent Skill (`skills/rsi-anything/`)**, and **CLI (`rsi ... --json`)**.
You can also print the ready-to-use config for any supported harness with:

```bash
npx -y rsi-anything connect <harness>
```

Standard MCP server block shared across JSON-configured harnesses:

```json
{
  "mcpServers": {
    "rsi-anything": {
      "command": "npx",
      "args": ["-y", "rsi-anything", "mcp"]
    }
  }
}
```

---

## Claude Code

**Generate snippet:** `npx -y rsi-anything connect claude-code`

### MCP setup (CLI or `.mcp.json`)

```bash
claude mcp add rsi-anything -- npx -y rsi-anything mcp
```

Or commit a project-scoped `.mcp.json`:

```json
{
  "mcpServers": {
    "rsi-anything": {
      "command": "npx",
      "args": ["-y", "rsi-anything", "mcp"]
    }
  }
}
```

### Skill setup

Copy `skills/rsi-anything/` into `.claude/skills/rsi-anything/` (project) or your
user skills directory (`~/.claude/skills/rsi-anything/`).

### CLI fallback

```bash
npx -y rsi-anything status --json
npx -y rsi-anything guard check --prompt "..." --scope media --json
```

---

## Claude Desktop

**Generate snippet:** `npx -y rsi-anything connect claude-desktop`

### MCP setup

Add the server to your Claude Desktop MCP configuration file
(`claude_desktop_config.json`):

```json
{
  "mcpServers": {
    "rsi-anything": {
      "command": "npx",
      "args": ["-y", "rsi-anything", "mcp"]
    }
  }
}
```

Restart Claude Desktop so the 9 `rsi_*` tools load over stdio.

### Skill / instructions setup

Upload `skills/rsi-anything/SKILL.md` (and its `references/` files) into a
Claude Project's knowledge instructions, or ask Claude to reference `.rsi/`
state inside your workspace directory.

### CLI fallback

Use a terminal-enabled MCP bridge or run `rsi` directly in your project folder
to inspect `.rsi/RSI_LOG.md` and `.rsi/LESSONS.md`.

---

## Cursor

**Generate snippet:** `npx -y rsi-anything connect cursor`

### MCP setup (`.cursor/mcp.json`)

```json
{
  "mcpServers": {
    "rsi-anything": {
      "command": "npx",
      "args": ["-y", "rsi-anything", "mcp"]
    }
  }
}
```

### Skill / rules setup

- Copy `skills/rsi-anything/` into `.cursor/skills/rsi-anything/`, **or**
- Add a `.cursor/rules/rsi-anything.mdc` rule pointing the agent at
  `skills/rsi-anything/SKILL.md` and `.rsi/`.

### CLI fallback

Cursor's agent terminal can invoke `npx -y rsi-anything <cmd> --json` directly
if MCP is disabled in a workspace.

---

## Windsurf

**Generate snippet:** `npx -y rsi-anything connect windsurf`

### MCP setup (`mcp_config.json`)

Add `rsi-anything` under `mcpServers` in Windsurf's Cascade MCP configuration:

```json
{
  "mcpServers": {
    "rsi-anything": {
      "command": "npx",
      "args": ["-y", "rsi-anything", "mcp"]
    }
  }
}
```

### Skill / rules setup

Copy `skills/rsi-anything/SKILL.md` (or link it) inside `.windsurf/rules/` so
Cascade activates the dual-loop protocol and `generator != reviewer` rule.

### CLI fallback

Run `npx -y rsi-anything <cmd> --json` inside the integrated terminal.

---

## VS Code / GitHub Copilot

**Generate snippet:** `npx -y rsi-anything connect vscode`

### MCP setup (`.vscode/mcp.json`)

VS Code uses a top-level `"servers"` key:

```json
{
  "servers": {
    "rsi-anything": {
      "type": "stdio",
      "command": "npx",
      "args": ["-y", "rsi-anything", "mcp"]
    }
  }
}
```

### Skill / instructions setup

- Place `skills/rsi-anything/` in `.github/skills/rsi-anything/`, **or**
- Reference `skills/rsi-anything/SKILL.md` from `.github/copilot-instructions.md`.

### CLI fallback

Copilot Agent Mode can run `npx -y rsi-anything <cmd> --json` in its shell tool.

---

## Codex CLI

**Generate snippet:** `npx -y rsi-anything connect codex`

### MCP setup (`config.toml`)

```toml
[mcp_servers.rsi-anything]
command = "npx"
args = ["-y", "rsi-anything", "mcp"]
```

Or register via CLI:

```bash
codex mcp add rsi-anything -- npx -y rsi-anything mcp
```

### Skill setup

Copy `skills/rsi-anything/` into `.codex/skills/rsi-anything/` (or link it in
`AGENTS.md`).

### CLI fallback

Codex CLI natively excels at shell-first execution; using
`npx -y rsi-anything <cmd> --json` avoids MCP schema overhead when running tight
inner-loop iterations.

---

## Antigravity

**Generate snippet:** `npx -y rsi-anything connect antigravity`

### MCP setup (`mcp_config.json`)

```json
{
  "mcpServers": {
    "rsi-anything": {
      "command": "npx",
      "args": ["-y", "rsi-anything", "mcp"]
    }
  }
}
```

### Skill setup

Copy `skills/rsi-anything/` into your Antigravity skills directory so
progressive disclosure loads `SKILL.md` on demand and `references/*.md` only
when needed.

### CLI fallback

Invoke `npx -y rsi-anything <cmd> --json` directly via shell when operating
without MCP enabled.

---

## T3 Code

**Generate snippet:** `npx -y rsi-anything connect t3-code`

### MCP setup

Register `rsi-anything` as a stdio MCP server in T3 Code's MCP settings (or run
`rsi connect t3-code` for the exact payload):

```json
{
  "mcpServers": {
    "rsi-anything": {
      "command": "npx",
      "args": ["-y", "rsi-anything", "mcp"]
    }
  }
}
```

### Skill & multi-agent review setup

Install `skills/rsi-anything/` in your active provider's skills folder.
T3 Code pairs naturally with `rsi-anything`'s **`generator != reviewer` rule**:
spawn a builder thread/subagent to produce candidate units and a separate
independent reviewer thread/subagent to run blind A/B evaluation and call
`rsi_review_submit` (or `rsi review submit`).

### CLI fallback

Any worker thread with shell access can drive the full protocol using
`npx -y rsi-anything <cmd> --json` against the shared `.rsi/` directory.
