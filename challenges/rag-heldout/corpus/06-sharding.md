# AuroraDB Sharding

Horizontal scaling in AuroraDB splits large tables across independent shard groups managed by the placement coordinator. Each shard owns a contiguous slice of the hash ring and replicates independently.

## Hash Ring and Shard Keys

Tables become sharded via `DISTRIBUTE BY HASH(tenant_id)`. AuroraDB allocates `256` virtual buckets per shard group so adding capacity migrates small balanced slices rather than rewriting entire tables. Choosing a high-cardinality shard key prevents hot partitions and uneven disk consumption.

## Online Rebalancing

When cluster disk imbalance exceeds `15%` (`rebalance_skew_threshold_pct = 15`), the coordinator schedules online bucket moves. Each background move throttles copy throughput to `120 MB/s` (`rebalance_max_mb_per_sec = 120`) so foreground transactional queries stay within latency SLOs.

## Cross-Shard Queries

Queries spanning multiple shard groups execute through the scatter-gather planner. By default, AuroraDB caps cross-shard fan-out at `max_scatter_shards = 16` for interactive queries; analytical batch sessions can raise this limit explicitly.
