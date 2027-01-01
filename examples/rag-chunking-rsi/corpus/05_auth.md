# AuroraDB Authentication

AuroraDB enforces mTLS for node-to-node traffic and short-lived scoped tokens for client connections.

## Password and Token Lifetimes

Client JWT tokens expire after `auth_jwt_ttl_seconds = 900` and must be signed with Ed25519 keys. Service accounts rotate static API credentials every `api_key_max_age_days = 60` or receive `ADB_ERR_CREDENTIAL_EXPIRED`.

## Failed Login Lockout

After `auth_max_failed_attempts = 5` consecutive invalid passwords from the same source IP, AuroraDB locks authentication attempts for `auth_lockout_duration_sec = 300` and logs an audit event.

## Row-Level Security

Tenant isolation policies run automatically when `rls_enforce_mode = "strict"`. Queries omitting a bound tenant claim fail immediately with `ADB_ERR_MISSING_TENANT_CLAIM`.
