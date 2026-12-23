# @raiton/storage — Executable storage for files and media

**English** | [Français](./README.fr.md)

> S3, R2, GCS and local providers, presigned URLs, multipart uploads, image variants, quotas, antivirus and lifecycle.

**Family**: Application Services & DX  
**Target framework**: Raiton `6.23.2-beta.51`

## Objective

`@raiton/storage` turns storage policy into executable controls: one provider contract for S3, R2, GCS, local and memory, bounded presigned URLs, resumable multipart uploads, image variant plans, quotas per tenant/user/bucket, antivirus quarantine and lifecycle rules. It orchestrates the host Raiton runtime and never reimplements auth, crypto, queues or an ORM.

The module is consumed by `@raiton/knowledge`, `@raiton/notify`, `@raiton/trust`, `@raiton/studio` and business kits through published npm packages only.

## Capabilities

| Capability | What it provides | Depends on | State |
|---|---|---|---|
| `foundation` | Kernel, validated configuration, adapter, plugin, health and lifecycle. | — | Implemented |
| `providers` | S3, R2, GCS, local and memory providers, buckets and objects. | foundation | Implemented |
| `presigned` | Signed, bounded and expiring upload/download URLs. | providers | Implemented |
| `multipart` | Initiation, parts, resume, idempotent completion and cleanup. | providers | Implemented |
| `images` | Validation, resize/crop/format/quality plans and EXIF stripping policy. | providers | Implemented |
| `quotas` | Tenant/user/bucket quotas, usage, metrics and explicit refusals. | providers | Implemented |
| `antivirus` | Scan, quarantine, release and rejection policy. | providers | Implemented |
| `lifecycle` | Retention, archive, storage-class transition and deletion. | providers | Implemented |

Every capability is independently enableable. A disabled capability mounts no route, table, command, MCP tool or consumer. Disabling a capability never deletes existing data.

## Quick start

```bash
bun install
bun run typecheck
bun test tests
bun source/bin/index.ts storage init --preset local
bun source/bin/index.ts storage doctor --json
```

```ts
import "reflect-metadata"
import {
  MemoryStorageAdapter,
  StorageRuntime,
  createStorageKernel,
} from "@raiton/storage"

const kernel = createStorageKernel({}, {
  adapter: new MemoryStorageAdapter(),
  // Development-only secret. Prefer RAITON_STORAGE_PRESIGN_SECRET or @raiton/vault.
  secret: "development-signing-secret-0123456789",
})
StorageRuntime.use(kernel)

await kernel.buckets.declare({name: "assets", access: "private", tenantId: "t1"})

const object = await kernel.uploads.finalizeUpload({
  bucket: "assets",
  key: "docs/readme.txt",
  body: new TextEncoder().encode("hello storage"),
  contentType: "text/plain",
  tenantId: "t1",
})

const signed = await kernel.presigned.issue({
  bucket: "assets",
  key: "docs/upload.txt",
  operation: "put",
  contentType: "text/plain",
  maxSize: 1024,
  ttlSeconds: 300,
  tenantId: "t1",
})

const health = await kernel.health()
```

## Artifact Bridge

The Bolt is consumed through the Raiton **Artifact Bridge**, the default integration path. Its `package.json` declares:

```json
"raiton": { "artifacts": "./source/artifacts.ts" }
```

The bridge discovers and mounts `StoragePlugin`, the CQRS handlers, events, HTTP contracts, `StorageMcpServer`, agent tools, Studio resources and job descriptors. Application code does not call `app.register(new StoragePlugin())` or wire a surface manually. The programmatic plugin stays available through `@raiton/storage/plugin` for integrations outside the bridge.

## Responsibilities

| Concern | Owner |
|---|---|
| Object bytes and bucket topology | `@raiton/storage` providers |
| Presigned signing, bounds and expiry | `@raiton/storage` |
| Multipart state, part hashes and ordering | `@raiton/storage` |
| Image variant plans and EXIF policy | `@raiton/storage` (no codec dependency) |
| Quotas and usage dimensions | `@raiton/storage` |
| Antivirus orchestration and quarantine | `@raiton/storage` (scanner is pluggable) |
| Lifecycle rules and reference conflicts | `@raiton/storage` + module hooks |
| Authentication, scopes and tenant resolution | Raiton auth / host application |
| Encryption keys and KMS/HSM operations | `@raiton/vault` |
| Classification, retention and DSR evidence | `@raiton/compliance` |
| Queues, retries, DLQ and outbox | Raiton queues |
| Database and ORM | Host application, via the generated adapter |

## Public surfaces

- **REST**: schema-first contracts in `STORAGE_HTTP_CONTRACTS`, delegating to the same CQRS handlers.
- **GraphQL**: optional field metadata in `STORAGE_GRAPHQL_FIELDS`.
- **MCP**: `storage.put`, `storage.get`, `storage.list`, `storage.presign`.
- **Agents**: `STORAGE_AGENT_TOOLS` with scopes, without coupling the core to an LLM.
- **CLI**: `raiton storage init`, `doctor`, `capabilities`, `bucket`, `upload`, `presign`, `lifecycle`, `generate`.
- **Studio**: `STORAGE_STUDIO_RESOURCES` generated from contracts.
- **Jobs**: scan, variants, lifecycle, multipart cleanup and quota reconciliation in `planStorageJobs(config)`.

