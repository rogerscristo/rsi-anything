# AuroraDB Replication

AuroraDB replicates write-ahead log (WAL) segments asynchronously or synchronously from a primary node to standby replicas across availability zones. Replication keeps durable copies of every committed page and powers low-latency read scaling.

## Synchronous Quorum Mode

Production clusters typically run with `replication_mode = "quorum_sync"`. A commit is acknowledged only after the primary and at least `min_sync_replicas = 2` standbys persist the WAL record to fsynced storage. Cross-region disaster recovery replicas always remain asynchronous so WAN latency spikes do not stall primary writes.

## Lag Thresholds and Catch-up

Operators monitor replication lag using the `wal_replay_lag_ms` gauge. If a standby falls behind by more than `8192 MB` of WAL history (`max_retained_wal_mb = 8192`), it transitions to `resync_required` and pulls a compressed base snapshot via `auroradb-cli replica rebuild`.

## Read Routing

Read-only clients can append `?consistency=bounded_staleness&max_lag_ms=250` to their DSN to route queries to healthy standbys whose replay lag stays within `250ms`. If all standbys exceed that bound, the proxy transparently falls back to the primary node.
