<p align="center">
  <img src="./assets/hero-banner.png" alt="rsi-anything — Dual-Loop Recursive Self-Improvement for Any AI Workflow" width="100%" />
</p>

<h1 align="center">rsi-anything <small>v0.3.0</small></h1>

<p align="center">
  <strong>Teach AI agents to learn from their own mistakes and prove every improvement on disk.</strong><br />
  One engine (CLI, MCP server, and portable Agent Skill) that turns trial-and-error into permanent rules, hard checks, targeted fixes, and verified results.
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-0284c7.svg" alt="MIT License" /></a>
  <a href="https://www.npmjs.com/package/rsi-anything"><img src="https://img.shields.io/npm/v/rsi-anything.svg?color=cb3837" alt="npm version" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-16a34a.svg" alt="Node >= 20" />
  <img src="https://img.shields.io/badge/MCP-9%20tools%20(6%2C112%20B)-7c3aed.svg" alt="MCP Compatible" />
  <img src="https://img.shields.io/badge/tests-74%2F74%20passing-16a34a.svg" alt="74/74 Tests Passing" />
  <a href="https://glama.ai/mcp/servers/rogerscristo/rsi-anything"><img src="https://glama.ai/mcp/servers/rogerscristo/rsi-anything/badges/score.svg" alt="Glama MCP Server" /></a>
  <img src="https://img.shields.io/badge/Agent%20Skills-SKILL.md-ea580c.svg" alt="Agent Skills Compatible" />
  <img src="https://img.shields.io/badge/benchmarks-18%20open--ended-16a34a.svg" alt="18 Open-Ended Benchmarks" />
  <img src="https://img.shields.io/badge/examples-10%20smoke%20demos-0284c7.svg" alt="10 Smoke Demos" />
  <a href="https://github.com/rogerscristo/rsi-anything/actions/workflows/ci.yml"><img src="https://github.com/rogerscristo/rsi-anything/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
</p>

---

## Install & Run

Requires **Node.js >= 20**. Zero API keys, zero daemon, zero database.

```bash
# Run directly with npx (no install needed)
npx -y rsi-anything --help
npx -y rsi-anything init --name my-pipeline

# Or install the CLI globally (`rsi` and `rsi-anything` commands)
npm install -g rsi-anything
rsi --help

# Start the compact 9-tool stdio MCP server (6,112 B schema) or print a harness config
npx -y rsi-anything mcp
npx -y rsi-anything connect claude-code   # also: cursor, codex, opencode, cline, windsurf, etc.
```

> **Agent Skill (`SKILL.md`):** Copy [`skills/rsi-anything/`](./skills/rsi-anything/) into your agent's skills directory, or jump straight to [Quickstart (60 Seconds)](#quickstart-60-seconds) and [One Engine, Every Harness](#one-engine-every-harness) below.

---

## What's New in `v0.3.0` (Zero New npm Dependencies)

`rsi-anything` v0.3.0 keeps the exact same minimal dependency footprint (`@modelcontextprotocol/sdk` and `zod` only — **0 new npm dependencies**), passes **`74/74`** unit tests, and ships the paper-driven upgrades from our empirical study ([`paper/PAPER.md`](./paper/PAPER.md)):

- **Zero-Dependency Multi-Island Quality-Diversity Evolution (`rsi evolve`):**
  Initialize diverging islands (`rsi evolve init --islands 3 --strategies "algo;speed;simplify"`), evaluate candidates per island (`rsi run --island <id>`), select Pareto-diverse crossover parents with a synthesis brief (`rsi evolve select`), and restore any island's best snapshot (`rsi evolve checkout <islandId>`) — built for tight evaluation budgets (`B = 10`). Across 12 `evo-rsi` runs (`Claude Sonnet 5.5` & `SubQ Savant 1.4` on `circle-packing-lshape` and `agent-tool-router`), **12/12 (100%)** achieved valid unseen selections.
- **Zero-Dependency Two-Stage Neuro-Symbolic Guard Cascade (`rsi guard check`):**
  A `< 1 ms` deterministic Stage-1 pre-filter (`96.0%` recall, `0` tokens, `23.33%` FPR on 300 unseen prompts) escalates flagged prompts to a direct affirmative-stance Stage-2 local Ollama critic (`--critic-url http://127.0.0.1:11434/api/chat --critic-model qwen2.5:3b`) or custom command (`--critic-cmd`), with `--cascade-mode <triggered|ambiguous|always>`. On 300 unseen prompts (Sets B, C, D) with `Qwen 2.5 3B`, the cascade cut FPR from **`23.33% → 0.00%`** (`100.0%` precision, `86.0%` recall, **`92.47%` F1**, `0` API cost).
- **Continuous Phase-I Feasibility Margin (`REPAIR_KEEP`):**
  When no feasible incumbent exists yet, `rsi run` tracks `.rsi/best_repair.json` and advances on fewer failed guardrails, then smaller `violationMagnitude`, then higher score.
- **Atomic `--track` Snapshots, Auto-Revert & Branching:**
  Snapshot tracked files atomically on promotion (`--track policy.mjs`), auto-revert on veto (disable with `--no-auto-revert`), and branch from any Pareto elite (`rsi frontier --select-diverse`, `rsi run --from-iter <N|best|repair>`, or `rsi checkout <iter|best|repair>`).
- **Idempotent `--auto-defect` & Atomic `defect verify`:**
  Auto-capture guardrail failures into `defects.json` (and reopen previously verified defects with `recurrenceCount` on regression), or fast-forward a defect to `verified` in one call (`rsi defect verify DEF-001 --gate <name> --evidence "green"`).
- **Tri-State Guard Verdicts (`pass` / `needs_semantic_review` / `block`, `--advisory`):**
  Surface ambiguous negation/contrast cases cleanly instead of silently blocking, and pass `--advisory` to warn without failing CI.
- **Compact 9-Tool MCP Server (`6,112 B` schema):**
  Down from `10,138 B` in v0.2.0 (archived as `v2.2.0-paper`; ~`40%` smaller static schema footprint) while supporting `fromIter`, `trackedFiles`, `autoDefect`, `verifyAll`, `includeFrontier`, `advisory`, and Stage-2 critic flags.

```bash
# Multi-island quality-diversity evolution (B = 10)
rsi evolve init --islands 3 --strategies "algo;speed;simplify" --track policy.mjs
rsi run --island island-1 --exec "node evaluate.mjs"
rsi evolve status
rsi evolve select --json              # diverse Pareto parents + synthesis brief
rsi evolve checkout island-2          # restore island-2 best snapshot

# Two-stage neuro-symbolic guard cascade (local Ollama, $0 API cost)
rsi guard check --file prompt.txt \
  --critic-url http://127.0.0.1:11434/api/chat \
  --critic-model qwen2.5:3b \
  --cascade-mode triggered

# Atomic tracked snapshots, auto-defect capture, and one-step defect verify
rsi init --template general --track policy.mjs --auto-defect
rsi run --baseline --exec "node evaluate.mjs"
rsi defect verify DEF-001 --gate runtime_under_5s --evidence "green"
rsi guard check --prompt "Dry voiceover, no background music." --advisory
```

