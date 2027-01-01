# AuroraDB Transactions

AuroraDB implements multi-version concurrency control (MVCC) for all read and write operations. Every transaction acquires a monotonically increasing logical epoch from the coordinator service so concurrent readers never block writers.

## Isolation Levels

The default isolation level is `snapshot_repeatable`, which prevents dirty reads and non-repeatable reads across shards. Workloads requiring strict serializability can set `isolation = "serializable_ssi"` per session, enabling predicate locks at the storage layer.

## Timeouts and Retries

Long-running write transactions automatically abort if they remain idle for more than `tx_idle_timeout_ms = 45000` milliseconds. Total wall-clock duration is capped at `max_tx_duration_ms = 180000` milliseconds unless elevated by an administrator role. When a serialization conflict occurs, AuroraDB returns SQLSTATE `40001` and recommends exponential backoff starting at `25ms` with jitter up to `6` retries.

## Savepoints

Nested error handling is supported through named savepoints (`SAVEPOINT sp_name`). Up to `64` active savepoints are permitted inside a single transaction block. Rolling back to a savepoint releases row locks acquired after that marker while keeping earlier modifications intact.
