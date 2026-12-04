# Security guide — @raiton/storage

**English** | [Français](./security.fr.md)

## Threat model

`@raiton/storage` assumes the host application owns authentication, authorization and tenant resolution. The module enforces storage-level policy and must fail closed when it cannot prove a decision.

Protected assets: object bytes, object metadata, bucket topology, presigned tokens, credentials, scan verdicts, quota counters and audit entries.

Primary threats: cross-tenant reads, token tampering or replay, unbounded uploads, malicious files, path traversal in the local provider, quota exhaustion, accidental deletion of referenced objects and secret leakage in logs or snapshots.

## Tenant isolation

- Every entity carries an optional `tenantId`. In `multi` mode, services require an explicit tenant before listing.
- Lookups combine the bucket name and tenant. A bucket or object owned by another tenant is reported as not found; the refusal never reveals existence.
- Presigned payloads include the tenant when the bucket is tenant-scoped. Verification requires an exact match.
- Adapter implementations must filter by tenant on every list and lookup. Do not rely on the caller to filter after loading.

## Presigned URLs

- Tokens are HMAC-SHA256 signed over a compact JSON payload.
- The payload binds version, operation (`put`/`get`), bucket, key, tenant, principal, content type, max size, expiry and a random nonce.
- Verification uses a constant-time signature comparison, rejects malformed tokens, expired tokens and out-of-scope operations with stable opaque errors.
- Signing secrets come from `RAITON_STORAGE_PRESIGN_SECRET` (or the configured env name) or an explicit host secret. If none is configured the kernel generates an ephemeral secret; enable `presign.requireSecret` in production to refuse that mode.
- Never place a secret in a URL. The token is the signed payload, not a credential.

## Upload and antivirus policy

- Uploads are checked against `limits.maxUploadBytes` before any write.
- The declared MIME type is compared with magic-byte detection when `limits.requireMimeMatch` is true. A mismatch is refused.
- When the antivirus capability is enabled, `skipScan` is refused. The object is persisted as `pending`, scanned, then marked `available` only on a `clean` verdict.
- Infected or blocked payloads become `quarantined`; downloads are refused with `STORAGE_OBJECT_QUARANTINED`. Release is explicit, audited and requires the `storage:admin` scope on exposed surfaces.
- The deterministic scanner is for tests and local development. Provide a real `AntivirusScanner` in production and keep `antivirus.failClosed` enabled.

## Quotas

- Quotas apply to bytes, object count and bandwidth, per tenant, user or bucket.
- Uploads and downloads call the quota check before touching bytes. The refusal includes `details.dimension`.
- Default quotas are conservative (1 GiB, 100 000 objects). Set a dimension to `0` to make it unlimited.
- Bandwidth usage is recorded when a download succeeds.

## Local provider

- The configured root is resolved to an absolute path.
- Keys are split into segments; empty segments, `.` and `..` are rejected before any filesystem call.
- The resolved target must remain under the root. Any escape attempt fails with `STORAGE_OBJECT_KEY_INVALID`.
- Tenant and bucket directories isolate payloads on disk. The memory, local and S3-compatible providers prefix remote keys with the tenant, so two tenants never share a path.

## Secrets and observability

- Credentials are read from environment variables named in configuration. They are never stored in records, events or snapshots.
- Audit contexts redact keys matching secret-like patterns (token, password, secret, key, credential, signature).
- Events carry an event id, UTC timestamp, tenant, actor and correlation id. They never carry object bytes or presigned tokens.
- Contract snapshots contain names, paths, scopes and versions only.

## Vault and compliance hooks

- `StorageVaultHook` can encrypt bytes before the provider write and decrypt on read when an object is classified `sensitive`/`secret` or explicitly marked encrypted.
- `StorageComplianceHook` can classify an object and supply a retention duration; the result is persisted as metadata and `retentionUntil`.
- `StorageModuleHooks.references()` lets other modules declare that they reference an object. Deletion and lifecycle runs check references before acting.

## Operational checklist

- [ ] `presign.requireSecret` is enabled and the secret is provided by a secret manager.
- [ ] Remote provider credentials are injected from the environment or Vault.
- [ ] Multi-tenant mode is enabled when more than one tenant shares the deployment.
- [ ] A production antivirus scanner is configured with fail-closed behaviour.
- [ ] Quotas are declared per tenant and monitored.
- [ ] Lifecycle jobs run with a reviewed rule set and dry-run is used first.
- [ ] Audit retention and access are governed by `@raiton/compliance`.
