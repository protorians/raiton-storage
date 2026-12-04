# Error catalogue — @raiton/storage

**English** | [Français](./errors.fr.md)

Every public error carries a stable `code`, an HTTP `status`, a French default message, a `docsUrl` and optional `details`. Codes never depend on the existence of a record or a tenant, so they are safe to return to clients.

```ts
import {STORAGE_ERRORS, StorageError} from "@raiton/storage"

throw new StorageError(STORAGE_ERRORS.QUOTA_EXCEEDED, {dimension: "bytes", used, limit})
```

| Code | HTTP | Meaning |
|---|---|---|
| `STORAGE_CONFIG_INVALID` | 500 | The storage configuration is invalid or incomplete. |
| `STORAGE_CONTRACT_INCOMPATIBLE` | 500 | The configuration or contract version is incompatible. |
| `STORAGE_CAPABILITY_UNKNOWN` | 500 | The requested capability is unknown. |
| `STORAGE_CAPABILITY_DEPENDENCY` | 500 | A required capability dependency is missing. |
| `STORAGE_CAPABILITY_NOT_IMPLEMENTED` | 501 | The capability is not implemented in this revision. |
| `STORAGE_CAPABILITY_DISABLED` | 403 | The capability is disabled in configuration. |
| `STORAGE_SECRET_MISSING` | 500 | A required environment secret is missing. |
| `STORAGE_ADAPTER_MISSING` | 500 | No persistence adapter is configured. |
| `STORAGE_ADAPTER_INCOMPLETE` | 500 | The adapter does not support an enabled capability. |
| `STORAGE_TENANT_REQUIRED` | 403 | A tenant is required by the current mode. |
| `STORAGE_TENANT_FORBIDDEN` | 403 | Cross-tenant access is refused. |
| `STORAGE_PERMISSION_DENIED` | 403 | The operation is not permitted by the access policy. |
| `STORAGE_PROVIDER_UNKNOWN` | 500 | The provider name is not registered. |
| `STORAGE_PROVIDER_UNAVAILABLE` | 503 | The provider is unreachable. |
| `STORAGE_PROVIDER_FAILED` | 502 | The provider returned an error. |
| `STORAGE_BUCKET_NOT_FOUND` | 404 | The bucket does not exist for this tenant. |
| `STORAGE_BUCKET_INVALID` | 422 | The bucket name or definition is invalid. |
| `STORAGE_BUCKET_EXISTS` | 409 | A bucket with this name already exists for the tenant. |
| `STORAGE_BUCKET_NOT_EMPTY` | 409 | The bucket still contains live objects. |
| `STORAGE_OBJECT_NOT_FOUND` | 404 | The object does not exist for this tenant. |
| `STORAGE_OBJECT_NOT_AVAILABLE` | 409 | The object is pending, archived in an incompatible state, or not released. |
| `STORAGE_OBJECT_QUARANTINED` | 423 | The object is quarantined and cannot be downloaded. |
| `STORAGE_OBJECT_DELETED` | 410 | The object has been deleted. |
| `STORAGE_OBJECT_TOO_LARGE` | 413 | The payload exceeds the configured upload limit. |
| `STORAGE_OBJECT_KEY_INVALID` | 422 | The object key is empty, too long, or contains a traversal segment. |
| `STORAGE_CONTENT_TYPE_MISMATCH` | 422 | The declared MIME type does not match the detected content. |
| `STORAGE_CONTENT_TYPE_BLOCKED` | 415 | The content type or extension is blocked by policy. |
| `STORAGE_PRESIGN_INVALID` | 401 | The presigned token is malformed, tampered or unknown. |
| `STORAGE_PRESIGN_EXPIRED` | 410 | The presigned token has expired. |
| `STORAGE_PRESIGN_SCOPE_DENIED` | 403 | The token does not cover this tenant, principal, operation or content type. |
| `STORAGE_PRESIGN_LIMIT_EXCEEDED` | 413 | The requested size exceeds the token bound. |
| `STORAGE_MULTIPART_NOT_FOUND` | 404 | The multipart upload does not exist for this tenant. |
| `STORAGE_MULTIPART_INVALID` | 422 | The multipart operation is invalid for the current state. |
| `STORAGE_MULTIPART_PART_INVALID` | 422 | A part number, hash or payload is invalid. |
| `STORAGE_MULTIPART_PART_TOO_SMALL` | 413 | A part is smaller than the configured minimum. |
| `STORAGE_MULTIPART_INCOMPLETE` | 409 | Parts are missing or not contiguous from 1. |
| `STORAGE_MULTIPART_EXPIRED` | 410 | The multipart upload has expired. |
| `STORAGE_QUOTA_NOT_FOUND` | 404 | The quota does not exist for this tenant. |
| `STORAGE_QUOTA_EXCEEDED` | 429 | A quota dimension is exceeded; `details.dimension` identifies it. |
| `STORAGE_QUOTA_INVALID` | 422 | The quota definition is invalid. |
| `STORAGE_SCAN_FAILED` | 502 | The antivirus scan failed and fail-closed policy applies. |
| `STORAGE_SCAN_INFECTED` | 422 | The payload was detected as malicious. |
| `STORAGE_VARIANT_INVALID` | 422 | The image or variant profile is invalid. |
| `STORAGE_VARIANT_NOT_FOUND` | 404 | The variant does not exist for this tenant. |
| `STORAGE_LIFECYCLE_RULE_NOT_FOUND` | 404 | The lifecycle rule does not exist for this tenant. |
| `STORAGE_LIFECYCLE_INVALID` | 422 | The lifecycle rule is invalid. |
| `STORAGE_REFERENCE_CONFLICT` | 409 | Another module references the object; deletion was refused. |
| `STORAGE_UPLOAD_NOT_FOUND` | 404 | The upload session does not exist for this tenant. |
| `STORAGE_UPLOAD_EXPIRED` | 410 | The upload session has expired. |

## Remediation hints

- `STORAGE_CONFIG_INVALID`: run `raiton storage doctor --json`; it names the faulty field.
- `STORAGE_SECRET_MISSING`: define the env variable named in `details` or switch to the memory/local provider in development.
- `STORAGE_ADAPTER_INCOMPLETE`: regenerate the adapter with `raiton storage generate` and implement the missing methods.
- `STORAGE_QUOTA_EXCEEDED`: read `details.dimension` (`bytes`, `objects`, `bandwidth`), then raise the quota or delete objects.
- `STORAGE_REFERENCE_CONFLICT`: remove the upstream references, or force deletion with an explicit reason and audit trail.
- `STORAGE_SCAN_INFECTED`: keep the object quarantined; release only after a documented false-positive review.
