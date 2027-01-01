# AuroraDB Authentication and Access Control

AuroraDB enforces mutually authenticated TLS 1.3 for all network connections and layers role-based access control (RBAC) on top of short-lived identity credentials. Plaintext password connections are rejected unless explicitly allowed inside a loopback test sandbox.

## Token Lifetimes and Rotation

Service accounts authenticate with signed OIDC bearer tokens validated against the configured JWKS endpoint. Access tokens expire after `900` seconds (`token_ttl_sec = 900`), and JWKS public keys are refreshed every `300` seconds with an automatic fallback cache on transient DNS errors.

## Role Hierarchy and Scopes

Every cluster ships with three built-in role templates: `aurora_reader`, `aurora_writer`, and `aurora_admin`. Fine-grained row security policies inspect `current_setting('aurora.tenant_id')` so multi-tenant services cannot read across customer boundaries. Privilege escalation requires dual approval in the audit plane.

## Failed Login Lockout

To deter credential stuffing, AuroraDB applies progressive throttling after `5` consecutive failed authentication attempts from the same IP address within a `10`-minute window. The offending client IP is temporarily locked for `15` minutes and emits an `auth.lockout.triggered` security event.