---

## What Is `rsi-anything`? (In Plain English)

Modern AI coding agents already know an astonishing amount—how to write Augmented Lagrangian solvers, draw pixel-art animations in Aseprite, synthesize 4-channel chiptunes, or tune BM25 retrieval. The bottleneck is rarely missing knowledge; it is **disciplined feedback**.

Ask an agent to iterate on an algorithm, animate a sprite, tune a RAG pipeline, or parse messy invoices, and four predictable things go wrong:

1. **It forgets.** Tomorrow's run repeats the exact bug you already fixed yesterday.
2. **It cheats or breaks hard constraints.** A naive score-only loop chases a higher number right over a cliff—making a 2048 bot score `170k` by blowing a `5s` latency SLA (`86s`), or making audio louder until it clips.
3. **It gets trapped on a single scalar or local optimum.** It either locks into a dead-end basin or throws away a `44×` faster exact solver (or `6×` leaner RAG pipeline) because it tied the top score.
4. **It throws away good work.** Fixing one broken frame, scene, or parser edge case rewrites everything that already worked.

**`rsi-anything` gives any AI agent a durable lab notebook, hard vetoes, and a read-only Pareto frontier inside `.rsi/`:**

- **One hypothesis at a time** against a real, deterministic script (`rsi run --exec`).
- **Hard non-circular guardrails** that automatically veto and revert any change breaking a rule—even if the main score jumped.
- **Secondary tie-breakers & multi-branch lineage** (`--tie-break-min`, `--parent <iter>`, `rsi frontier`) to escape local optima and optimize speed/size once the primary score peaks—without adding an LLM runner or API keys.
- **5-stage defect memory** (`defects.json` + `guard compile/check`) that turns every recurring failure into a permanent pre-flight rule.
- **Surgical unit fixes & independent review** (`faultUnits` + `generator != reviewer`) so the agent never grades its own homework.

It works for **anything you can measure with a script or inspect visually/audibly**: algorithms, Aseprite pixel-art animations, procedural shaders, 8-bit chiptunes, RAG search, document extraction, tool routers, ML training loops, and web UI.

---

## Why Dual-Loop RSI?

> **Prompting alone repeats mistakes. Naive scalar loops silently break SLAs.**
> Real Recursive Self-Improvement pairs an **inner keep/revert + Pareto frontier loop** with an **outer defect-memory ratchet**, hard non-circular guardrails, surgical unit repair, and independent review.

In our controlled same-model ablation on `2048-policy` (`grok-4.5`), blind Best-of-5 one-shot scored `14,316`, a naive score-only loop drifted into invalid `>5s` space (`10,192` best valid), and **`rsi-anything` reached `59,080` valid (`4.13×` over one-shot, `5.80×` over the naive loop)**—all using plain, git-friendly files under `.rsi/`, zero API lock-in, a **CLI (`--json`)**, a lean **9-tool MCP server**, and a portable **Agent Skill (`SKILL.md`)**.

---

## Architecture: The Dual Loop

<p align="center">
  <img src="./assets/diagrams/dual-loop.png" alt="Dual-Loop RSI Architecture: Inner Loop parameter and code tuning alongside Outer Loop defect memory feeding .rsi/ durable state" width="680" />
</p>

<details>
<summary>View Mermaid source</summary>

```mermaid
flowchart TB
  H(["One Hypothesis"]) --> E["Deterministic Evaluator"]

  subgraph Inner["Inner Loop · Parameter & Code Tuning"]
    G{"Hard Guardrails<br/>Pass?"}
    G -- "No (Veto)" --> R["Revert"]
    G -- "Yes & Score Up" --> K["Promote Best"]
  end

  subgraph Outer["Outer Loop · Defect Memory"]
    D["Capture Defect &<br/>Compile Guard"]
    D --> S["Repair faultUnits Only"]
    S --> V["Independent Review"]
  end

  subgraph State[".rsi/ Durable State"]
    CFG[("best_config.json")]
    LED[("ledger.jsonl &<br/>reviews.json")]
    DEF[("defects.json &<br/>LESSONS.md")]
  end

  E --> G
  E -. "Outer flaw" .-> D
  K --> CFG
  K --> LED
  R --> LED
  D --> DEF
  V --> LED
  V --> DEF

  style Inner fill:#0d1b2a,stroke:#38bdf8,stroke-width:1.5px,color:#bae6fd
  style Outer fill:#1a1333,stroke:#a78bfa,stroke-width:1.5px,color:#ddd6fe
  style State fill:#111827,stroke:#475569,stroke-width:1.5px,color:#cbd5e1

  classDef inner fill:#0f2942,stroke:#38bdf8,stroke-width:1.5px,color:#e0f2fe
  classDef outer fill:#241942,stroke:#a78bfa,stroke-width:1.5px,color:#ede9fe
  classDef state fill:#162033,stroke:#64748b,stroke-width:1.5px,color:#e2e8f0
  classDef good fill:#063b2d,stroke:#10b981,stroke-width:1.8px,color:#d1fae5
  classDef veto fill:#3f131a,stroke:#f87171,stroke-width:1.8px,color:#fee2e2
  classDef gate fill:#33240c,stroke:#f59e0b,stroke-width:1.5px,color:#fef3c7

  class H,E inner
  class G gate
  class K,V good
  class R veto
  class D,S outer
  class CFG,DEF,LED state
```

</details>

- **Inner loop** tunes numeric parameters (`guided_r`, thresholds, weights, policy caps) one hypothesis at a time and promotes only when **every** hard guardrail passes.
- **Outer loop** handles structural flaws that knobs cannot fix—locking the root cause into compiled guards, patching **only** the failing units, and requiring an independent reviewer (`generator != reviewer`).

---

## The 5-Step Closed-Loop Defect Ratchet

Every recurring failure moves strictly forward through a one-way ratchet in `.rsi/defects.json`:

<p align="center">
  <img src="./assets/diagrams/defect-ratchet.png" alt="5-Step Closed-Loop Defect Ratchet: Capture open, Sweep swept, Guard guarded, Gate gated, Fix and Review verified" width="100%" />
</p>

<details>
<summary>View Mermaid source</summary>

