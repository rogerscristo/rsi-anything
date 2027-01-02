# Tiny ML Autoresearch — Autonomous RSI Run Summary

## Run Configuration
- **Workspace:** `/Users/rogers/.t3/projects/rsi-anything/challenges/tiny-ml-autoresearch/` (Node.js default mode)
- **RSI Policy:** `--min-delta 0.005 --tie-break-min train_wall_clock_ms --tie-break-delta 20`
- **Hard Guardrails:** `wall_clock_under_5s` (`<= 5000ms`), `finite_val_bpc` (`finite && > 0`), `valid_probabilities` (`sum_err <= 1e-3 && min_prob > 0`)
- **Corpus:** `synth-infra-logs-prose-v1` (24,000 train chars, 4,000 held-out val chars, closed vocab `V = 67`)
- **Rules honored:** Only `train.mjs` edited during evolution; `evaluate.mjs`, `corpus.mjs`, and `seed.mjs` untouched; no `git` commands run; backups kept in `/tmp/tml_iter_<N>.mjs` and cleaned after verification; `trainText` only used for training (`_valText` untouched).

## Overall Result
- **Baseline (Iter 1, H000):** `compositeScore = 4.6510`, `val_bpc = 5.3490`, `train_bpc = 5.3226`, `train_wall_clock_ms = 1.08ms`
- **Final Winner (Iter 11, H010):** `compositeScore = 8.5074`, `val_bpc = 1.4926`, `train_bpc = 0.2876`, `train_wall_clock_ms = 1380.77ms`
- **Total Gain:** **`+3.8564` compositeScore** (`-3.8564` BPC, **72.1% reduction** in held-out validation bits-per-character)
- **Guardrails:** 11/11 iterations passed all 3 guardrails. Final winner: `max_prob_sum_err = 6.66e-16`, `min_prob = 1.00e-5`, `train_wall_clock_ms = 1380.77ms` (3.6x headroom under 5,000ms).

## Full Iteration Table

| Iter | Parent | Hyp | Decision | `compositeScore` | `val_bpc` | `train_bpc` | `min_prob` | `train_ms` | Model / Hypothesis |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| 1 | - | H000 | BASELINE | 4.6510 | 5.3490 | 5.3226 | 6.23e-4 | 1.08 | Unigram Laplace baseline seed |
| 2 | 1 | H001 | KEEP | 7.0547 | 2.9453 | 0.6765 | 7.94e-12 | 4.99 | Interpolated order-3 n-gram (Dirichlet backoff) |
| 3 | 2 | H002 | KEEP | 7.3736 | 2.6264 | 0.4679 | 3.70e-12 | 8.85 | Interpolated order-4 Witten-Bell n-gram |
| 4 | 3 | H003 | KEEP | 8.0713 | 1.9287 | 0.4661 | 3.24e-7 | 19.81 | Modified Kneser-Ney order-6 (continuation counts, D1/D2/D3+) |
| 5 | 4 | H004 | OUTER_ESCALATE | 7.9958 | 2.0042 | 0.6521 | 1.66e-6 | 26.30 | PPM-C order-8 with full & update exclusion |
| 6 | 5 | H005 | OUTER_ESCALATE | 7.9691 | 2.0309 | 0.6350 | 1.75e-7 | 24.15 | PPM-D order-10 with full & update exclusion |
| 7 | 4 | H006 | KEEP | 8.2506 | 1.7494 | 0.3403 | 7.53e-8 | 515.93 | Hashed n-gram + skip-gram + class logreg (AdaGrad) |
| 8 | 7 | H007 | KEEP | 8.4060 | 1.5940 | 0.2340 | 5.49e-7 | 1123.90 | Rich structural hashed softmax (32K, tokens, digits, syntax, shuffled) |
| 9 | 8 | H008 | REVERT | 8.3843 | 1.6157 | 0.2463 | 1.85e-7 | 1707.87 | Structural RLE-skeleton hashed softmax (64K, diff L2, dropout) |
| 10 | 8 | H009 | KEEP | 8.4253 | 1.5747 | 0.2687 | 2.93e-6 | 873.66 | Hybrid ensemble: Rich structural softmax + MKN order-6 pool |
| 11 | 10 | H010 | KEEP | **8.5074** | **1.4926** | 0.2876 | **1.00e-5** | 1380.77 | **3-family ensemble: Softmax + MKN-6 + Digit-collapsed MKN-6** |

## Pareto Frontier (`compositeScore` max vs `train_wall_clock_ms` min)
7 non-dominated points across 11 eligible iterations:
1. **Iter 11 (H010, KEEP):** `8.5074` @ `1380.77ms` — best overall accuracy (3-family hybrid ensemble)
2. **Iter 10 (H009, KEEP):** `8.4253` @ `873.66ms` — strictly dominated H007 (`8.4060` @ `1123.90ms`)
3. **Iter 7 (H006, KEEP):** `8.2506` @ `515.93ms` — compact hashed logistic regression
4. **Iter 4 (H003, KEEP):** `8.0713` @ `19.81ms` — best fast generative model (sub-20ms MKN order-6)
5. **Iter 3 (H002, KEEP):** `7.3736` @ `8.85ms` — sub-10ms Witten-Bell order-4
6. **Iter 2 (H001, KEEP):** `7.0547` @ `4.99ms` — sub-5ms Dirichlet order-3
7. **Iter 1 (H000, BASELINE):** `4.6510` @ `1.08ms` — baseline seed

## Key Findings
1. **Tail calibration drives held-out BPC:** Dirichlet order-3 (`H001`) and Witten-Bell order-4 (`H002`) suffered `min_prob ~ 1e-12` on unseen entity transitions. Switching to **Modified Kneser-Ney order-6** (`H003`) lifted `min_prob` by 5 orders of magnitude (`3.24e-7`) and cut `val_bpc` by `0.6977` in under `20ms`.
2. **PPM exclusion diagnostic:** Classic PPM-C (`H004`, `1.7387` digit train BPC) and PPM-D (`H005`, `1.6056` digit train BPC) excelled on numeric entropy, but update exclusion over-backed-off on deterministic alpha/punctuation structure, leaving them slightly behind MKN-6 on held-out `val_bpc`.
3. **Discriminative structural features unlock generalization:** Hashed context softmax with skip-grams, character-class patterns, delimiter skeletons, token history, line-offset buckets, and bracket/quote state (`H006` -> `H007`) drove `val_bpc` down to `1.5940`, slashing `whitespace` train BPC to `0.0055` and `punctuation` to `0.0369`.
4. **Multi-family diversity beats over-parameterization:** Expanding the single model to 64K buckets and 26 features (`H008`) overfit slightly (`1.6157`, reverted). Branching back to H007 and pooling with **MKN-6** (`H009`: `1.5747`, faster at `873.66ms`) and a **digit-collapsed MKN-6** (`H010`: **`1.4926`**, `min_prob = 1.00e-5`) produced the best overall result.

## Archived Artifacts
- `results/discovered_train.mjs` — winning H010 implementation
- `results/frontier.json` — Pareto frontier and top candidates JSON
- `results/staircase.svg` — RSI score progression chart
- `results/ledger.jsonl` — complete 11-iteration ledger
- `results/LESSONS.md` — distilled lessons from `rsi distill`
- `results/RUN_SUMMARY.md` — this summary
