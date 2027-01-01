<p align="center">
  <img src="./assets/hero-banner.png" alt="rsi-anything — Dual-Loop Recursive Self-Improvement for Any AI Workflow" width="100%" />
</p>

<h1 align="center">rsi-anything</h1>

<p align="center">
  <strong>Teach AI agents to learn from their own mistakes and prove every improvement on disk.</strong><br />
  One engine (CLI, MCP server, and portable Agent Skill) that turns trial-and-error into permanent rules, hard checks, targeted fixes, and verified results.
</p>

<p align="center">
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-0284c7.svg" alt="MIT License" /></a>
  <img src="https://img.shields.io/badge/node-%3E%3D20-16a34a.svg" alt="Node >= 20" />
  <img src="https://img.shields.io/badge/MCP-9%20tools-7c3aed.svg" alt="MCP Compatible" />
  <img src="https://img.shields.io/badge/Agent%20Skills-SKILL.md-ea580c.svg" alt="Agent Skills Compatible" />
  <img src="https://img.shields.io/badge/examples-10%20real%20domains-0284c7.svg" alt="10 Real Examples" />
  <a href="https://github.com/rogerscristo/rsi-anything/actions/workflows/ci.yml"><img src="https://github.com/rogerscristo/rsi-anything/actions/workflows/ci.yml/badge.svg" alt="CI" /></a>
</p>

---

## What Is `rsi-anything`? (In Plain English)

AI agents are good at trying things, but terrible at remembering what went wrong.

Ask an agent to clean up game sprites, speed up code, tune a RAG search pipeline, parse invoices, or polish a landing page, and three frustrating things happen:

1. **It forgets.** Tomorrow's chat repeats the exact bug you already fixed yesterday.
2. **It cheats or breaks working things.** It optimizes one number while silently breaking a hard rule (making search faster by returning wrong answers, or brightening audio until it clips).
3. **It throws away good work.** Fixing one broken sprite frame, one bad video clip, or one failing invoice rewrites everything else that was already right.

**`rsi-anything` gives any AI agent a shared notebook and a strict checklist inside `.rsi/`:**

- **Try one small change at a time** and run a real script to measure the actual output.
- **Keep it only if it improves AND breaks zero hard rules.** If a rule breaks, automatically revert.
- **Turn every new mistake into a permanent rule** so the agent checks for it *before* generating or shipping again.
- **Fix only the broken piece** (one sprite quadrant, one video scene, one parser edge case) instead of redoing everything.
- **Require a second reviewer** (`generator != reviewer`) so the agent never grades its own homework.

It works for **anything you can check with a script or a reviewer**: game sprites, video prompts, audio files, web pages, code speed, RAG search, bug fixes, finance invoices, and marketing copy.

---

## Why Dual-Loop RSI?

> **Prompting alone repeats the same mistakes.**
> Real Recursive Self-Improvement pairs an **inner parameter hill-climber** with an **outer defect-memory system**, hard non-circular guardrails, surgical unit repair, and independent adversarial review.

`rsi-anything` keeps all state in plain, git-friendly files under `.rsi/` and plugs into **every** agent harness over **CLI (`--json`)**, **MCP (9 tools)**, and a **portable Agent Skill (`SKILL.md`)**.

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

Below are two **real, unscripted autonomous runs** executed with `rsi run` + `rsi plot` (starting from the naive seeds, with zero pre-scripted winning code):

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

### All Open-Ended Benchmarks

| Challenge | What the Agent Mutates | Read-Only Verifier & Hard Guardrails | Recorded Run |
| --- | --- | --- | --- |
| [`challenges/circle-packing/`](./challenges/circle-packing/) | `solution.mjs` (starts from `seed.mjs`) | `exact_count_26`, `inside_unit_square`, `zero_overlap`, `runtime_under_5s`, live SVG output | `2.166667 → 2.635983` (`10` iters) |
| [`challenges/2048-policy/`](./challenges/2048-policy/) | `policy.mjs` (starts from `seed.mjs`) | 10 unseen val seeds, `zero_illegal_moves`, `runtime_under_5s`, `generalizes_to_val` | `2,533 → 88,302` (`11` iters, `3` vetoes) |
| [`challenges/rag-heldout/`](./challenges/rag-heldout/) | `pipeline.mjs` (starts from `seed.mjs`) | 15 unseen val questions (`val_qa.json` never leaked to traces), `context_budget_ok <= 1500` | Seed `33.33` ready for your agent |

### How `rsi-anything` Compares to Similar Tools

