# Connecting Open-Source Agent Harnesses

Every open-source harness below can drive `rsi-anything` via **MCP (`rsi mcp`)**,
the **portable Agent Skill (`skills/rsi-anything/`)**, or **shell CLI
(`rsi ... --json`)**. Run `npx -y rsi-anything connect <harness>` for a
generated snippet where supported.

---

## OpenCode

**Generate snippet:** `npx -y rsi-anything connect opencode`

### MCP setup (`opencode.json`)

```json
{
  "$schema": "https://opencode.ai/config.json",
  "mcp": {
    "rsi-anything": {
      "type": "local",
      "command": ["npx", "-y", "rsi-anything", "mcp"],
      "enabled": true
    }
  }
}
```

### Skill setup

Place `skills/rsi-anything/` under `.opencode/skills/rsi-anything/` (or refer
to it in `AGENTS.md`).

### CLI fallback

Run `npx -y rsi-anything <cmd> --json` in OpenCode's bash tool.

---

## Cline

**Generate snippet:** `npx -y rsi-anything connect cline`

### MCP setup (`cline_mcp_settings.json`)

```json
{
  "mcpServers": {
    "rsi-anything": {
      "command": "npx",
      "args": ["-y", "rsi-anything", "mcp"],
      "disabled": false
    }
  }
}
```

### Skill / rules setup

Add `skills/rsi-anything/SKILL.md` (or a concise pointer) under `.clinerules/`.

### CLI fallback

Cline's terminal execution tool can call `npx -y rsi-anything <cmd> --json`.

---

## Roo Code

**Generate snippet:** `npx -y rsi-anything connect roo-code`

### MCP setup (`.roo/mcp.json`)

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

Add the skill guidance under `.roo/rules/rsi-anything.md` (or create separate
builder and reviewer custom modes to enforce `generator != reviewer`).

### CLI fallback

Invoke `npx -y rsi-anything <cmd> --json` through Roo Code's command tool.

---

## Goose

**Generate snippet:** `npx -y rsi-anything connect goose`

### MCP setup (`config.yaml`)

```yaml
extensions:
  rsi-anything:
    name: rsi-anything
    type: stdio
    cmd: npx
    args: ["-y", "rsi-anything", "mcp"]
    enabled: true
```

### Skill / instructions setup

Reference `skills/rsi-anything/SKILL.md` from `.goosehints` so Goose loads the
dual-loop workflow on startup.

### CLI fallback

Goose's developer/shell extension can call `npx -y rsi-anything <cmd> --json`.

---

## Zed

**Generate snippet:** `npx -y rsi-anything connect zed`

### MCP setup (`settings.json`)

```json
{
  "context_servers": {
    "rsi-anything": {
      "command": "npx",
      "args": ["-y", "rsi-anything", "mcp"],
      "env": {}
    }
  }
}
```

### Skill / rules setup

Include `skills/rsi-anything/SKILL.md` in Zed's Assistant rules or project
instructions.

### CLI fallback

Use Zed's agent terminal tool to run `npx -y rsi-anything <cmd> --json`.

---

## Aider

Aider does not require MCP—it pairs cleanly with `rsi-anything` via **file-backed
read-only context + CLI execution**.

### Recommended setup (`.aider.conf.yml`)

```yaml
read:
  - skills/rsi-anything/SKILL.md
  - .rsi/LESSONS.md
```

### Typical workflow

```bash
# 1. Inspect current state and compiled guards
npx -y rsi-anything status --json
npx -y rsi-anything guard check --file prompt.txt --scope media --json

# 2. Inside Aider, use /run to execute experiments and log results
/run npx -y rsi-anything run --hypothesis H001 --title "Tune threshold" --patch '{"guided_r": 2}' --exec "node evaluate.mjs" --json
/run npx -y rsi-anything distill
```

---

## OpenHands

OpenHands can connect via either its **stdio MCP configuration** or its bash
runtime.

### MCP setup (`config.toml`)

```toml
[[mcp.stdio_servers]]
name = "rsi-anything"
command = "npx"
args = ["-y", "rsi-anything", "mcp"]
```

### Skill / microagent setup

Copy `skills/rsi-anything/` into `.openhands/microagents/` (or `.openhands/skills/`)
and keep `SKILL.md` frontmatter intact.

### CLI fallback

Inside the sandboxed container terminal:

```bash
npx -y rsi-anything init --template evals --name my-eval
npx -y rsi-anything doctor --json
```

---

## Pi / OMP

Minimalist coding harnesses like **Pi** (which expose a lean 4-tool core: `read`,
`write`, `edit`, `bash`) minimize HarnessTax by skipping bloated tool schemas.
Pair them with `rsi-anything` using **Skill + CLI `--json`** (zero MCP token tax):

### Setup

1. Point the agent prompt/system instructions at `skills/rsi-anything/SKILL.md`
   (or copy it into the agent's skill directory).
2. Let the agent call `npx -y rsi-anything <cmd> --json` directly via `bash`.
3. Persist state in `.rsi/` so fresh sessions resume immediately with
   `rsi status --json` and `rsi distill`.

If your Pi / OMP configuration enables MCP extensions, you can also attach:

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
