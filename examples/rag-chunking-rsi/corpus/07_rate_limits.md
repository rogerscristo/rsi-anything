# AuroraDB Rate Limits

AuroraDB protects shared clusters from noisy neighbors using token-bucket quotas enforced at the connection proxy.

## Connection and Query Quotas

Each tenant defaults to `max_concurrent_conns_per_tenant = 120` active connections and `tenant_qps_burst_limit = 4500` requests per second. Exceeding the bucket returns `ADB_ERR_RATE_LIMITED` with a `Retry-After` header.

## Memory Guards

Individual query execution arenas are capped at `query_work_mem_mb = 256`. Plans requiring more spill temporary hash buckets to NVMe scratch storage up to `max_temp_spill_gb = 8`.

## Adaptive Backpressure

When proxy CPU stays above `backpressure_cpu_threshold_pct = 85` for 15 seconds, background analytical queries are shed first so OLTP writes keep meeting SLO targets.
