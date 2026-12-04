# AGENTS.md — @raiton/storage

## Mission

Maintain executable storage for the Raiton framework: providers, buckets, objects, presigned URLs, multipart uploads, image variants, quotas, antivirus and lifecycle. The module orchestrates the host runtime and module hooks; it never reimplements auth, crypto, queues, an ORM or an image codec.

## Invariants

1. **No object without a tenant and a policy.** Tenant filters fail closed; a cross-tenant access returns the same refusal as a missing resource.
2. **No secret in any surface.** Logs, events, errors, audit contexts, presigned tokens and contract snapshots must never contain a secret, a credential or a private key. Sanitize on write.
3. **Fail closed.** Unknown capability, missing dependency, incomplete adapter, missing provider credential, invalid presign token, expired multipart upload or exceeded quota must throw a stable `StorageError`.
4. **A clean scan is mandatory.** An object becomes `available` only after the antivirus verdict is `clean`. Infected or blocked uploads stay `quarantined` and are audited.
5. **Presigned tokens are bounded.** Tenant, principal, operation, content type, max size and TTL are part of the signed payload and verified on use.
6. **Deletion is explicit.** Reference checks run through module hooks unless `force` is set. Lifecycle actions support dry-run and always produce an audit entry.
7. **Capabilities are explicit.** A disabled capability mounts no route, table, command, MCP tool or consumer. Services assert their capability before doing work.
8. **One handler per action.** REST, GraphQL, MCP, CLI and Studio delegate to the same CQRS handler and guards.
9. **Bytes belong to providers.** The adapter stores metadata only. Never persist object bytes in the database or in an event.
10. **The core stays dependency-light.** Memory and local providers keep the module testable without a cloud SDK. S3-compatible signing uses Web Crypto/Node crypto and `fetch`.

## Layout

| Path | Purpose |
|---|---|
| `source/types.ts` | Capabilities, domain model, adapter contract, hooks and configuration types. |
| `source/config.ts` | Defaults, presets, capability resolution, validation and config loading. |
| `source/kernel.ts` | `StorageKernel`, `StorageRuntime`, service wiring, health and events. |
| `source/services/` | Providers, buckets, uploads, presigned, multipart, images, quotas, antivirus, lifecycle, audit and hooks. |
| `source/adapters/memory.ts` | Deterministic in-memory adapter. |
| `source/cqrs/` | Schema-first commands/queries and Raiton handlers. |
| `source/http/` | REST/OpenAPI schema-first contracts. |
| `source/mcp/` | MCP server and tools with scopes and annotations. |
| `source/agents/` | Agent tools with scopes and structured schemas. |
| `source/studio/` | Studio resource metadata. |
| `source/graphql/` | Optional GraphQL field metadata. |
| `source/persistence/` | Canonical model, SQL and ORM adapter generator. |
| `source/plugin.ts` | Raiton plugin, adapter/provider injection and health export. |
| `source/commands/` + `source/bin/` | `raiton storage ...` CLI. |
| `tests/` | Foundation, storage security, CLI, exports and contract snapshot. |
| `specs/` | SpecKit programme (gitignored, never published). |

## Commands

```bash
bun install
bun run typecheck
bun test tests
bun source/bin/index.ts storage doctor --json
bun source/bin/index.ts storage capabilities --json
```

## Adding a capability

1. Read `specs/001-storage-foundation/spec.md` and add the capability definition in `source/types.ts`.
2. Add the minimum contract to `StorageAdapter`; keep the core ORM-agnostic.
3. Implement the service, wire it in `StorageKernel`, add schema-first contracts, CQRS handlers and HTTP contracts.
4. Add the capability to `IMPLEMENTED_CAPABILITIES` only after tests cover the happy path and each failure mode.
5. Emit a typed event, write an audit entry and add a health check.
6. Update docs EN/FR, `llms.txt`, `CHANGELOG.md` and the contract snapshot.

## Testing

- Use `MemoryStorageAdapter`, `TestClock`, `MemoryStorageProvider` and `LocalStorageProvider`.
- Cover presign tampering and expiry, quota dimensions, multipart ordering and idempotence, variant keys and EXIF policy, EICAR quarantine, lifecycle dry-run/reference conflicts and tenant isolation.
- Never assert on a real cloud bucket, a real credential or personal data.
- Run `bun test tests` and `bun run typecheck` before declaring a change complete.

## Documentation language

`README.md` and `docs/*.md` are English. `README.fr.md` and `docs/*.fr.md` are the faithful French translations with a language selector. `README.en.md` is forbidden. Keep both versions aligned in the same change.