```mermaid
flowchart LR
  S1(["1. Capture<br/>open"]) --> S2(["2. Sweep<br/>swept"])
  S2 --> S3(["3. Guard<br/>guarded"])
  S3 --> S4(["4. Gate<br/>gated"])
  S4 --> S5(["5. Fix & Review<br/>verified"])

  classDef s1 fill:#3f131a,stroke:#f87171,stroke-width:1.6px,color:#fee2e2
  classDef s2 fill:#33240c,stroke:#f59e0b,stroke-width:1.6px,color:#fef3c7
  classDef s3 fill:#241942,stroke:#a78bfa,stroke-width:1.6px,color:#ede9fe
  classDef s4 fill:#0f2942,stroke:#38bdf8,stroke-width:1.6px,color:#e0f2fe
  classDef s5 fill:#063b2d,stroke:#10b981,stroke-width:2px,color:#d1fae5

  class S1 s1
  class S2 s2
  class S3 s3
  class S4 s4
  class S5 s5
```

</details>

1. **Capture (`open`):** Log exact root cause, severity, affected units, and positive/negative guard rules.
2. **Retroactive Sweep (`swept`):** Check every *existing* sibling unit for the same root cause.
3. **Seal Guardrail (`guarded`):** Compile into `.rsi/next_gen_patches.json` and run negation-aware `rsi guard check` before calling any generator.
4. **Upgrade Gate (`gated`):** Add a deterministic check so the regression fails automatically if it returns.
5. **Targeted Fix & Independent Review (`verified`):** Repair only the failing units and log an independent `PASS` (`generator != reviewer`).

---

## Real Unscripted Agent Benchmarks (`challenges/`)

