# AuroraDB Sharding

AuroraDB partitions tables horizontally using consistent hash ranges mapped across shard groups.

## Rebalance Thresholds

The shard coordinator triggers an automated split whenever a single shard exceeds `shard_split_size_gb = 32` or sustains more than `shard_split_qps = 18000` for ten minutes.

## Cross-Shard Queries

Scatter-gather queries time out after `cross_shard_timeout_ms = 4000` and return `ADB_ERR_SHARD_TIMEOUT` if any participating shard stalls. Operators can disable cross-shard joins with `allow_cross_shard_join = false`.

## Placement Affinity

Regional pinning uses `placement_zone_lock = true` to keep regulated tenant shards inside a single geographic failure domain while keeping standby replicas local.
