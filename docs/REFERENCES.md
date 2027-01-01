# References & Prior Art

`rsi-anything` synthesizes 2023–2026 research on recursive self-improving agents,
reflective prompt evolution, non-circular evaluation, and agent-harness efficiency
into a small, file-backed engineering engine.

---

## How Research Maps to `rsi-anything`

| Research Lineage | Core Insight | Concrete Mechanism in `rsi-anything` |
| --- | --- | --- |
| **Darwin Gödel Machine** (2025) & **AlphaEvolve** (2025) | Replace unprovable formal self-modification proofs with empirical benchmark-gated iteration over a durable archive of variants | Append-only `.rsi/ledger.jsonl`, deterministic `--exec` evaluators, strict `KEEP` / `REVERT` promotion, and source fingerprinting |
| **STOP** (2023) & **ADAS** (2024) | Keep model weights fixed and improve the surrounding code, prompts, and workflows iteratively | Language-agnostic inner parameter tuning (`best_config.json`) paired with outer-loop structural patches (`next_gen_patches.json`) |
| **Reflexion** (2023) & **Self-Refine** (2023) | Store natural-language reflections from failed trials in persistent memory so later attempts avoid repeating mistakes | Structured 5-stage `.rsi/defects.json` registry + distilled `.rsi/LESSONS.md` and `.rsi/RSI_LOG.md` |
| **TextGrad** (2024/2025), **MIPROv2** (2024) & **GEPA** (2025) | Diagnose execution traces in natural language and turn error feedback into targeted prompt/instruction updates without RL weight updates | Trace-grounded `bottlenecks` with `promptPatch` + `faultUnits`, compiled via `rsi guard compile` and enforced pre-flight by `rsi guard check` |
| **MT-Bench / Chatbot Arena** (2023) | Self-grading suffers from self-enhancement, position, and verbosity biases; blind pairwise preference is far more reliable | Hard structural `reviewer !== generator` enforcement in `rsi review submit` + blind A/B winner tracking (`--blind-winner`) |
| **Trace-First Error Analysis** (Husain & Shankar) | Read real failure traces and build narrow, binary, domain-specific checks before automating optimization | Hard binary `guardrails[]` that veto composite score gains, non-circular gate flags, and `rsi doctor` circularity checks |
| **HarnessTax** (2026) | Heavy scaffolding and unused tool schemas multiply token cost with minimal accuracy gain | Lean 9-tool stdio MCP server (`rsi mcp`), zero-MCP `--json` CLI option, and progressive-disclosure `SKILL.md` references |
| **`autoresearch`** & **Ralph** | Keep durable state in files and git so every iteration can start in a fresh context window without context rot | Atomic `.rsi/` JSON/JSONL files (temp write + `fsync` + rename) with SHA-256 artifact verification |

---

## Self-Improving Agents & Evolutionary Code Optimization (2023–2026)

- **Jenny Zhang, Shengran Hu, Cong Lu, Robert Lange, Jeff Clune (Sakana AI / UBC) — *Darwin Gödel Machine: Open-Ended Evolution of Self-Improving Agents* (2025)**
  Replaces formal mathematical proof requirements for self-modification with an
  archive of empirically benchmark-validated agent improvements.
  <https://arxiv.org/abs/2505.22954>
- **Alexander Novikov, Nân Vũ, Marvin Eisenberger, Emilien Dupont et al. (Google DeepMind) — *AlphaEvolve: A coding agent for scientific and algorithmic discovery* (2025)**
  Evolutionary coding agent combining LLMs with automated deterministic
  evaluators and an archive of verified solutions for algorithmic and systems
  optimization.
  <https://arxiv.org/abs/2506.13131>
- **Shengran Hu, Cong Lu, Jeff Clune — *Automated Design of Agentic Systems (ADAS)* (2024)**
  Demonstrates searching over code-defined agentic workflows and building blocks
  with automated evaluation rather than static hand-coded scaffolding.
  <https://arxiv.org/abs/2408.08435>
- **Eric Zelikman, Eliana Lorch, Lester Mackey, Adam Tauman Kalai — *Self-Taught Optimizer (STOP): Recursively Self-Improving Code Generation* (2023)**
  Shows weight-free recursive improvement of code-level scaffolding driven by an
  automated utility objective.
  <https://arxiv.org/abs/2310.02304>

---

## Reflective Memory & Text-Based Optimization (2023–2025)

- **Lakshya A. Agrawal et al. — *GEPA: Reflective Prompt Evolution Can Outperform Reinforcement Learning* (2025)**
  Samples execution trajectories (reasoning and tool calls), diagnoses failures
  through natural-language reflection, and evolves prompt candidates along a
  Pareto frontier with far fewer rollouts than RL.
  <https://arxiv.org/abs/2507.19457>
