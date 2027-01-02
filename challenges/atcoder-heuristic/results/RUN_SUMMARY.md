# AtCoder Heuristic (AHC) — Autonomous RSI Run Summary

## Configuration

- Challenge: `/Users/rogers/.t3/projects/rsi-anything/challenges/atcoder-heuristic/`
- Init command: `node ../../dist/cli.js init --name atcoder-heuristic --eval "node evaluate.mjs" --min-delta 1 --tie-break-min runtime_ms --tie-break-delta 5`
- Constraints: Pure ES module, zero external deps, edits ONLY `solver.mjs`, no seed hardcoding, train-trace-only inspection (`out/train_traces.json`).
- Guardrails: `valid_actions`, `within_step_limit` (`<= 180`), `runtime_under_5s` (`<= 5000 ms`), `generalizes_to_val` (`>= 0.65 * train_mean_score`).

## Headline Result

| Metric | Baseline (Iter 1 / H000) | Final (Iter 11 / H010) | Delta |
| --- | ---: | ---: | ---: |
| `compositeScore` (`val_mean_score`) | `1877.30` | `4583.00` | `+2705.70` (`+144.1%`) |
| `train_mean_score` | `1843.40` | `4473.40` | `+2630.00` |
| `val_median_score` | `1898.50` | `4594.00` | `+2695.50` |
| `val_min_score` / `val_max_score` | `1435` / `2140` | `4434` / `4683` | `+2999` / `+2543` |
| `val_delivered_pct` | `49.4%` | `100.0%` | `+50.6 pp` |
| `train_delivered_pct` | `50.0%` | `100.0%` | `+50.0 pp` |
| `val_mean_steps` | `168.3` | `154.0` | `-14.3` |
| `runtime_ms` (all 20 instances) | `18.67` | `2332.69` | `+2314.02` (`2.14x` headroom under 5000 ms) |
| Guardrails | 4/4 PASS | 4/4 PASS | All 11 iterations 4/4 PASS |

## Iteration Ledger

| Iter | Parent | Hypothesis | Decision | `compositeScore` | Delta | `train_mean_score` | `val_delivered_pct` | `val_mean_steps` | `runtime_ms` |
| ---: | ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 1 | - | `[H000]` FIFO 1-at-a-time BFS seed | `BASELINE` | `1877.30` | - | `1843.40` | `49.4%` | `168.3` | `18.67` |
| 2 | 1 | `[H001]` All-pairs BFS matrix + nearest-neighbor 1-at-a-time | `KEEP` | `2776.50` | `+899.20` | `2878.40` | `72.2%` | `173.3` | `14.58` |
| 3 | 2 | `[H002]` Key-cell BFS + capacity-3 opportunistic batched greedy | `KEEP` | `3931.30` | `+1154.80` | `4048.70` | `95.6%` | `168.8` | `78.07` |
| 4 | 3 | `[H003]` Batched greedy with detour alignment and value/step density | `OUTER_ESCALATE` | `3895.10` | `-36.20` | `4116.60` | `95.0%` | `169.4` | `13.17` |
| 5 | 3 | `[H004]` Best-insertion constructive capacity-3 PDP routing | `OUTER_ESCALATE` | `3472.30` | `-459.00` | `3839.90` | `88.3%` | `175.1` | `102.17` |
| 6 | 3 | `[H005]` Stage-bucketed beam search (width=128) with coalesced drops | `KEEP` | `4559.80` | `+628.50` | `4450.10` | `100.0%` | `157.8` | `184.27` |
| 7 | 6 | `[H006]` Integer-keyed A*-guided beam search (width=256) | `REVERT` | `4551.60` | `-8.20` | `4450.90` | `100.0%` | `158.7` | `885.01` |
| 8 | 6 | `[H007]` Beam search (width=128) + Simulated Annealing (12k iters) | `REVERT` | `4559.80` | `0.00` | `4451.10` | `100.0%` | `157.8` | `216.50` |
| 9 | 6 | `[H008]` Beam (width=128) + LNS ruin-and-recreate (400 iters, Shaw + swaps) | `KEEP` | `4570.00` | `+10.20` | `4456.90` | `100.0%` | `155.6` | `677.30` |
| 10 | 9 | `[H009]` Wide beam (512) + zero-copy LNS (800 iters, T=120, k=2..5) | `KEEP` | `4578.70` | `+8.70` | `4467.60` | `100.0%` | `155.2` | `1204.53` |
| 11 | 10 | `[H010]` Beam (1024) + O(1) detour-pruned LNS (2500 iters, reheat) | `KEEP` | `4583.00` | `+4.30` | `4473.40` | `100.0%` | `154.0` | `2332.69` |

