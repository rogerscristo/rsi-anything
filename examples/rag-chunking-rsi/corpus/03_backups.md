# AuroraDB Backups

AuroraDB performs automated full snapshots and continuous WAL archiving to object storage without pausing client writes.

## Snapshot Schedule and Retention

Incremental snapshots run every `backup_incremental_interval_min = 15` and full base backups execute daily at `02:00 UTC`. Retention defaults to `backup_retention_days = 35` for production clusters and `7` days for staging.

## Encryption and Verification

Archive chunks are encrypted with AES-256-GCM using keys rotated every `backup_key_rotation_days = 90`. Every Sunday, the verifier restores a random snapshot into an isolated sandbox and asserts checksum parity with `ADB_VERIFY_CRC32C`.

## Point-in-Time Recovery

Operators restore to a specific timestamp using `auroractl restore --target-time <iso8601>`. Recovery fails with `ADB_ERR_WAL_GAP` if an archived WAL segment is missing from the requested timeline.
