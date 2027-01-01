# AuroraDB Table Partitioning

Declarative partitioning lets AuroraDB organize huge append-mostly tables into manageable physical segments so queries prune irrelevant history and retention jobs drop expired slices instantaneously.

## Range and List Strategies

Time-series tables typically use `PARTITION BY RANGE (created_at)` with monthly or daily slices. Regional compliance datasets can combine list partitioning (`PARTITION BY LIST (region_code)`) with sub-partitions to isolate EU and US records onto separate tablespaces.

## Automated Retention Management

The partition manager daemon (`partition_auto_manage = true`) pre-creates future slices `7` days ahead of boundary rollover so inserts never hit a missing-partition error. Expired partitions older than the declared retention policy (`RETENTION '180 days'`) are detached and purged in metadata time instead of triggering expensive vacuum runs.

## Pruning Visibility

To verify that queries skip unneeded segments, run `EXPLAIN (PRUNING)` and inspect the `partitions_scanned` counter. Dynamic partition pruning supports runtime join keys and caps planner metadata overhead at `512` partitions per table without warning.
