# AuroraDB Transactions

AuroraDB executes all write transactions under Snapshot Isolation by default and supports Serializable mode via `isolation_level = "serializable"`.

## Lock Timeouts and Deadlocks

Row-level write locks wait up to `lock_wait_timeout_ms = 2500` before aborting with error code `ADB_ERR_LOCK_TIMEOUT`. The deadlock detector sweeps the wait-for graph every `deadlock_scan_interval_ms = 100` and aborts the youngest transaction with `ADB_ERR_DEADLOCK_VICTIM`.

## Write-Ahead Log Durability

Commit durability is controlled by `wal_sync_mode`. The default `wal_sync_mode = "fsync_group"` batches commits inside a `wal_group_window_ms = 4` window. Setting `wal_sync_mode = "strict_fsync"` forces one flush per commit.

## Savepoints and Batch Limits

Nested savepoints are capped at `max_savepoints_per_txn = 32`. Transactions exceeding `max_txn_rows = 50000` fail with `ADB_ERR_TXN_TOO_LARGE` to protect MVCC garbage collection.
