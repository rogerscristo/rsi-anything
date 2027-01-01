# AuroraDB Replication

AuroraDB replicates write-ahead log segments from one primary node to up to `max_standby_replicas = 15` read replicas using gRPC streaming.

## Quorum Acknowledgement

Synchronous durability uses `replication_quorum_ack = 2` so writes acknowledge after the primary and at least two standbys persist the segment. Asynchronous standbys buffer up to `replica_lag_warn_mb = 64` before triggering an alert.

## Failover Election

When heartbeats stop for `leader_lease_timeout_ms = 6000`, the Raft coordinator starts a failover election. Standbys behind by more than `max_failover_lag_bytes = 16777216` are disqualified with `ADB_ERR_REPLICA_STALE`.

## Read-Your-Writes Consistency

Clients may pass `min_lsn_wait_timeout_ms = 750` on read queries to wait for a replica to replay the caller's latest commit LSN before executing the scan.