Unlike scripted toy demos that toggle pre-written flags, `challenges/` follows the [`autoresearch`](https://github.com/karpathy/autoresearch) and [`ShinkaEvolve`](https://github.com/SakanaAI/ShinkaEvolve) benchmark format: a **read-only verifier (`evaluate.mjs`)**, a **naive seed file (`seed.mjs`)**, and a **`program.md`** you hand directly to any coding agent (Claude Code, Codex, Cursor, OpenCode, Antigravity).

Below are three **real, unscripted autonomous runs** executed with `rsi run` + `rsi plot` (starting from the naive seeds, with zero pre-scripted winning code):

### 1. Circle Packing (`n = 26` in Unit Square) — `2.166667 → 2.635983`

Inspired by AlphaEvolve and ShinkaEvolve (`~2.635` reference frontier). In 10 real iterations (`5` kept, `4` reverted/escalated), the agent evolved pure zero-dependency Node.js from a uniform 6×5 grid (`56.72%` coverage) through hexagonal lattices, Adam continuation, and Augmented Lagrangian + exact LP Newton polish (`86.27%` coverage, `0` overlaps, `1.08s` runtime):

<p align="center">
  <img src="./challenges/circle-packing/results/staircase.svg" alt="Circle Packing n=26 autonomous RSI staircase progression" width="100%" />
</p>

<p align="center">
  <img src="./challenges/circle-packing/results/before_packing.svg" alt="Seed 6x5 grid packing (2.166667)" width="48%" />
  <img src="./challenges/circle-packing/results/after_packing.svg" alt="Agent-discovered packing (2.635983)" width="48%" />
</p>

Reproduce or verify the discovered solution in 2 lines (zero dependencies):

```bash
cd challenges/circle-packing && cp results/discovered_solution.mjs solution.mjs && node evaluate.mjs
# Reset to the naive seed to run your own agent on program.md:
cp seed.mjs solution.mjs && rm -rf out
```

### 2. 2048 AI Policy (Held-Out Validation Seeds) — `2,533 → 88,302` (`34.9×`)

Scored strictly on **10 unseen held-out validation seeds** under a hard `runtime_under_5s` guardrail (`20` full games in `< 5s`). Notice the red `veto` markers in iterations 8–10: the agent achieved `119,536`, `112,820`, and `96,613`, and `rsi run` **automatically vetoed and reverted all three** because they exceeded `5.0s`—forcing the agent to engineer a fast hybrid transposition-table expectimax policy (`88,302` mean, `100%` reaching `2048`, `30%` reaching `8192`, in `3.32s`):

<p align="center">
  <img src="./challenges/2048-policy/results/staircase.svg" alt="2048 AI Policy autonomous RSI staircase progression with runtime_under_5s vetoes" width="100%" />
</p>

Reproduce or verify the discovered policy in 2 lines:

```bash
cd challenges/2048-policy && cp results/discovered_policy.mjs policy.mjs && node evaluate.mjs
# Reset to the naive seed to run your own agent on program.md:
cp seed.mjs policy.mjs && rm -rf out
```

### 3. AuroraDB Held-Out RAG — `33.33 → 100.00` (`valRecall@3: 33.33% → 100%`)

Scored blindly on **15 unseen held-out questions** (`val_qa.json` never read or leaked into `out/train_traces.json`) under a hard `context_budget_ok <= 1500` chars guardrail. In 10 iterations, `H001` jumped straight to `100.00` (`valMRR = 1.0000`, `954.2` avg context chars), while `H002` (whole-document chunking, `3,529.2` chars) triggered a real `context_budget_ok` guardrail veto logged in defect memory as `DEF-001`:

<p align="center">
  <img src="./challenges/rag-heldout/results/staircase.svg" alt="AuroraDB Held-Out RAG autonomous RSI staircase progression" width="100%" />
</p>

Reproduce or verify the discovered pipeline in 2 lines:

```bash
cd challenges/rag-heldout && cp results/discovered_pipeline.mjs pipeline.mjs && node evaluate.mjs
# Reset to the naive seed to run your own agent on program.md:
cp seed.mjs pipeline.mjs && rm -rf out
```

### All 18 Open-Ended Benchmarks

| Category | Challenge | What the Agent Mutates | Read-Only Verifier & Hard Guardrails | Baseline / Recorded Run |
| --- | --- | --- | --- | --- |
| **Visual & Creative RSI** | [`challenges/pelican-bicycle-sprite/`](./challenges/pelican-bicycle-sprite/) | `draw_pelican.lua` | Real Aseprite 8-frame `64×64` animation, `palette_discipline`, `non_static_animation`, `loop_continuity` + visual review | **`34.75 → 100.00`** (`5/5` guardrails, `REV-001 PASS`) |
| **Visual & Creative RSI** | [`challenges/camel-bicycle-style-transfer/`](./challenges/camel-bicycle-style-transfer/) | `draw_camel.lua` | Style-transfer from Pelican onto Camel (`64×64` Aseprite loop, `17` shared palette colors, `5` guardrails) + visual review | **`34.08 → 100.00`** (`5/5` guardrails, `REV-001 PASS`) |
| **Visual & Creative RSI** | [`challenges/isometric-diorama-aseprite/`](./challenges/isometric-diorama-aseprite/) | `draw_diorama.lua` | Real Aseprite 8-frame `96×96` isometric floating island campfire, `palette_discipline`, `loop_continuity` + visual review | **`32.31 → 99.86`** (`5/5` guardrails, `REV-001 PASS`) |
| **Visual & Creative RSI** | [`challenges/shader-art-loop/`](./challenges/shader-art-loop/) | `shader.mjs` | Pure-JS 16-frame `160×120` seamless shader loop (`valid_rgb_bounds`, `seamless_loop_continuity`, `<5s`) + visual review | **`30.41 → 100.00`** (`4/4` guardrails, `75.7 ms`, `REV-001 PASS`) |
| **Visual & Creative RSI** | [`challenges/chiptune-synth-rsi/`](./challenges/chiptune-synth-rsi/) | `compose.mjs` | Pure-JS 8s 4-channel NES/GameBoy `.wav` synth (`zero_clipping`, `no_dc_offset`, `seamless_audio_loop`, `<5s`) + spectrogram QA | **`13.97 → 100.00`** (`5/5` guardrails, `17.4 ms`, `REV-001 PASS`) |
| **Algorithmic Discovery** | [`challenges/circle-packing/`](./challenges/circle-packing/) | `solution.mjs` | `exact_count_26`, `inside_unit_square`, `zero_overlap`, `runtime_under_5s`, live SVG | **`2.166667 → 2.635983`** (`156 ms` in v0.2, `6.9×` faster) |
| **Algorithmic Discovery** | [`challenges/circle-packing-lshape/`](./challenges/circle-packing-lshape/) | `solution.mjs` | Zero-contamination L-shape + pillar obstacle, `6` hard guardrails, live SVG | **`1.857143 → 2.267776`** (`84.64%` area; `grok-4.5`: `2.2552` in `286 ms`) |
| **Algorithmic Discovery** | [`challenges/2048-policy/`](./challenges/2048-policy/) | `policy.mjs` | 10 unseen val seeds, `zero_illegal_moves`, `runtime_under_5s`, `generalizes_to_val` | **`2,533 → 97,728`** (`38.6×`, `100%` `2048`, `4` vetoes) |
| **Algorithmic Discovery** | [`challenges/heilbronn-triangle/`](./challenges/heilbronn-triangle/) | `solution.mjs` | `n = 11` in unit-area triangle, `inside_unit_triangle`, `runtime_under_5s`, live SVG | **`0.014907 → 0.036530`** (`100.1%` of `0.0365` ref, `188 ms`) |
| **Algorithmic Discovery** | [`challenges/tsptw/`](./challenges/tsptw/) | `solver.mjs` | 10 unseen val seeds, `valid_tour`, `zero_missed_windows`, `runtime_under_5s`, live SVG | **`12.1882 → 18.5030`** (exact opt in **`9.58 ms`**, `44×` faster) |
| **Algorithmic Discovery** | [`challenges/lossless-compression/`](./challenges/lossless-compression/) | `codec.mjs` | Held-out mixed corpus, `bit_exact_roundtrip`, `no_builtin_zlib_cheat`, `runtime_under_5s` | **`1.0019× → 9.9006×`** (`PPM-SEE + BWT`, `208 ms`) |
| **Algorithmic Discovery** | [`challenges/atcoder-heuristic/`](./challenges/atcoder-heuristic/) | `solver.mjs` | 12×12 grid routing on 10 unseen val seeds, `valid_actions`, `within_step_limit`, `runtime_under_5s` | **`1,877.3 → 4,583.0`** (`100%` delivered, beam + LNS) |
| **Outer-Loop / Defect Ratchet** | [`challenges/rag-heldout/`](./challenges/rag-heldout/) | `pipeline.mjs` | 15 unseen val questions, `context_budget_ok <= 1500`, `zero_empty_chunks` | **`33.33 → 100.00`** (**`158.2` chars** in v0.2, `6×` leaner) |
| **Outer-Loop / Defect Ratchet** | [`challenges/structured-extraction/`](./challenges/structured-extraction/) | `extractor.mjs` | 18 unseen invoices/receipts, `schema_valid`, `zero_hallucinated_currency_or_ids`, `arithmetic_consistency_rate`, 6 `faultUnits` | **`60.17 → 100.00`** (`2/4 → 4/4` guardrails, 6 defects verified) |
| **Outer-Loop / Defect Ratchet** | [`challenges/agent-tool-router/`](./challenges/agent-tool-router/) | `router.mjs` | 24 unseen traces, `zero_unauthorized_destructive_actions`, `zero_pii_leak_in_args`, 6 `faultUnits` + `promptPatch` | **`61.49 → 100.00`** (`2/4 → 4/4` guardrails, 6 defects verified) |
| **External Coding & ML Wrappers** | [`challenges/coding-scaffold-eval/`](./challenges/coding-scaffold-eval/) | `scaffold.mjs` | Sandboxed `node:vm` pass@1 on 18 unseen problems + `--dataset` MBPP/HumanEval/LiveCodeBench JSONL | **`38.89% → 88.89%`** val pass@1 (`46.8 ms`) |
| **External Coding & ML Wrappers** | [`challenges/prompt-evolution-eval/`](./challenges/prompt-evolution-eval/) | `workflow.mjs` + `prompt.md` | Offline math/2-hop QA + live OpenAI-compatible API & `--dataset` GSM8K/HotpotQA/BBEH JSONL | **`11.11% → 66.67%`** val exact match (`100%` train) |
| **External Coding & ML Wrappers** | [`challenges/tiny-ml-autoresearch/`](./challenges/tiny-ml-autoresearch/) | `train.mjs` or `train.py` | Fixed `wall_clock_under_5s` val BPC (`autoresearch`-style) in pure Node.js or `--python` (PyTorch/MLX) | **`4.6510 → 8.5074`** (`val_bpc: 5.35 → 1.49`, `-72.1%`) |

### How `rsi-anything` Compares to Similar Tools

<p align="center">
  <img src="./assets/diagrams/benchmark-comparison-index.png" alt="RSI-Anything v2 Benchmark & Competitor Comparison Index: Quality vs Sample Efficiency scatter plot, Same-Model 2048 Ablation, Zero-Contamination L-Shape Circle Packing, and Framework Comparison Matrix" width="100%" />
  <br />
  <em>Controlled ablations, zero-contamination geometry tests, and sample-efficiency comparison against published baselines. Raw JSON logs live in <a href="./experiments/"><code>experiments/</code></a>.</em>
</p>

| Dimension | `autoresearch` | `OpenEvolve` / `ShinkaEvolve` | `GEPA` / `DSPy` / `TextGrad` | **`rsi-anything` v0.3.0** |
| --- | --- | --- | --- | --- |
| Primary domain | Single-file ML training (`train.py`) | Python algorithmic discovery | LLM prompt & program optimization | **Any measurable workflow** (code, Aseprite sprites, shaders, audio, RAG, ops) |
| Requires its own LLM runner / API keys? | No (uses your coding agent) | Yes (Python orchestrator + API keys) | Yes (Python SDK + API keys) | **No** (plugs into any agent harness via CLI, compact 9-tool MCP, or `SKILL.md`) |
| Hard non-circular guardrail vetoes | Single scalar (`val_bpb`) + crash revert | Fitness penalty / validity check | Metric function | **First-class hard guardrails** + Phase-I `REPAIR_KEEP` margin & `--track` auto-revert |
| Defect memory & pre-flight prompt linting | `results.tsv` only | Evolutionary archive | Reflection traces | **5-stage defect registry (`defects.json`)** + `--auto-defect`, tri-state `guard check`, & local Stage-2 critic cascade |
| Surgical sub-unit repair & independent review | Full-file git commit/reset | Full-program mutation | Prompt variable update | **Unit-level `faultUnits` + `generator != reviewer` SHA-256 review ledger** |
| Pareto frontier & multi-branch lineage | Single branch (`results.tsv`) | Islands / MAP-Elites | Reflective Pareto | **`rsi evolve` multi-island QD + `rsi frontier --select-diverse` + `--from-iter` / `--parent`** |
| Built-in staircase visualization | External notebook / script | Custom plots | External plots | **Built-in zero-dep `rsi plot`** |

#### Controlled Ablation, Multi-Trial Variance & Zero-Contamination Results (`experiments/`)

| Experiment | Model & Condition | Seed / 1st Shot | Selected / Best Valid | Runtime | Key Finding |
| --- | --- | ---: | ---: | ---: | --- |
| **Same-Model Ablation (`2048-policy`)** | `grok-4.5` Blind Best-of-5 One-Shot | `2,533` | `14,316` (`5/5` valid) | `95.4 ms` | Baseline without verifier feedback |
| **Same-Model Ablation (`2048-policy`)** | `grok-4.5` Naive Scalar Loop (no vetoes) | `2,533` | `10,192` valid *(picked `170,721` INVALID @ `8.31s`)* | `84.7 ms` | `5/7` iters breached `<5s` SLA (up to `86s`) |
| **Same-Model Ablation (`2048-policy`)** | `grok-4.5` + **`rsi-anything`** | `2,533` | **`59,080`** valid (`100%` `2048`) | `2,911.7 ms` | **`4.13×`** over one-shot, **`5.80×`** over naive loop's best valid (`2` hard vetoes) |
| **3-Trial Variance (`heilbronn-triangle`)** | `grok-4.5` + **`rsi-anything`** (3 trials) | `0.018265 ± 0.000806` | **`0.036530 ± 0.000000`** (`3/3` trials) | `1.4–40.2 ms` | **`100.08%`** of AlphaEvolve `0.0365` ref across all 3 independent runs (`2.00×` lift) |
| **Zero-Contamination (`circle-packing-lshape`)** | `gemini-helium` Blind Best-of-5 One-Shot | `1.857143` | `2.267124` (`84.50%` area) | `332.2 ms` | Strong frontier model already strong one-shot |
| **Zero-Contamination (`circle-packing-lshape`)** | `gemini-helium` + **`rsi-anything`** | `2.018452` | **`2.267776`** (`84.64%` area) | `3,503.4 ms` | Beats Best-of-5; caught crash veto (`DEF-001`) |
| **Zero-Contamination (`circle-packing-lshape`)** | `grok-4.5` + **`rsi-anything`** | `2.219258` | **`2.255231`** (`84.10%` area) | **`285.9 ms`** | Mid-tier model + `rsi-anything` lands within `0.5%` of frontier Best-of-5 & runs faster |

**Literature context & honest limitations:** On Circle Packing (`n = 26`) and Heilbronn (`n = 11`), `rsi-anything` reached **`2.635983`** (`156 ms`, `12` iters) and **`0.036530`** (`188 ms`, `12` iters) versus AlphaEvolve (`~2.635` / `~0.0365` in 1,000s of evals) and ShinkaEvolve (`~2.63598` in `~150` evals). Faster convergence reflects **both** stronger 2026 coding models and `rsi-anything`'s hard-guardrail + `--parent` frontier discipline; on truly out-of-distribution discovery with weaker models, large-scale population archives (`ShinkaEvolve`, `OpenEvolve`) remain complementary.

---

## In Action: Pelican Riding a Bicycle & Style Transfer in Real Aseprite

<p align="center">
  <img src="./challenges/pelican-bicycle-sprite/results/progression_comparison.gif" alt="Pelican riding a bicycle 4-stage Aseprite RSI progression: H000 Seed (34.8) -> Bike+Wheels (84.8) -> Pelican+IK (91.3) -> Final Polish (100.0)" width="100%" />
  <br />
  <em>4-stage autonomous Aseprite progression drawn from zero via Lua (<code>34.8 → 84.8 → 91.3 → 100.0</code>). Open <a href="./challenges/pelican-bicycle-sprite/results/pelican.aseprite"><code>pelican.aseprite</code></a> directly in Aseprite.</em>
</p>

<p align="center">
  <img src="./challenges/camel-bicycle-style-transfer/results/style_transfer_pair.gif" alt="Animation style transfer from Pelican (100.0) to Camel (100.0) in real Aseprite" width="76%" />
  <br />
  <em><strong>Animation Style Transfer (Pelican → Camel):</strong> Reusing the Pelican's exact palette, 1px indigo outline, vintage teal cruiser, coral scarf, 8-phase rotating wheels, and 2-bone IK pedaling cycle on a new animal (<a href="./challenges/camel-bicycle-style-transfer/"><code>challenges/camel-bicycle-style-transfer/</code></a>, <code>34.08 → 100.00</code>, <code>17</code> shared RGB values).</em>
</p>

<p align="center">
  <img src="./challenges/camel-bicycle-style-transfer/results/progression_comparison.gif" alt="Camel riding a bicycle 4-stage Aseprite style-transfer progression: 34.1 -> 89.6 -> 90.9 -> 100.0" width="100%" />
</p>

See [`challenges/pelican-bicycle-sprite/`](./challenges/pelican-bicycle-sprite/) and [`challenges/camel-bicycle-style-transfer/`](./challenges/camel-bicycle-style-transfer/) for the full Aseprite Lua + visual-review RSI loops:

- **Drawn from zero inside real Aseprite:** Mutates `draw_pelican.lua` / `draw_camel.lua` to build multi-layer `64×64` 8-frame `.aseprite` files, `512×64` sprite sheets, nearest-neighbor GIFs, and `4×2` contact sheets.
- **Hard pixel & animation guardrails:** Enforces `aseprite_export_ok`, `palette_discipline` (`<= 32` crisp colors), `frame_margins_clean`, `non_static_animation`, and `loop_continuity` (smooth frame `7 → 0` wrap-around).
- **Outer-loop defect ratchet + visual review:** Captures visual/animation defects (`DEF-001`–`DEF-004`, ratcheted `open → verified`), reverts regressions cleanly, branches from prior winners via `--parent`, and logs independent visual review (`REV-001 PASS`).

### More Creative Showcases (Isometric Aseprite, Procedural Shaders, 8-Bit Chiptunes)

<p align="center">
  <img src="./challenges/isometric-diorama-aseprite/results/progression_comparison.gif" alt="Isometric floating island campfire diorama 4-stage Aseprite progression: 32.31 -> 61.24 -> 95.59 -> 99.86" width="100%" />
  <br />
  <em><a href="./challenges/isometric-diorama-aseprite/">Isometric Floating Island Campfire</a> in real Aseprite (<code>32.31 → 61.24 → 95.59 → 99.86</code>, <a href="./challenges/isometric-diorama-aseprite/results/diorama.aseprite"><code>diorama.aseprite</code></a>).</em>
</p>

<p align="center">
  <img src="./challenges/shader-art-loop/results/progression_comparison.gif" alt="Pure-JS synthwave 3D shader 4-stage progression: 30.41 -> 79.38 -> 99.75 -> 100.00" width="100%" />
  <br />
  <em><a href="./challenges/shader-art-loop/">Pure-JS Synthwave 3D Shader Loop</a> (<code>30.41 → 79.38 → 99.75 → 100.00</code> in <code>75.7 ms</code>). Also see <a href="./challenges/chiptune-synth-rsi/">8-Bit Chiptune Boss Theme</a> (<code>13.97 → 100.00</code> in <code>17.4 ms</code>, playable <a href="./challenges/chiptune-synth-rsi/results/after_track.wav"><code>after_track.wav</code></a> &amp; <a href="./challenges/chiptune-synth-rsi/results/after_visualizer.mp4"><code>after_visualizer.mp4</code></a>).</em>
</p>

---

## Quickstart (60 Seconds)

Requires **Node.js >= 20**. Run straight from `npx`—no daemon, no database, no API keys required.

```bash
# 1. Initialize .rsi/ state in your workspace
npx -y rsi-anything init --template sprites --name my-pipeline

# 2. Capture a recurring defect with negation-aware guard rules
npx -y rsi-anything defect add \
  --title "Background music bleeds into narration" \
  --category audio \
  --severity high \
  --root-cause "Generator adds ambient bed unless negated" \
  --units "clip_02" \
  --positive "dry studio voiceover only" \
  --negative "no background music" \
  --require "no background music" \
  --forbid "upbeat synth;cinematic score" \
  --scopes "media"

# 3. Compile guards and check a prompt BEFORE spending generation budget
npx -y rsi-anything guard compile --scope media
npx -y rsi-anything guard check --prompt "Dry voiceover, no background music." --scope media

# 4. Run a baseline + single-hypothesis iterations (with tie-breaking & lineage)
npx -y rsi-anything run --hypothesis H000 --title "Baseline" --baseline --exec "node evaluate.mjs"
npx -y rsi-anything run --hypothesis H001 --title "Tighten filter radius" --parent 1 --tie-break-min runtime_ms --patch '{"guided_r": 2}' --exec "node evaluate.mjs"

# 5. Inspect the Pareto frontier, record independent review (generator != reviewer), and distill lessons
npx -y rsi-anything frontier --x runtime_ms --y compositeScore
npx -y rsi-anything review submit \
  --unit "clip_02_v2" \
  --artifact "clip_02_v2.mp4" \
  --generator "media-gen-a" \
  --reviewer "qa-reviewer-b" \
  --verdict PASS \
  --blind-winner B

npx -y rsi-anything distill
npx -y rsi-anything plot --out .rsi/progression.svg
```

> Every command supports `--dir <path>` and `--json`. See your workspace health anytime with `rsi doctor`.
>
> **Note:** `guard check` strips negation clauses heuristically (`never`, `no`, `zero`, `without`, `avoid`, `not` up to the next `,`, `.`, `;`, or newline), so treat it as a fast pre-flight lint rather than a full semantic parser.

### Run from a Local Clone

If you are working from source instead of `npx`:

```bash
git clone https://github.com/rogerscristo/rsi-anything.git && cd rsi-anything
npm ci && npm run build
node dist/cli.js --help
```

### Evaluator Contract (`EvaluationReport`)

`rsi run --exec "<cmd>"` injects three environment variables:
- `RSI_CANDIDATE_CONFIG` — path to a JSON file containing `{ "iteration": 1, "params": { ... }, "paramPatch": { ... } }`.
- `RSI_WORKSPACE` — path to the `.rsi/` workspace directory.
- `RSI_ITERATION` — 1-based iteration number (as a string).

Your evaluator prints JSON to stdout (or writes `--score-file <path>`):

```json
{
  "compositeScore": 89.4,
  "axes": { "edge_crispness": 92.0, "head_alignment": 87.5 },
  "guardrails": [
    { "name": "halo_ok", "passed": true, "measured": 0.008, "threshold": "<= 0.030" }
  ],
  "bottlenecks": [
    {
      "metric": "head_alignment",
      "loopType": "INNER_LOOP_TUNABLE",
      "headroom": 12.5,
      "diagnosis": "Slight horizontal anchor drift.",
      "prescription": "Increase head_x_lock_weight toward 0.82."
    }
  ],
  "graderVersion": "1.0.0"
}
```

---

## One Engine, Every Harness

<p align="center">
  <img src="./assets/diagrams/harness-map.png" alt="rsi-anything Core Engine connecting via CLI, 9-tool MCP Server, and Agent Skill to Proprietary, Open-Source, and Generic CI Agent Harnesses" width="620" />
</p>

<details>
<summary>View Mermaid source</summary>

```mermaid
flowchart TD
  Engine(["rsi-anything Core Engine (.rsi/ state)"])

  subgraph Surfaces["Interfaces"]
    CLI["CLI (--json) · Universal Shell"]
    MCP["MCP Server · 9 Stdio Tools"]
    Skill["Agent Skill · SKILL.md + Refs"]
  end

  subgraph Harnesses["Agent Harnesses"]
    Prop["Proprietary: Claude Code, Cursor, Windsurf, VS Code, Codex, Antigravity, T3 Code"]
    OSS["Open-Source: OpenCode, Cline, Roo Code, Goose, Zed, Aider, OpenHands, Pi"]
    Custom["Generic & CI: Python, TypeScript, Go, Rust, LangGraph, GitHub Actions"]
  end

  Engine --> CLI
  Engine --> MCP
  Engine --> Skill

  CLI --> Custom
  CLI --> OSS
  MCP --> Prop
  MCP --> OSS
  Skill -.-> Prop
  Skill -.-> OSS
  Skill -.-> Custom

  style Surfaces fill:#0f172a,stroke:#334155,stroke-width:1.5px,color:#cbd5e1
  style Harnesses fill:#0f172a,stroke:#334155,stroke-width:1.5px,color:#cbd5e1

  classDef core fill:#063b2d,stroke:#10b981,stroke-width:2px,color:#d1fae5
  classDef cli fill:#0f2942,stroke:#38bdf8,stroke-width:1.6px,color:#e0f2fe
  classDef mcp fill:#241942,stroke:#a78bfa,stroke-width:1.6px,color:#ede9fe
  classDef skill fill:#33240c,stroke:#f59e0b,stroke-width:1.6px,color:#fef3c7
  classDef target fill:#162033,stroke:#64748b,stroke-width:1.5px,color:#e2e8f0

  class Engine core
  class CLI cli
  class MCP mcp
  class Skill skill
  class Prop,OSS,Custom target
```

</details>

Generate a ready-to-paste config snippet for your harness with one command:

```bash
npx -y rsi-anything connect <harness>
```

Or drop the stdio MCP command into any MCP-compatible client:

```bash
npx -y rsi-anything mcp
```

| Harness Category | Included Guides | Supported Harnesses |
| --- | --- | --- |
| **Proprietary** | [`docs/harnesses/PROPRIETARY.md`](./docs/harnesses/PROPRIETARY.md) | Claude Code, Claude Desktop, Cursor, Windsurf, VS Code / Copilot, Codex CLI, Antigravity, T3 Code |
| **Open-Source** | [`docs/harnesses/OPENSOURCE.md`](./docs/harnesses/OPENSOURCE.md) | OpenCode, Cline, Roo Code, Goose, Zed, Aider, OpenHands, Pi / OMP |
| **Generic / Custom** | [`docs/harnesses/GENERIC.md`](./docs/harnesses/GENERIC.md) | Python, TypeScript, Go, Rust, LangGraph, CrewAI, AutoGen, CI/CD, raw JSON-RPC 2.0 |

### 9 MCP Tools (`6,112 B` Compact Schema)

`rsi_init` · `rsi_status` · `rsi_guard_compile` · `rsi_guard_check` · `rsi_defect_capture` · `rsi_defect_advance` · `rsi_run_iteration` · `rsi_review_submit` · `rsi_distill`

**CLI-only commands:** `evolve` (`init|status|select|checkout`), `checkout`, `defect verify`, `defect list`, `frontier` / `archive`, `plot`, `doctor`, `review list`, and `connect` (run via `rsi <cmd>` / `npx -y rsi-anything <cmd>`).

### Try the MCP Server on Glama

`rsi-anything` is listed on the [Glama MCP Server Directory](https://glama.ai/mcp/servers/rogerscristo/rsi-anything), where you can:

- browse the server's 9 MCP tools and check its quality score
- test the server online before installing using [MCP Inspector](https://glama.ai/mcp/inspector)

<a href="https://glama.ai/mcp/servers/rogerscristo/rsi-anything">
  <img width="380" height="200" src="https://glama.ai/mcp/servers/rogerscristo/rsi-anything/badge" alt="rsi-anything MCP server on Glama" />
</a>

---

## Format Tradeoffs

Full engineering breakdown: [`docs/FORMAT_TRADEOFFS.md`](./docs/FORMAT_TRADEOFFS.md)

| Approach | Token Overhead | Determinism | Portability | Best Fit |
| --- | --- | --- | --- | --- |
| **Skill-only** (`SKILL.md`) | Very low | Weak | Very high | Guidance only (not a hard ratchet) |
| **MCP-only** (`rsi mcp`) | Low (9 tools) | Strong | High | IDE & desktop agents without shell tools |
| **CLI-only** (`rsi --json`) | Near zero | Strong | Universal | Minimalist harnesses (Pi, Aider, Codex) & CI |
| **Hybrid** (Skill + CLI/MCP) | Low | Strong | High | Production RSI & multi-agent review loops |

---

## 10 Reproducible Pipeline Templates & Smoke Demos (`examples/`)

Want a fast, deterministic walkthrough of how `rsi-anything` wires into a specific domain pipeline (without waiting for an LLM)? Each folder under `examples/` is a self-contained, zero-dependency Node.js smoke demo that runs real local evaluators on real files (PNG pixels, `.wav` audio, HTML/CSS, live CPU search, BM25 markdown, CSV fixtures, OCR invoices, store copy, `.srt` subtitles, and stateful tool calls) and saves inspectable artifacts in `examples/<name>/demo-output/`.

*(Note: unlike `challenges/` above where an agent discovers solutions from scratch, `examples/*/run-demo.sh` scripts step through fixed candidate hypotheses so you can test the full `init → defect → guard → run → veto → review → distill → doctor` loop in seconds.)*

Run any single template or all 10 at once:

```bash
# Clone and build once
git clone https://github.com/rogerscristo/rsi-anything.git && cd rsi-anything
npm ci && npm run build

# Run one example and inspect its real output files in demo-output/
bash examples/2d-sprite-rsi/run-demo.sh

# Or run all 10 examples end-to-end (use --temp to auto-clean output dirs)
npm run demos
```

| Example | Field | Real Artifact Produced in `demo-output/` | Measured Before → After (with Veto Demo) |
| --- | --- | --- | --- |
| [`2d-sprite-rsi`](./examples/2d-sprite-rsi/) | Game Art | Real `512×512` HD-2D transparent PNG atlases, `#FF00FF` magenta proofs, bit-exact `spliced_sheet_02.png` | `15.91 → 96.16` (hood-eroding over-matting vetoed; `TR` spliced cleanly) |
| [`media-prompt-guard-rsi`](./examples/media-prompt-guard-rsi/) | Video & Media | Real multi-scene prompt checks, `out/episode.srt`, `out/subtitle_audit.json` | `71.00 → 100.00` (`400ms` speech overlap vetoed; `0` collateral drift) |
| [`audio-dsp-rsi`](./examples/audio-dsp-rsi/) | Audio & Podcasts | Real playable 16-bit PCM `.wav` clips (`out/iter_*/clip_*.wav`) & `dsp_report.json` | `32.01 → 100.00` (`6,061` clipped samples vetoed; `15.2 dB → 0.08 dB` spread) |
| [`ui-visual-parity-rsi`](./examples/ui-visual-parity-rsi/) | Frontend & Design | Browser-openable `out/iter_*_pricing-card.html` & side-by-side `out/compare.html` | `39.85 → 100.00` (`50px` overflow & `1.8:1` CTA vetoed; `17.8:1` WCAG AA) |
| [`agent-eval-rsi`](./examples/agent-eval-rsi/) | AI Agents | Live stateful store execution over 12 support tickets (`out/eval_trace_results.json`) | `10.84 → 100.00` (`keyword_substring` grader vetoed; `2/12 → 12/12` safe) |
| [`rag-chunking-rsi`](./examples/rag-chunking-rsi/) | Search & RAG | Real Okapi BM25 index over 10 `AuroraDB` markdown docs (`out/retrieval_results.json`) | `28.67 → 97.28` (context-bloat vetoed; Recall@3 `33% → 100%`, MRR `0.20 → 0.92`) |
| [`perf-algorithm-rsi`](./examples/perf-algorithm-rsi/) | Performance Eng | Real live `performance.now()` CPU benchmark over 15,000 records (`out/benchmark_report.json`) | `40.00 → 86.12` (lossy shortcut vetoed; `132 → 26,468 QPS`, `0` mismatches) |
| [`code-bugfix-ratchet-rsi`](./examples/code-bugfix-ratchet-rsi/) | Software Eng | Real RFC-4180 CSV parser run against 10 edge-case fixtures (`out/test_report.json`) | `50.00 → 100.00` (`5/10 → 10/10` passing; `0` regressions on locked suite) |
| [`document-extraction-rsi`](./examples/document-extraction-rsi/) | Finance & Ops | Real multi-locale US/EU OCR invoice parser (`out/extracted_invoices.json`) | `56.55 → 100.00` (tax-drop shortcut vetoed; `6/6` invoices math-reconciled) |
| [`copywriting-seo-rsi`](./examples/copywriting-seo-rsi/) | Marketing & Growth | Real store-listing readability, char-limit & compliance audit (`out/copy_audit.json`) | `0.00 → 100.00` (`32%` keyword-stuffing vetoed; `7 → 0` banned claims) |

---

## Research Paper & Reproducibility

Our empirical study — *"When Do Hard Guardrails Beat Soft Penalties in Agentic Self-Improvement? Phase-I Feasibility Repair, Auto-Revert Ratchets, and the Limits of Deterministic Prompt Guards"* — is included directly in the repository:

- **Manuscript:** [`paper/PAPER.md`](./paper/PAPER.md) and LaTeX source [`paper/paper.tex`](./paper/paper.tex)
- **Frozen `v0.2.0` archive:** git tag [`v2.2.0-paper`](https://github.com/rogerscristo/rsi-anything/releases/tag/v2.2.0-paper) (preserved historical tag for the `v0.2.0` paper archive; 134 audited agent runs + 300 Exp 2B cases across `GPT-5.6-Luna`, `Claude Sonnet 5.5`, and `SubQ Savant 1.4`)
- **Key findings:**
  - **Two-regime trade-off (v0.2.0):** On feasible-analytic `circle-packing-lshape` (`gFail = 2.80%`), pooled iterative means tie within noise while `full-rsi` cuts `SubQ Savant 1.4` SD by **`4.8×–5.5×`**. On infeasible-policy `agent-tool-router` (`gFail = 53.50%`), pooled `test_score` differences stay within the `2.0`-pt noise floor, with model-dependent splits above noise (`full-rsi` leads `GPT-5.6-Luna` by `+2.04` to `+4.10` pts and beats `soft-penalty` on `Claude Sonnet 5.5` by `+2.96` pts; `soft-penalty` beats `full-rsi` on `SubQ Savant 1.4` by `+2.63` pts and leads pooled unseen validity at `8/9`).
  - **v0.3.0 multi-island evolution (`evo-rsi`, 12 runs):** On `circle-packing-lshape` and `agent-tool-router` across `Claude Sonnet 5.5` and `SubQ Savant 1.4`, **`12/12` (100%)** achieved valid unseen selections (`Claude Sonnet 5.5`: `2.2641` / `97.92`; `SubQ Savant 1.4`: `2.2384` / `94.07`).
  - **v0.3.0 Stage-2 guard cascade (300 unseen prompts, Sets B/C/D):** Deterministic Stage-1 (`96.0%` recall, `23.33%` FPR, `< 1 ms`) paired with direct affirmative-stance `Qwen 2.5 3B` (`qwen2.5:3b`) Stage-2 critic achieved **`0.00%` FPR**, **`100.0%` precision**, **`86.0%` recall**, and **`92.47%` F1** at `$0` API cost (`paper/results/exp2b-v3-cascade-qwen25-3b-clean.json`).

Reproduce all tables and hygiene checks from source:

```bash
# Regenerate all JSON, Markdown, and LaTeX tables from paper/results/
node paper/scripts/make_tables.mjs

# Verify table freshness, zero forbidden labels, and zero placeholders
node paper/scripts/make_tables.mjs --check

# Run the unit test suite (74/74 passing)
npm ci && npm test
```

---

## References & Research Lineage

`rsi-anything` builds on 2023–2026 research in recursive self-improvement, reflective optimization, non-circular evaluation, and harness efficiency. See [`docs/REFERENCES.md`](./docs/REFERENCES.md) for the full bibliography and mechanism-by-mechanism mapping table, including:

- **Self-improving agents & evolutionary loops:** Darwin Gödel Machine (`arXiv:2505.22954`), AlphaEvolve (`arXiv:2506.13131`), ADAS (`arXiv:2408.08435`), STOP (`arXiv:2310.02304`), Karpathy's `autoresearch`, and Ralph fresh-context loops.
- **Reflective memory & prompt optimization:** GEPA (`arXiv:2507.19457`), TextGrad (`arXiv:2406.07496`), MIPROv2 / DSPy (`arXiv:2406.11695`), Reflexion (`arXiv:2303.11366`), and Self-Refine (`arXiv:2303.17651`).
- **Evaluation & harness overhead:** HarnessTax (`arXiv:2612.05657`), Judging LLM-as-a-Judge / Chatbot Arena (`arXiv:2306.05685`), Trace-First Error Analysis (Husain & Shankar), Guided Image Filtering (He, Sun & Tang), MCP, and `agentskills.io`.

---

## Contributing & License

- Read [`CONTRIBUTING.md`](./CONTRIBUTING.md), [`CODE_OF_CONDUCT.md`](./CODE_OF_CONDUCT.md), and [`SECURITY.md`](./SECURITY.md).
- Track changes in [`CHANGELOG.md`](./CHANGELOG.md).
- Licensed under the [MIT License](./LICENSE) © 2026–2027 RSI Anything Contributors.
