# AuroraDB Monitoring and Telemetry

AuroraDB exports structured Prometheus metrics, OpenTelemetry distributed traces, and slow-query audit logs so platform teams can diagnose latency regressions before SLOs breach.

## Metrics Endpoint and Scrape Settings

Each node serves `/metrics` on port `9408` using OpenMetrics text format. The recommended scrape interval is `15` seconds, and internal ring buffers retain `24` hours of high-resolution histograms even if the external collector experiences temporary downtime.

## Slow Query Logging

Statements executing longer than `slow_query_threshold_ms = 250` milliseconds are logged to `sys.slow_queries` along with redacted bind parameters, buffer hit counts, and executor plan nodes. Raw string literals are scrubbed by default (`redact_sql_literals = true`) to protect customer privacy.

## Alerting Thresholds

The bundled alert pack pages on-call engineers when p99 read latency exceeds `120ms` for `5` consecutive minutes, disk usage crosses `85%`, or dead-tuple bloat exceeds `30%` on any table larger than `10 GB`.
