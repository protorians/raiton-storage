import {defineEvent, t} from "raiton/contracts"

const envelope = {
  eventId: t.string(),
  occurredAt: t.string(),
  tenantId: t.optional(t.string()),
  actorId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
}

export const StorageInstallationCompleted = defineEvent({
  name: "storage.installation.completed",
  version: 1,
  payload: t.object({
    ...envelope,
    mode: t.string(),
    capabilities: t.array(t.string()),
    adapter: t.string(),
    provider: t.string(),
  }),
})

export const StorageStarted = defineEvent({
  name: "storage.started",
  version: 1,
  payload: t.object({
    ...envelope,
    capabilities: t.array(t.string()),
    adapter: t.string(),
    provider: t.string(),
  }),
})

export const StorageBucketDeclared = defineEvent({
  name: "storage.bucket.declared",
  version: 1,
  payload: t.object({
    ...envelope,
    bucketId: t.string(),
    name: t.string(),
    provider: t.string(),
    access: t.string(),
  }),
})

export const StoragePresignIssued = defineEvent({
  name: "storage.presign.issued",
  version: 1,
  payload: t.object({
    ...envelope,
    uploadId: t.string(),
    operation: t.string(),
    bucket: t.string(),
    key: t.string(),
    expiresAt: t.string(),
    maxSize: t.optional(t.number()),
    contentType: t.optional(t.string()),
  }),
})

export const StorageUploadCompleted = defineEvent({
  name: "storage.upload.completed",
  version: 1,
  payload: t.object({
    ...envelope,
    objectId: t.string(),
    bucket: t.string(),
    key: t.string(),
    size: t.number(),
    contentType: t.string(),
    hash: t.string(),
  }),
})

export const StorageScanCompleted = defineEvent({
  name: "storage.scan.completed",
  version: 1,
  payload: t.object({
    ...envelope,
    scanId: t.string(),
    objectId: t.optional(t.string()),
    bucket: t.optional(t.string()),
    key: t.optional(t.string()),
    status: t.string(),
    action: t.string(),
    signature: t.optional(t.string()),
  }),
})

export const StorageObjectQuarantined = defineEvent({
  name: "storage.object.quarantined",
  version: 1,
  payload: t.object({
    ...envelope,
    objectId: t.string(),
    bucket: t.string(),
    key: t.string(),
    scanId: t.string(),
    reason: t.string(),
  }),
})

export const StorageQuotaExceeded = defineEvent({
  name: "storage.quota.exceeded",
  version: 1,
  payload: t.object({
    ...envelope,
    quotaId: t.string(),
    scope: t.string(),
    dimension: t.string(),
    used: t.number(),
    limit: t.number(),
  }),
})

export const StorageVariantCreated = defineEvent({
  name: "storage.variant.created",
  version: 1,
  payload: t.object({
    ...envelope,
    variantId: t.string(),
    objectId: t.string(),
    bucket: t.string(),
    key: t.string(),
    format: t.string(),
    width: t.number(),
    height: t.number(),
  }),
})

export const StorageMultipartInitiated = defineEvent({
  name: "storage.multipart.initiated",
  version: 1,
  payload: t.object({
    ...envelope,
    uploadId: t.string(),
    bucket: t.string(),
    key: t.string(),
    expiresAt: t.string(),
  }),
})

export const StorageMultipartCompleted = defineEvent({
  name: "storage.multipart.completed",
  version: 1,
  payload: t.object({
    ...envelope,
    uploadId: t.string(),
    objectId: t.string(),
    bucket: t.string(),
    key: t.string(),
    parts: t.number(),
    size: t.number(),
  }),
})

export const StorageMultipartCleaned = defineEvent({
  name: "storage.multipart.cleaned",
  version: 1,
  payload: t.object({
    ...envelope,
    scanned: t.number(),
    expired: t.number(),
  }),
})

export const StorageLifecycleExecuted = defineEvent({
  name: "storage.lifecycle.executed",
  version: 1,
  payload: t.object({
    ...envelope,
    ruleId: t.string(),
    bucket: t.string(),
    action: t.string(),
    objectId: t.string(),
    key: t.string(),
    status: t.string(),
    dryRun: t.boolean(),
  }),
})

export const StorageObjectDeleted = defineEvent({
  name: "storage.object.deleted",
  version: 1,
  payload: t.object({
    ...envelope,
    objectId: t.string(),
    bucket: t.string(),
    key: t.string(),
    variants: t.number(),
    reason: t.optional(t.string()),
  }),
})

export const STORAGE_EVENTS = {
  StorageInstallationCompleted,
  StorageStarted,
  StorageBucketDeclared,
  StoragePresignIssued,
  StorageUploadCompleted,
  StorageScanCompleted,
  StorageObjectQuarantined,
  StorageQuotaExceeded,
  StorageVariantCreated,
  StorageMultipartInitiated,
  StorageMultipartCompleted,
  StorageMultipartCleaned,
  StorageLifecycleExecuted,
  StorageObjectDeleted,
} as const
