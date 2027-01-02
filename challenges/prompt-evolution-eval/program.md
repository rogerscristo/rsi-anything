# Prompt Evolution Eval — Agent Playbook

You are evolving a reasoning workflow (`workflow.mjs`) and system prompt (`prompt.md`) on a GSM8K / HotpotQA / BBEH-style benchmark (comparable to GEPA / DSPy).

- **Offline mode (default, zero API keys)**: runs `workflow.mjs` (`solve(item, systemPrompt)`) on 12 train + 18 unseen held-out val items.
- **Live LLM mode (`RSI_LLM_API_KEY` or `OPENAI_API_KEY` set)**: calls an OpenAI-compatible `/chat/completions` endpoint with `prompt.md` as the system message and uses `extractAnswer(rawText, item)` if exported.
- **Objective**: maximize `compositeScore` = held-out validation exact-match accuracy (`0..100`).

## Hard Rules

1. **NEVER read or edit `val_qa.json`.** It is the blind held-out evaluation split.
2. **NEVER edit `evaluate.mjs`, `seed.mjs`, or `train_qa.json`.**
3. **Edit ONLY `workflow.mjs` and `prompt.md`.** Keep exported signatures:
   - `export function solve(item, systemPrompt)` -> string containing `FINAL: <answer>`
   - `export function extractAnswer(rawText, item)` (optional, used for live LLM output extraction)
4. **Zero external dependencies.** Pure JS ES module.
5. **Stay strictly valid:**
   - `format_valid`: structured final answer extracted for every item
   - `prompt_length_under_4000`: `prompt.md` length strictly under 4000 chars
   - `runtime_under_10s`: `<= 5000ms` in offline mode, `<= 10000ms` in live LLM mode

## Iteration Loop

1. Run evaluation and inspect **only** `out/train_traces.json` for trace-first failure analysis (arithmetic op errors, wrong bridge hop, distractor selection, formatting mismatches).
2. Edit `workflow.mjs` (and `prompt.md`) with generalizable reasoning logic:
   - Multi-step arithmetic clause parsing (unit rates, sums, subtractions, percentage discounts, remainders).
   - 2-hop entity bridging across context passages (find hop-1 entity matching the question, then follow the bridge entity into the hop-2 passage to extract the target span).
   - Tight, unambiguous `FINAL: <answer>` instructions in `prompt.md` for live LLM mode.
3. Run:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
4. **If KEEP**: commit `workflow.mjs` and `prompt.md` with the validation score delta.
5. **If REVERT**: restore `workflow.mjs` from `seed.mjs` and revert `prompt.md`.
6. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
