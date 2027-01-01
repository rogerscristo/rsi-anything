# AuroraDB Rate Limits and Quotas

AuroraDB protects shared clusters from noisy neighbors using token-bucket rate limiters enforced at the gateway proxy before queries enter the planner. Quotas can be scoped globally, per role, or per tenant identifier.

## Default Request Caps

Standard workspaces allow `1200` read requests per second (`max_reads_per_sec = 1200`) and `400` write requests per second (`max_writes_per_sec = 400`). Burst allowance equals `2x` the sustained rate over a `5`-second bucket refill window. Exceeded calls return HTTP-equivalent proxy code `429` with a `Retry-After` hint header.

## Concurrency and Query Cost

In addition to request rates, each role is bounded by `max_concurrent_queries = 80`. Queries whose estimated planner cost exceeds `50000` units are routed to the low-priority batch queue unless tagged with an approved workload profile.

## Temporary Overrides

During planned backfills or launches, operators can issue time-boxed quota lifts with `auroradb-cli quota boost --role etl_bot --ttl 2h`. Overrides expire automatically without a server restart and record the operator identity in `sys.audit_events`.
