# AuroraDB Connection Pooling

AuroraDB embeds a multiplexing connection pooler inside every gateway proxy so thousands of stateless microservice workers can safely share a bounded set of backend database sessions.

## Pooling Modes

The default mode is `pool_mode = "transaction"`, which returns a backend server connection to the pool immediately after each commit or rollback. Applications relying on session-level temporary tables or advisory locks must connect to the dedicated `session` pooler listener on port `5433` instead of the default port `5432`.

## Pool Sizing and Queues

Each backend shard group exposes `default_pool_size = 60` server connections per gateway node with an overflow reserve of `15` connections (`reserve_pool_size = 15`). Client requests wait in a FIFO queue for up to `pool_wait_timeout_ms = 5000` milliseconds before receiving a `53300` saturation error.

## Idle Cleanup

Unused client sockets are evicted after `idle_client_timeout_sec = 600` seconds. Prepared statements are transparently cached per backend connection using server-side plan handles so transaction pooling preserves prepared-plan speedups.