## APIs

```ts
kernel.buckets.declare({name, provider?, access?, tenantId?})
kernel.buckets.get(name, tenantId?)
kernel.buckets.list({tenantId?})
kernel.buckets.delete(name, tenantId?, {force?})

kernel.uploads.finalizeUpload({bucket, key, body, contentType, tenantId?})
kernel.uploads.getObject({bucket, key, objectId?, download?, tenantId?})
kernel.uploads.listObjects({bucket?, prefix?, status?, tenantId?})
kernel.uploads.deleteObject({bucket?, key?, objectId?, force?, tenantId?})

kernel.presigned.issue({bucket, key, operation, principalId?, contentType?, maxSize?, ttlSeconds?})
kernel.presigned.verify(token, {operation?, tenantId?, principalId?, contentType?, size?})

kernel.multipart.initiate({bucket, key, contentType, size?, ttlSeconds?})
kernel.multipart.uploadPart({uploadId, partNumber, body})
kernel.multipart.complete({uploadId, parts?})
kernel.multipart.abort(uploadId)
kernel.multipart.cleanup()

kernel.images.create({bucket, key?, objectId?, profile})
kernel.images.list({objectId?, bucket?, tenantId?})

kernel.quotas.declare({scope, principalId?, bucket?, maxBytes?, maxObjects?, maxBandwidthBytes?})
kernel.quotas.usage(tenantId?, bucket?)
kernel.quotas.metrics(tenantId?)

kernel.antivirus.scanObject({bucket?, key?, objectId?, tenantId?})
kernel.antivirus.release({objectId?, bucket?, key?, reason?})
kernel.lifecycle.declare({name, bucket, action, afterDays, prefix?, transitionClass?})
kernel.lifecycle.run({dryRun?, ruleId?, tenantId?})
kernel.health()
```

## Providers and persistence

- `StorageProvider` is the byte-level contract (`put`, `get`, `head`, `delete`).
- `MemoryStorageProvider` is deterministic for tests and agent evaluations.
- `LocalStorageProvider` writes under a configured root and rejects path traversal before any write.
- `S3CompatibleStorageProvider` implements AWS SigV4 for S3, Cloudflare R2 and the GCS XML interoperability endpoint without an external SDK.
- `StorageAdapter` is ORM-agnostic and stores metadata only. Generate SQL and an adapter skeleton with `raiton storage generate --orm prisma --dialect postgres`.
- `buckets` in the configuration is a startup checklist: each declared bucket is validated and `doctor` warns when it has not been declared at runtime yet.

Image variants are deterministic plans (target dimensions, format, quality, EXIF policy). The module intentionally has no image codec dependency; a host worker can materialize the planned variants.

## Security invariants

- Presigned tokens are HMAC-SHA256 signed and bounded by tenant, principal, operation, content type, size and TTL. Tampered, expired and out-of-scope tokens fail with stable opaque errors.
- Tenant filters fail closed. A cross-tenant access returns the same refusal as a missing resource.
- An object becomes `available` only after a clean scan. Infected or blocked uploads are quarantined and audited.
- Secrets are never logged, persisted or embedded in contract snapshots. Audit contexts redact secret-like keys.
- The local provider rejects `..`, empty segments and absolute escapes before touching the filesystem.
- Quotas are checked before upload and before download, with the exceeded dimension in the error details.

## Documentation

- [Error catalogue](./docs/errors.md) · [French](./docs/errors.fr.md)
- [Security](./docs/security.md) · [French](./docs/security.fr.md)
- [Migration](./docs/migration.md) · [French](./docs/migration.fr.md)
- [Agent guide](./AGENTS.md) · [llms.txt](./llms.txt)
- [Changelog](./CHANGELOG.md)

## Tests

```bash
bun test tests
```

The suite covers foundation defaults, fail-closed configuration, incomplete adapters, presign bounds and tampering, quotas, multipart ordering and idempotence, image variant plans, antivirus quarantine, lifecycle dry-run and reference conflicts, tenant isolation, the local provider, the CQRS buses, the CLI and a versioned contract snapshot.

## Deployment

- `alpha`: early prototypes, npm dist-tag `alpha`.
- `beta`: working and validation branch, npm dist-tag `beta`.
- `main`: stable, npm dist-tag `latest`.

The publish workflow runs `bun install --frozen-lockfile`, `bun run typecheck`, `bun test tests`, then publishes with provenance and creates a tag and GitHub release for every newly published version. Prerelease versions use the `next` tag when needed.

## Principles

1. No storage without a tenant and a policy: fail closed, never permissive.
2. No embedded secret: credentials come from the environment, `@raiton/vault` or a host-provided signer.
3. One handler per action: REST, GraphQL, MCP, CLI and Studio delegate to the same CQRS handler.
4. The core is ORM-agnostic and provider-agnostic; the local and memory providers keep the module testable alone.
5. Deleting data is explicit and traceable: references are checked, lifecycle actions are audited and dry-run is supported.

## License

MIT — see the repository root metadata. The package is published as `@raiton/storage` on npmjs.
