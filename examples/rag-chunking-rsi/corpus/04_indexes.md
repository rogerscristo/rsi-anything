# AuroraDB Indexes

AuroraDB supports B-tree, inverted GIN, and HNSW vector indexes across partitioned tables.

## Concurrent Index Builds

Use `CREATE INDEX CONCURRENTLY` to avoid blocking writers. Background workers throttle index builds to `index_build_max_io_mbps = 120` so foreground query latency stays stable.

## HNSW Vector Parameters

Approximate nearest-neighbor indexes default to `hnsw_m = 16` links per node and `hnsw_ef_construction = 128`. At query time, `hnsw_ef_search = 64` balances recall and tail latency.

## Bloat and Maintenance

Auto-compaction triggers when dead tuple ratio exceeds `index_bloat_rebuild_ratio = 0.28`. Covering indexes allow up to `max_include_columns = 12` non-key payload columns per index definition.
