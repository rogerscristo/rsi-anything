# Prompt Evolution Eval (GSM8K / HotpotQA / BBEH Wrapper)

A dual-mode prompt and reasoning-workflow optimization benchmark (comparable to GEPA / DSPy). Runs out-of-the-box with zero API keys on bundled GSM8K-style multi-step math and HotpotQA-style 2-hop fact-synthesis datasets, and connects directly to any OpenAI-compatible `/chat/completions` endpoint and external JSONL datasets when supplied.

## Files

- `workflow.mjs` — **editable** reasoning solver & answer extractor (`solve(item, systemPrompt)`, optional `extractAnswer(rawText, item)`).
- `prompt.md` — **editable** system prompt (`< 4000` chars).
- `seed.mjs` — read-only naive baseline.
- `train_qa.json` — 12 bundled train items (6 math + 6 multihop; traces written to `out/train_traces.json`).
- `val_qa.json` — 18 bundled unseen held-out val items (9 math + 9 multihop; never leaked to traces).
- `evaluate.mjs` — read-only dual-mode verifier with strict format, prompt-length, runtime, and token-budget guardrails.
- `program.md` — concise agent playbook.

## Quick Start (Offline Mode, Zero API Keys)

```bash
cd challenges/prompt-evolution-eval
node evaluate.mjs
rsi init --name prompt-evolution-eval --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "naive baseline workflow"
```

## Live LLM API Mode

```bash
RSI_LLM_API_KEY=sk-... \
RSI_LLM_BASE_URL=https://api.openai.com/v1 \
RSI_LLM_MODEL=gpt-4o-mini \
RSI_MAX_TOKENS_BUDGET=100000 \
node evaluate.mjs
```

`OPENAI_API_KEY` is also recognized automatically.

## External Dataset Mode (GSM8K / HotpotQA / BBEH JSONL)

```bash
RSI_DATASET_PATH=/path/to/dataset.jsonl node evaluate.mjs
# or
node evaluate.mjs --dataset /path/to/dataset.jsonl
```

Supports native records (`{ id, type, question, context, answer, split }`), GSM8K (`{ question, answer: "...\n#### 42" }`), HotpotQA (`{ _id, question, context: [[title, sentences]], answer }`), and BBEH (`{ input, target }`).

## Guardrails & Score

- **Score**: `compositeScore = val_exact_match` (`0..100`).
- **Guardrails**: `format_valid`, `prompt_length_under_4000`, `runtime_under_10s` (`<= 5s` in offline mode).

## Reset

```bash
cp seed.mjs workflow.mjs
rm -rf out .rsi
```
