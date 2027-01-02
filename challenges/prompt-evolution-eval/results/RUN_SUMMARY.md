# RSI Run Summary — `prompt-evolution-eval`

- **Mode:** offline (`node evaluate.mjs`)
- **RSI Config:** `--min-delta 0.1 --tie-break-min runtime_ms --tie-break-delta 0.2`
- **Iterations:** 10 (1 `BASELINE`, 7 `KEEP` incl. 2 `runtime_ms` tie-break KEEPs, 2 `OUTER_ESCALATE`)
- **Blind-split compliance:** `val_qa.json` was never read, inspected, or grepped; only `out/train_traces.json` and `train_qa.json` were inspected.
- **No `git` commands were executed.** Backups were stored in `/tmp/pee_iter_<N>.mjs` and removed after archiving.

## Baseline → Final

| Metric | Baseline (Iter 1, H000) | Final Best (Iter 10, H009) | Delta |
| --- | ---: | ---: | ---: |
| `val_exact_match` | 11.11% (2/18) | **66.67% (12/18)** | **+55.56 pp** |
| `train_exact_match` | 8.33% (1/12) | **100.00% (12/12)** | **+91.67 pp** |
| `runtime_ms` | 0.56 ms | 16.54 ms (re-verified: 16.94 ms) | +15.98 ms |
| `prompt_chars` | 207 | 880 | +673 |
| `format_valid` | PASS (30/30) | PASS (30/30) | PASS |
| `prompt_length_under_4000` | PASS (207 < 4000) | PASS (880 < 4000) | PASS |
| `runtime_under_10s` | PASS (0.56 <= 5000) | PASS (16.54 <= 5000) | PASS |

## Iteration Lineage

| Iter | Parent | Hypothesis | Decision | `valEM` | `trainEM` | `runtime_ms` | Key Change |
| ---: | ---: | --- | --- | ---: | ---: | ---: | --- |
| 1 | - | H000 | BASELINE | 11.11% (2/18) | 8.33% (1/12) | 0.56 | Naive last-number / first-sentence seed |
| 2 | 1 | H001 | KEEP | 22.22% (4/18) | 41.67% (5/12) | 1.48 | Math v1: unit rates, container products, `%` discount |
| 3 | 2 | H002 | KEEP | 27.78% (5/18) | 41.67% (5/12) | 6.48 | Stateful clause ledger, payment/change, splits, relative multipliers |
| 4 | 3 | H003 | OUTER_ESCALATE | 27.78% (5/18) | 50.00% (6/12) | 8.32 | Preserved conditional premises before final question clause (`pe-tr-06` fixed → 6/6 train math; val tied) |
| 5 | 4 | H004 | KEEP | 50.00% (9/18) | 83.33% (10/12) | 17.39 | Joint 2-hop `(p1, p2)` bridge-entity scoring + basic span extraction |
| 6 | 5 | H005 | KEEP | 61.11% (11/18) | 100.00% (12/12) | 29.31 | Rich syntactic/typed Hop-2 span extraction, best-sentence picker, refined `prompt.md` |
| 7 | 6 | H006 | KEEP | 66.67% (12/18) | 100.00% (12/12) | 21.74 | Blind-spot audit: cross-sentence rates, safe containers, word-boundary bridges, case-sensitive typed NP, safe year-distractor penalty |
| 8 | 7 | H007 | KEEP (tie-break) | 66.67% (12/18) | 100.00% (12/12) | 16.80 | Deep audit round 2 + pre-compiled regexes & passage metadata cache (`-4.94 ms`) |
| 9 | 8 | H008 | OUTER_ESCALATE | 61.11% (11/18) | 91.67% (11/12) | 16.98 | Regressed `pe-tr-03` via false combined-rate match |
| 10 | 8 | H009 | KEEP (tie-break) | 66.67% (12/18) | 100.00% (12/12) | 16.54 | Clean ablation from H007 (dropped combined-rate, `RE_LOC_3`, 1-word `RE_BY_PERSON`; `-0.26 ms`) |

## Pareto Frontier (`compositeScore` max vs `runtime_ms` min)

10/10 iterations eligible; **4 non-dominated Pareto front points**:
- Iter 1 (`BASELINE`, H000): `11.11%` @ `0.56 ms`
- Iter 2 (`KEEP`, H001): `22.22%` @ `1.48 ms`
- Iter 3 (`KEEP`, H002): `27.78%` @ `6.48 ms`
- Iter 10 (`KEEP`, H009): `66.67%` @ `16.54 ms` (dominated Iter 5, 6, 7, and 8)

## Archived Artifacts

- [discovered_workflow.mjs](file:///Users/rogers/.t3/projects/rsi-anything/challenges/prompt-evolution-eval/results/discovered_workflow.mjs)
- [frontier.json](file:///Users/rogers/.t3/projects/rsi-anything/challenges/prompt-evolution-eval/results/frontier.json)
- [staircase.svg](file:///Users/rogers/.t3/projects/rsi-anything/challenges/prompt-evolution-eval/results/staircase.svg)
- [ledger.jsonl](file:///Users/rogers/.t3/projects/rsi-anything/challenges/prompt-evolution-eval/results/ledger.jsonl)
- [LESSONS.md](file:///Users/rogers/.t3/projects/rsi-anything/challenges/prompt-evolution-eval/results/LESSONS.md)
- [RUN_SUMMARY.md](file:///Users/rogers/.t3/projects/rsi-anything/challenges/prompt-evolution-eval/results/RUN_SUMMARY.md)
