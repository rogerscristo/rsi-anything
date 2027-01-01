# 2048 Policy Challenge

An open-ended, zero-dependency benchmark inspired by ShinkaEvolve. An AI coding agent evolves a fast, deterministic 2048 policy in `policy.mjs` evaluated on 10 held-out validation seeds against the read-only engine `game.mjs` and verifier `evaluate.mjs`.

## Files

- `policy.mjs` — **editable** policy (`export function chooseMove(board, legalMoves)`).
- `seed.mjs` — read-only copy of the naive baseline for resetting.
- `game.mjs` — read-only deterministic 4x4 2048 engine (Mulberry32 PRNG).
- `evaluate.mjs` — read-only verifier scoring 10 train seeds (`1001..1010`) + 10 validation seeds (`2001..2010`) and writing `out/iter_<iter>_games.json`.
- `program.md` — concise agent playbook.

## Quick Start (Any Agent Harness)

```bash
cd challenges/2048-policy
node evaluate.mjs
rsi init --name 2048-policy --eval "node evaluate.mjs"
rsi run --baseline --exec "node evaluate.mjs" --label "naive priority seed"
```

Then point your agent at `program.md` and let it iterate on `policy.mjs`. Finish with `rsi plot` and `rsi distill`.

## Reset

```bash
cp seed.mjs policy.mjs
rm -rf out .rsi
```
