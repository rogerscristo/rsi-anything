# Connecting Generic & Custom Agents

Building a custom agent in **Python, TypeScript, Go, Rust**, **LangGraph**,
**CrewAI**, **AutoGen**, or a **CI/CD pipeline**? `rsi-anything` gives you three
clean integration patterns—pick the one that fits your runtime.

Use `npx -y rsi-anything connect generic` to print the quick-reference template.

---

## Option A: Zero-MCP CLI `--json` Protocol (Lowest Overhead)

Every command supports `--dir <path>` and `--json`, making subprocess calls
trivial and deterministic with zero persistent MCP tool-schema overhead.

### Python (`subprocess`)

```python
import json
import subprocess

def rsi(*args: str, workdir: str = ".") -> dict:
    proc = subprocess.run(
        ["npx", "-y", "rsi-anything", *args, "--dir", workdir, "--json"],
        check=False,
        capture_output=True,
        text=True,
    )
    if proc.returncode not in (0, 1):
        raise RuntimeError(f"rsi failed (exit {proc.returncode}): {proc.stderr.strip()}")
    if not proc.stdout.strip():
        raise RuntimeError(f"rsi produced empty stdout (exit {proc.returncode}): {proc.stderr.strip()}")
    return json.loads(proc.stdout)

# 1. Check current state
state = rsi("status")

# 2. Gate a prompt before calling a generator
guard = rsi("guard", "check", "--prompt", "no background music, dry voiceover", "--scope", "media")
assert guard.get("passed", False), f"Guard blocked prompt: {guard}"

# 3. Run one inner-loop hypothesis
result = rsi(
    "run",
    "--hypothesis", "H001",
    "--title", "Lower alpha gamma slightly",
    "--patch", json.dumps({"edge_alpha_gamma": 1.15}),
    "--exec", "node evaluate.mjs",
)
print(result)
```

### TypeScript (`node:child_process`)

```ts
import { execFileSync } from "node:child_process";

export function rsi<T = unknown>(args: string[], dir = "."): T {
  let stdout: string;
  try {
    stdout = execFileSync(
      "npx",
      ["-y", "rsi-anything", ...args, "--dir", dir, "--json"],
      { encoding: "utf8" }
    );
  } catch (err: unknown) {
    const e = err as { status?: number; stdout?: string; stderr?: string };
    // Exit code 1 means a guardrail, doctor, review, or candidate check returned JSON failure.
    if (e.status === 1 && e.stdout?.trim()) {
      stdout = e.stdout;
    } else {
      throw new Error(`rsi failed (exit ${e.status ?? "unknown"}): ${e.stderr ?? ""}`);
    }
  }
  return JSON.parse(stdout) as T;
}

const guard = rsi<{ passed?: boolean }>(
  ["guard", "check", "--prompt", "no background music, dry voiceover", "--scope", "media"]
);
if (!(guard.passed ?? false)) {
  throw new Error(`Guard blocked prompt: ${JSON.stringify(guard)}`);
}
```

### Shell / CI Pipeline (e.g., GitHub Actions, Buildkite)

```bash
npx -y rsi-anything guard check --file prompts/clip_03_v2.txt --scope media --json
npx -y rsi-anything run --hypothesis CI-001 --title "Verify candidate config" --exec "node evaluate.mjs" --json
npx -y rsi-anything doctor --json
```

---

## Option B: Raw Stdio JSON-RPC 2.0 MCP Client

When your framework already speaks MCP (or you want typed tool calls), spawn
`npx -y rsi-anything mcp` and exchange newline-delimited JSON-RPC 2.0 messages
over stdin/stdout.

### Available MCP Tools (9 Tools)

- `rsi_init`
- `rsi_status`
- `rsi_guard_compile`
- `rsi_guard_check`
- `rsi_defect_capture`
- `rsi_defect_advance`
- `rsi_run_iteration`
- `rsi_review_submit`
- `rsi_distill`

### Minimal Handshake & Tool Call Examples

1. **Initialize session:**
   ```json
   {"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"2024-11-05","capabilities":{},"clientInfo":{"name":"custom-agent","version":"0.1.0"}}}
   ```
2. **Send initialized notification:**
   ```json
   {"jsonrpc":"2.0","method":"notifications/initialized","params":{}}
   ```
3. **List tools:**
   ```json
   {"jsonrpc":"2.0","id":2,"method":"tools/list","params":{}}
   ```
4. **Call `rsi_status`:**
   ```json
   {"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"rsi_status","arguments":{}}}
   ```

### Python Minimal Client Sketch

```python
import json
import subprocess

proc = subprocess.Popen(
    ["npx", "-y", "rsi-anything", "mcp"],
    stdin=subprocess.PIPE,
    stdout=subprocess.PIPE,
    text=True,
    bufsize=1,
)

def send(msg: dict) -> None:
    assert proc.stdin is not None
    proc.stdin.write(json.dumps(msg) + "\n")
    proc.stdin.flush()

def recv() -> dict:
    assert proc.stdout is not None
    return json.loads(proc.stdout.readline())

send({
    "jsonrpc": "2.0",
    "id": 1,
    "method": "initialize",
    "params": {
        "protocolVersion": "2024-11-05",
        "capabilities": {},
        "clientInfo": {"name": "python-custom-agent", "version": "0.1.0"},
    },
})
print("init:", recv())
send({"jsonrpc": "2.0", "method": "notifications/initialized", "params": {}})
send({"jsonrpc": "2.0", "id": 2, "method": "tools/list", "params": {}})
print("tools:", len(recv()["result"]["tools"]))
proc.terminate()
```

### Multi-Agent Framework Mapping (LangGraph / CrewAI / AutoGen)

- **Generator node/agent:** calls `rsi_guard_check` before generating, produces candidate unit, writes evidence path.
- **Evaluator node:** runs deterministic `evaluate.mjs` via `rsi_run_iteration` (or CLI `rsi run --exec`).
- **Defect ratchet node:** logs recurring failures with `rsi_defect_capture`, compiles guards with `rsi_guard_compile`, advances stages with `rsi_defect_advance`.
- **Independent reviewer node:** uses a separate model/persona identity and calls `rsi_review_submit` (`generator != reviewer`).
- **Distiller node:** runs `rsi_distill` at cycle end to update `.rsi/LESSONS.md`.

---

## Option C: System-Prompt `SKILL.md` Injection + File-Backed `.rsi/` State

For lightweight agents or batch workers without MCP or custom wrappers:

1. Inject the contents of [`skills/rsi-anything/SKILL.md`](../../skills/rsi-anything/SKILL.md)
   into the agent's system prompt (load `skills/rsi-anything/references/*.md`
   only when the matching task arises).
2. Mount the workspace containing `.rsi/` (`config.json`, `best_config.json`,
   `defects.json`, `ledger.jsonl`, `reviews.json`, `next_gen_patches.json`,
   `RSI_LOG.md`, `LESSONS.md`).
3. Give the agent a shell tool so it can run `npx -y rsi-anything <cmd> --json`
   and write/verify evaluator scripts.
4. Start each fresh loop iteration with `rsi status --json` and the latest
   `.rsi/LESSONS.md`—no long chat history needed.
