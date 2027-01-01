# AuroraDB Schema Migrations

AuroraDB uses expand-and-contract online schema changes so applications remain available during deployments.

## Dual-Write Backfill

Adding a non-nullable column triggers an asynchronous backfill worker paced at `migration_batch_size = 2000` rows per batch with a `migration_batch_pause_ms = 50` delay between batches.

## Safety Guards

Destructive statements such as `DROP COLUMN` require `allow_destructive_ddl = true` inside the migration manifest. Running a blocked statement aborts immediately with `ADB_ERR_DDL_BLOCKED`.

## Rollback Window

Metadata version snapshots remain pinned for `schema_rollback_window_hours = 48` so operators can revert a faulty schema cutover with `auroractl migrate rollback`.