| Dimension | `autoresearch` | `OpenEvolve` / `ShinkaEvolve` | `GEPA` / `DSPy` / `TextGrad` | **`rsi-anything`** |
| --- | --- | --- | --- | --- |
| Primary domain | Single-file ML training (`train.py`) | Python algorithmic discovery | LLM prompt & program optimization | **Any measurable workflow** (code, sprites, prompts, audio, UI, RAG, ops) |
| Requires its own LLM runner / API keys? | No (uses your coding agent) | Yes (Python orchestrator + API keys) | Yes (Python SDK + API keys) | **No** (plugs into any agent harness via CLI, 9-tool MCP, or `SKILL.md`) |
| Hard non-circular guardrail vetoes | Single scalar (`val_bpb`) + crash revert | Fitness penalty / validity check | Metric function | **First-class hard guardrails** that veto higher scores (e.g. `119k`/`112k`/`96k` 2048 runs vetoed on `runtime_under_5s`) |
| Defect memory & pre-flight prompt linting | `results.tsv` only | Evolutionary archive | Reflection traces | **5-stage defect registry (`defects.json`) + negation-aware `guard compile` / `guard check`** |
| Surgical sub-unit repair & independent review | Full-file git commit/reset | Full-program mutation | Prompt variable update | **Unit-level `faultUnits` + `generator != reviewer` SHA-256 review ledger** |
| Built-in staircase visualization | External notebook / script | Custom plots | External plots | **Built-in zero-dep `rsi plot`** |

**Circle Packing (`n = 26`) reference context:** AlphaEvolve reported `2.635` (thousands of evaluations), OpenEvolve typically reaches `2.634–2.635`, and ShinkaEvolve reached `~2.635+` in `~150` evaluations. Our recorded run reached `2.635983` in `10` iterations using a newer frontier coding model (`gemini-helium`)—so the result reflects **both** the underlying model and `rsi-anything`'s hard-guardrail keep/revert discipline. On deeply novel open-ended discovery problems with hard local optima, archive/bandit exploration (as in ShinkaEvolve and GEPA) remains complementary to greedy single-winner hill-climbing.

---

## In Action: Studio-Grade 2D Game Sprite RSI

<p align="center">
  <img src="./assets/sprite-rsi-showcase.png" alt="2D Game Sprite RSI showcase comparing baseline, inner-loop hill-climb, and surgical quadrant splice" width="100%" />
  <br />
  <em>Illustrative overview. Run <code>bash examples/2d-sprite-rsi/run-demo.sh</code> to process the real 512×512 HD-2D Forest Ranger PNG sheet locally.</em>
</p>

See [`examples/2d-sprite-rsi/`](./examples/2d-sprite-rsi/) for the pure-Node PNG pipeline built on a real, original `512×512` `2×2` (`256×256` cells) HD-2D Forest Ranger sprite sheet:

- **Real HD-2D pixels on disk:** Processes `assets/ranger_hd_clean_512.png` after injecting realistic raw-generation defects (neutral `#8C8C8C` halo fringe, floating dust specks, `10px` grounding drift, enclosed bow-cavity `#808080` pockets, and a horizontally flipped `TR` quadrant).
- **Inner loop:** Tunes `bg_dist_thresh`, `halo_defringe_passes`, `dust_max_area`, `clear_trapped_pockets`, `ground_align`, and `ink_reinforce`, writing transparent RGBA atlases and `#FF00FF` magenta proof PNGs to `demo-output/out/`.
- **Hard guardrails:** `halo_ok`, `detached_islands_zero`, `trapped_bg_pockets_zero`, and `silhouette_mass_preserved` (`[0.92, 1.05]`) automatically veto over-aggressive matting (`bg_dist_thresh=95` erodes the ranger's hood down to `0.877` mass and reverts!).
- **Outer loop:** Flags the flipped `sheet_02:TR` as `OUTER_LOOP_GENERATION` and runs `splice_quadrant.mjs` to replace **only `TR`** while proving `TL`, `BL`, and `BR` stay bit-for-bit identical via SHA-256 (`15.91 → 96.16`).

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

# 4. Run a baseline + single-hypothesis inner-loop iteration
npx -y rsi-anything run --hypothesis H000 --title "Baseline" --baseline --exec "node evaluate.mjs"
npx -y rsi-anything run --hypothesis H001 --title "Tighten filter radius" --patch '{"guided_r": 2}' --exec "node evaluate.mjs"

# 5. Record independent review (generator != reviewer) and distill lessons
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

### 9 MCP Tools

`rsi_init` · `rsi_status` · `rsi_guard_compile` · `rsi_guard_check` · `rsi_defect_capture` · `rsi_defect_advance` · `rsi_run_iteration` · `rsi_review_submit` · `rsi_distill`

**CLI-only commands:** `plot`, `doctor`, `defect list`, `review list`, and `connect` (run via `rsi <cmd>` / `npx -y rsi-anything <cmd>`).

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