- **Mert Yuksekgonul, Federico Bianchi, Joseph Boen, Sheng Liu, Zhi Huang, Carlos Guestrin, James Zou — *TextGrad: Automatic "Differentiation" via Text* (2024 / *Nature*, 2025)**
  Backpropagates structured natural-language critique across compound AI
  pipelines to iteratively refine prompts, code, and structured artifacts.
  <https://arxiv.org/abs/2406.07496>
- **Krista Opsahl-Ong, Michael J. Ryan, Josh Purtell, David Broman, Christopher Potts, Matei Zaharia, Omar Khattab — *Optimizing Instructions and Demonstrations for Multi-Stage Language Model Programs (MIPROv2 / DSPy)* (2024)**
  Jointly optimizes instructions and demonstrations across multi-stage LM
  pipelines against programmatic evaluation metrics.
  <https://arxiv.org/abs/2406.11695>
- **Noah Shinn, Federico Cassano, Edward Berman, Ashwin Gopinath, Karthik Narasimhan, Shunyu Yao — *Reflexion: Language Agents with Verbal Reinforcement Learning* (2023)**
  Persists verbal failure reflections in episodic memory across trials so agents
  learn from trial and error without updating model weights.
  <https://arxiv.org/abs/2303.11366>
- **Aman Madaan, Niket Tandon, Prakhar Gupta et al. — *Self-Refine: Iterative Refinement with Self-Feedback* (2023)**
  Establishes iterative generate-critique-refine loops over LLM outputs (and
  motivates separating the critic from the generator to avoid self-confirmation
  bias).
  <https://arxiv.org/abs/2303.17651>

---

## Evals, Judging & Non-Circular Grading

- **Lianmin Zheng et al. (LMSYS / UC Berkeley) — *Judging LLM-as-a-Judge with MT-Bench and Chatbot Arena* (2023)**
  Documents position bias, verbosity bias, and self-enhancement bias in LLM
  judging, motivating randomized blind pairwise evaluation and `rsi-anything`'s
  hard `generator != reviewer` requirement.
  <https://arxiv.org/abs/2306.05685>
- **Hamel Husain & Shreya Shankar — Trace-First Error Analysis & Applied Evals**
  Practical methodology for reading real traces, coding domain-specific failure
  taxonomies, and writing narrow, binary, non-circular evaluators before
  automating optimization.
  <https://hamel.dev>

---

## Agent Harness Overhead & File-Backed Loops

- **Melissa Z. Pan, Shuo Yang, Negar Arabzadeh, Wei-Lin Chiang, Ion Stoica, Matei Zaharia — *HarnessTax: How Much Does the Harness Matter for Coding Agents?* (2026)**
  Empirical study showing how heavy harness scaffolding and unused tool schemas
  inflate token costs severalfold with minimal gain in task success—directly
  motivating our 9-tool MCP surface and CLI-first option.
  <https://arxiv.org/abs/2612.05657>
- **Harness Tax for GUI Agents (2026)**
  Quantifies harness cost and performance tradeoffs for GUI agents.
  <https://arxiv.org/abs/2611.36377>
- **Andrej Karpathy — `autoresearch`**
  Minimal autonomous experiment loop pairing structured instructions,
  fixed-budget evaluation, scalar objective tracking, and keep/revert ledger
  discipline.
  <https://github.com/karpathy/autoresearch>
- **Geoffrey Huntley — The Ralph Technique**
  Fresh-context iterative agent loops backed by durable on-disk state and
  failure-derived guardrails ("signs") to prevent context rot.
  <https://ghuntley.com/ralph/>

---

## Domain Prior Art & Open Specifications

- **Kaiming He, Jian Sun, Xiaoou Tang — *Guided Image Filtering* (IEEE TPAMI, 2013) & *Fast Guided Filter* (2015)**
  Edge-preserving filtering foundations used in alpha matting, halo suppression,
  and sprite silhouette refinement (illustrated in `examples/2d-sprite-rsi/`).
  <https://doi.org/10.1109/TPAMI.2012.213> · <https://arxiv.org/abs/1505.00996>
- **Model Context Protocol (MCP)**
  Open protocol for connecting AI assistants and agents to local stdio and
  remote tool servers.
  <https://modelcontextprotocol.io>
- **Agent Skills Open Specification (`SKILL.md`)**
  Open portable directory format (`SKILL.md` frontmatter + progressive
  disclosure `references/`, `scripts/`, `assets/`) supported across proprietary
  and open-source agent harnesses.
  <https://agentskills.io>
