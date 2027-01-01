# AuroraDB Monitoring

AuroraDB exports OpenTelemetry traces and Prometheus counters on dedicated internal port `telemetry_listen_port = 9188`.

## Slow Query Logging

Statements executing longer than `slow_query_threshold_ms = 180` are emitted to the structured audit stream with redacted literal values. Explain plans are sampled for `slow_query_explain_sample_pct = 10` percent of flagged calls.

## Alerting Thresholds

Critical pages fire when p99 commit latency exceeds `alert_p99_commit_ms = 120` for three minutes or when free disk drops below `alert_disk_free_pct = 15`.

## Metrics Retention

Local ring-buffer diagnostics retain raw 1-second samples for `metrics_ring_retention_hours = 6` to aid incident triage even when the external collector is unreachable.
