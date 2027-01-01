# Example: Perf Algorithm RSI (`log-search-perf-rsi`)

A zero-dependency, live CPU benchmarking example demonstrating exact-match-guarded algorithmic optimization over 15,000 deterministic log records and 60 multi-token queries:

- **Deterministic corpus (`corpus.mjs`):** Mulberry32-seeded generator with 15,000 records and 60 queries including shared 3-char prefix clusters (`auth`/`author`/`audit`, `cache`/`cached`/`caching`, `parse`/`parser`/`partial`, etc.).
- **Four real strategies (`search_engine.mjs`):**
  - `linear_scan` — slow exact baseline (re-tokenizes every record on every query).
  - `lossy_prefix_only` — fast but broken 3-char prefix shortcut (vetoed by `exact_match_100pct`).
  - `normalized_linear` — pre-normalized `Set` scan (faster, 100% exact).
  - `inverted_token_index` — real `Map<string, Int32Array>` inverted index with shortest-first posting-list intersection (large live speedup, 100% exact).
- **Live CPU harness (`evaluate.mjs`):** computes brute-force ground truth, times warmup + timed rounds with `performance.now()`, writes `out/benchmark_report.json` (`p50Ms`, `p95Ms`, `qps`, `speedupVsLinear`, `exactMatchPct`, `mismatchedQueries`), and enforces `exact_match_100pct`.

## Run It

```bash
node evaluate.mjs
bash run-demo.sh          # writes artifacts to ./demo-output/
RSI_DEMO_TEMP=1 bash run-demo.sh   # CI/temp mode with auto-cleanup
```
