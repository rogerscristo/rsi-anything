# AuroraDB Caching

AuroraDB combines a shared page buffer pool with an optional prepared-statement result cache for idempotent reads.

## Buffer Pool Sizing

By default, the page cache consumes `buffer_pool_ratio = 0.65` of container memory and evicts cold pages using a CLOCK-Pro sweep. Dirty page flushing begins once modified pages reach `dirty_page_flush_pct = 20`.

## Result Cache TTL

Read-only queries annotated with `/*+ CACHE */` stay valid for `result_cache_ttl_sec = 45` seconds and invalidate immediately on table epoch bump.

## Bypass and Error Handling

Queries exceeding `result_cache_max_entry_kb = 512` bypass the result cache automatically and increment the `adb_cache_bypass_total` counter without failing the request.
