# AuroraDB Caching

AuroraDB layers a shared page buffer pool inside each storage node with an optional prepared-statement result cache at the gateway proxy. Effective caching keeps hot working sets in memory and shields disks from repetitive point lookups.

## Buffer Pool Sizing

By default, AuroraDB assigns `buffer_pool_ratio = 0.65` (65% of container RAM) to the shared page pool using a clock-sweep eviction policy with frequency weighting (`2Q` scan resistance). Sequential analytics scans run through a capped `32 MB` ring buffer so large table reads do not evict hot OLTP pages.

## Gateway Result Cache

Deterministic read queries marked with `/*+ CACHE(ttl=30s) */` are eligible for gateway-level response caching. The result cache honors table epoch invalidation, so committed writes automatically expire stale entries within `150ms` across all proxy instances.

## Cold Start Warmup

After a primary restart, the `buffer_warmup_enabled = true` flag restores the top `50000` most-frequently accessed page IDs saved prior to shutdown. Warmup finishes asynchronously while serving traffic.
