# Migration guide — @raiton/storage

**English** | [Français](./migration.fr.md)

## Versioning policy

- The package follows SemVer. `0.x` releases may still adjust the adapter contract.
- `CONFIG_VERSION` versions `raiton-storage.config.json`. A configuration file with an unknown version is refused before startup.
- `CONTRACT_VERSION` versions the public CQRS/HTTP/event surface. A breaking change requires a major release, a migration note and an updated contract snapshot.
- Adapter, event payload, route and configuration changes are breaking when an existing host would fail or change behaviour.

## Upgrading to 0.1.0

This is the first implementation of the foundation. There is no runtime data to migrate from a previous release.

1. Install the package:

   ```bash
   bun add @raiton/storage@^0.1.0
   ```

2. Initialise or review the configuration:

   ```bash
   bunx raiton-storage storage init --preset local
   bunx raiton-storage storage doctor --json
   ```

3. Generate the persistence plan if you use a database:

   ```bash
   bunx raiton-storage storage generate --orm prisma --dialect postgres
   ```

4. Implement the generated `StorageAdapter` with your ORM. Object bytes stay in providers; the adapter stores metadata only.

5. Mount `StoragePlugin` in the Raiton application, or call `StorageRuntime.use(kernel)` in tests and scripts.

6. Configure a stable presign secret and provider credentials in production:

   ```bash
   RAITON_STORAGE_PRESIGN_SECRET=...
   RAITON_STORAGE_S3_ACCESS_KEY=...
   RAITON_STORAGE_S3_SECRET_KEY=...
   ```

## Configuration changes

- Unknown capability, missing dependency, incomplete adapter, missing secret or out-of-range value is a startup error by design. Fix the named field rather than disabling validation.
- Disabling a capability removes its routes, commands, MCP tools and consumers. Existing rows and provider bytes are not deleted.
- `providers.list` keys are logical provider names used by buckets. The `kind` selects the implementation (`memory`, `local`, `s3`, `r2`, `gcs`).
- Changing the default provider does not move existing objects. Declare a new bucket or run an explicit copy job.
- `persistence.orm` enables the generated adapter lookup. Regenerate the adapter after changing ORM or dialect.

## Adapter contract changes

The `StorageAdapter` interface is the persistence boundary. When it changes:

1. Bump the package major (or minor during `0.x`).
2. Regenerate the adapter with `raiton storage generate`.
3. Implement the added methods and keep tenant filtering on every list/lookup.
4. Run `bun run typecheck` and `bun test tests` in the host project.
5. Document the change here and in `CHANGELOG.md`.

The generated skeleton throws on every unimplemented method, so an incomplete adapter is detected by `StorageKernel.validate()` before the first request when its `capabilities` array is incomplete.

## Event payload changes

Event names are versioned with `defineEvent`. Adding an optional field is backward compatible. Removing or renaming a field, changing a type or changing a semantic requires a new event version and a migration note. Contract snapshots must be regenerated.

## Route and command changes

HTTP paths, CQRS names and MCP tool names are public. A rename is breaking. Keep the old path as an alias for at least one minor release and document deprecation in `CHANGELOG.md`.

## Presigned token changes

Tokened payloads carry `version: 1`. Changing the payload shape or signing input requires a new version and a support window for both versions, because tokens may outlive a deployment.

## Rollback

- Configuration rollback: restore the previous `raiton-storage.config.json`. Unknown fields are ignored; unknown capability values are refused.
- Adapter rollback: keep the previous adapter implementation and database migrations additive. Never drop columns that an older revision still reads.
- Provider rollback: objects written by a newer provider must remain readable by the older provider. Keep bucket keys and content types stable.
- Presigned rollback: invalidate tokens by rotating the signing secret. Old tokens then fail with `STORAGE_PRESIGN_INVALID`.

## Getting help

Run `raiton storage doctor --json` and include the `checks` array, the package version, the Raiton version and the redacted configuration in any issue. Never include credentials, presigned tokens or object bytes.
