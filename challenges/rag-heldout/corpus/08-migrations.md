# AuroraDB Schema Migrations

AuroraDB supports zero-downtime schema evolution using metadata-only catalog updates whenever possible and asynchronous backfill workers for destructive or type-changing DDL statements.

## Expand-and-Contract Workflow

Adding a nullable column or default constant completes in constant metadata time. For column renames or type conversions, `auroradb-cli migrate plan` generates a three-phase expand-and-contract script that dual-writes to the shadow column before swapping reads atomically.

## Lock Acquisition Safety

Every DDL migration inherits a strict `ddl_lock_timeout_ms = 2000` guard so queued schema changes never stall incoming production traffic behind a slow reader. If lock acquisition fails, the migration pauses and retries after `3` seconds with jitter up to `10` attempts before aborting cleanly.

## Backfill Throttling

Online backfill workers process batches of `5000` rows per transaction and sleep automatically whenever primary CPU utilization rises above `70%`. Progress percentages and ETA estimates appear in `sys.migration_jobs`.