## Pareto Frontier (`compositeScore` max vs `runtime_ms` min)

6 non-dominated solutions across 11/11 eligible iterations:

| Iter | Parent | Decision | `compositeScore` | `runtime_ms` | Algorithm |
| ---: | ---: | --- | ---: | ---: | --- |
| 11 | 10 | `KEEP` | `4583.00` | `2332.69` | `[H010]` Beam (1024) + O(1) detour-pruned LNS (2500 iters, reheat) |
| 10 | 9 | `KEEP` | `4578.70` | `1204.53` | `[H009]` Wide beam (512) + zero-copy LNS (800 iters, T=120, k=2..5) |
| 9 | 6 | `KEEP` | `4570.00` | `677.30` | `[H008]` Beam (width=128) + LNS ruin-and-recreate (400 iters, Shaw + swaps) |
| 6 | 3 | `KEEP` | `4559.80` | `184.27` | `[H005]` Stage-bucketed beam search (width=128) with coalesced drops |
| 3 | 2 | `KEEP` | `3931.30` | `78.07` | `[H002]` Key-cell BFS + capacity-3 opportunistic batched greedy |
| 4 | 3 | `OUTER_ESCALATE` | `3895.10` | `13.17` | `[H003]` Batched greedy with detour alignment and value/step density |

## Key Algorithmic Findings

1. **Nearest-neighbor routing (`+899.2`)**: Caching all-pairs BFS distances and selecting the nearest reachable order immediately raised delivery from `49.4%` to `72.2%` while cutting runtime (`14.58 ms` vs `18.67 ms`).
2. **Capacity-3 batching + coalesced drops (`+1154.8`)**: Batching up to 3 carried parcels and dropping all matching orders at a shared cell in one `DROP` action jumped delivery to `95.6%`.
3. **Hand-tuned greedy heuristics overfit train (`-36.2`)**: Detour/density weights (`H003`) lifted `train_mean_score` (`4048.7 -> 4116.6`) while dropping `val_mean_score` (`3931.3 -> 3895.1`), though it achieved the fastest Pareto point (`13.17 ms`).
4. **Stage-bucketed beam search unlocks 100% delivery (`+628.5`)**: Bucketing states by `2 * delivered + carryingCount` with exact coalesced-drop transitions and bitmask dedup achieved `100.0%` delivery on both splits in only `184.27 ms` (`4559.80`).
5. **Random single-event SA stalls under capacity-3 (`0.0`)**: Most random event relocations/swaps violate capacity=3 (`H007`), wasting iterations. Switching to feasible-by-construction LNS (`H008`) — Shaw/random ruin-and-recreate, order-pair swaps, and exact best reinsertion — broke through immediately (`4570.00`).
6. **Exact O(1) detour pruning scales LNS cleanly (`4583.00`)**: Precomputing `prevKey`/`nextKey`/`loadAfter` for non-shared dropoffs allowed scaling to `beam=1024` + `2500` LNS iterations with reheating at `2332.69 ms` (`154.0` avg val steps, `100%` delivery, all 4 guardrails PASS).

## Archived Artifacts

- `results/discovered_solver.mjs`
- `results/frontier.json`
- `results/staircase.svg`
- `results/ledger.jsonl`
- `results/LESSONS.md`
- `results/RUN_SUMMARY.md`
