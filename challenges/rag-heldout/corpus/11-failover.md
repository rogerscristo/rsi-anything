# AuroraDB Automatic Failover

AuroraDB uses a Raft-backed consensus monitor across three independent fault domains to detect primary failures and promote the most up-to-date standby replica without split-brain writes.

## Health Checks and Election

Standbys and monitors exchange heartbeats every `500` milliseconds. If the primary fails to respond for `failover_timeout_ms = 6000` milliseconds (`12` missed heartbeats), the consensus group revokes its write lease using a fencing epoch token and initiates leader election.

## Promotion Criteria

The monitor prefers standbys inside the quorum sync pool that have the highest replayed WAL LSN. Before opening client traffic, the newly promoted primary waits up to `3000ms` for in-flight proxy connections to drain and re-verifies storage fence ownership.

## Planned Switchover

During kernel upgrades or instance resizing, operators run `auroradb-cli cluster switchover --target replica-b`. Planned switchovers flush dirty buffers, pause writes briefly for sub-second cutover (typically under `800ms`), and demote the previous primary cleanly as a healthy standby.
