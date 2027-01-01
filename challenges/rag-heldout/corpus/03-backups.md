# AuroraDB Backups and Point-in-Time Recovery

AuroraDB combines scheduled full snapshots with continuous WAL archival so clusters can recover from accidental drops, schema mistakes, or regional outages with minimal data loss.

## Snapshot Schedule and Retention

Automated full snapshots run daily at `02:00 UTC` during the default maintenance window. Snapshots are encrypted using AES-256-GCM before upload to object storage and retained for `35` days by default (`backup_retention_days = 35`). Compliance workspaces can raise retention up to `365` days by enabling immutable object-lock policies.

## Point-in-Time Recovery (PITR)

Continuous WAL archiving uploads completed `16 MB` segments every `60` seconds or whenever a segment fills. To restore a cluster to an exact timestamp, execute `auroradb-cli backup restore --target-time "2026-08-14T09:15:00Z"`. AuroraDB provisions a separate recovery cluster so production traffic stays unaffected during verification.

## Restore Drills

Quarterly automated restore drills verify checksum integrity and measure recovery time objective (RTO). A healthy 1 TB cluster finishes cold restore and index verification in under `18` minutes using parallel stream decompression.
