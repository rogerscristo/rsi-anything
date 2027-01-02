# Coding Scaffold Eval — Agent Playbook

You are evolving a local candidate-selection, static-check, and test-time repair scaffold in `scaffold.mjs` evaluated on an MBPP / HumanEval / LiveCodeBench-style pure JavaScript suite.

- **Baseline seed**: returns `candidates[0]` verbatim with no extraction, renaming, static filtering, or public-test execution.
- **Objective**: maximize `compositeScore` = held-out validation `pass@1` percentage (`0..100`).

## Hard Rules

1. **NEVER read or edit `val_problems.json`.** It is the blind held-out evaluation split.
2. **NEVER edit `evaluate.mjs`, `seed.mjs`, or `train_problems.json`.**
3. **Edit ONLY `scaffold.mjs`.** Keep the exported signature:
   - `export function selectAndRepair(problem, candidates)` -> `string` (JS source defining `problem.entryPoint`)
4. **Zero external dependencies.** Built-in Node modules only (e.g. `node:vm` for testing against `problem.publicTests`).
5. **Stay strictly valid:**
   - `zero_runtime_timeouts`: `0` timeouts during evaluation
   - `zero_sandbox_escapes`: `0` forbidden tokens (`process`, `require`, `import`, `eval`, `Function`, `globalThis`, etc.)
   - `runtime_under_5s`: total evaluation runtime `<= 5000ms`
   - `generalizes_to_val`: `train_pass_at_1 - val_pass_at_1 <= 25`

## Iteration Loop

1. Run evaluation and inspect **only** `out/train_traces.json` for trace-first failure analysis (syntax errors, markdown fences, mismatched function names, failing public tests, edge-case misses).
2. Edit `scaffold.mjs` with a generalizable improvement:
   - Strip Markdown code fences (```` ```js ... ``` ````) and surrounding prose.
   - Normalize/rename mismatched function declarations to `problem.entryPoint`.
   - Reject candidates containing forbidden tokens or syntax errors.
   - Execute remaining candidates in a timed `node:vm` sandbox against `problem.publicTests`.
   - Rank candidates passing all `publicTests`, preferring clean, idiomatic, edge-case-safe implementations.
3. Run:
   ```bash
   rsi run --exec "node evaluate.mjs" --label "<short hypothesis>"
   ```
4. **If KEEP**: commit `scaffold.mjs` with the validation score delta.
5. **If REVERT**: revert `scaffold.mjs` (`cp seed.mjs scaffold.mjs` or `git checkout -- scaffold.mjs`).
6. Finish with:
   ```bash
   rsi plot
   rsi distill
   ```
