# Changelog

All notable changes to `@raiton/storage` are documented here. The format follows Keep a Changelog and the package uses Semantic Versioning.

## 0.1.0-beta.3 — 2026-12-23

### Added

- Decorated mountable artifacts (controllers, CQRS handlers, GraphQL resolvers, MCP servers, schedulers and queue processors) with `@Hookable()` so host applications can observe them with `@HookFor` hooks, plus `tests/hookable.test.ts`.

### Changed

- Raised the Raiton target framework range to `6.23.2-beta.51` across the manifest, configuration and documentation.
- Aligned bilingual documentation with English as the default version.

## [0.1.0-beta.2] — 2026-12-21

### Changed

- Raised the Raiton target framework range to `^6.22.0-beta.48` across the manifest, configuration and documentation.

## [0.1.0] — 2026-12-04

### Added

- Foundation: validated configuration, `StorageKernel`, `StorageRuntime`, idempotent `StoragePlugin`, health checks, typed lifecycle events and audit.
- Providers: memory, local filesystem, and S3-compatible (S3, R2, GCS interoperability) byte providers behind `StorageProvider`.
- Buckets and objects: declaration, access policy, tenant-scoped lookup, upload finalization, MIME sniffing, deletion and listing.
- Presigned: HMAC-SHA256 tokens bounded by tenant, principal, operation, content type, size and TTL, with expiry and tampering checks.
- Multipart: initiation, parts with hashes and ordering, idempotent completion, abort and expired-upload cleanup.
- Images: deterministic variant plans (resize, crop, format, quality) with EXIF stripping policy metadata.
- Quotas: tenant/user/bucket dimensions for bytes, objects and bandwidth, usage metrics and explicit refusals.
- Antivirus: scanner contract, deterministic EICAR/blocked-type scanner, quarantine and explicit release.
- Lifecycle: retention, archive, transition and deletion rules with dry-run and module reference checks.
- Surfaces: CQRS commands/queries, REST contracts, MCP tools, agent tools, Studio resources, GraphQL metadata and job descriptors.
- Persistence: canonical entities, SQL generation for PostgreSQL/MySQL/SQLite and ORM adapter skeletons.
- CLI: `raiton storage init|doctor|capabilities|bucket|upload|presign|lifecycle|generate` with JSON output and stable exit codes.
- Tests: foundation, security capabilities, CLI, exports and a versioned contract snapshot.
- Documentation: English and French README, error catalogue, security and migration guides.
