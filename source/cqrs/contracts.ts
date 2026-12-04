import {defineCommand, defineQuery, t} from "raiton/contracts"

const ctx = {
  actorId: t.optional(t.string()),
  tenantId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
}

const objectRef = {
  objectId: t.optional(t.string()),
  bucket: t.optional(t.string()),
  key: t.optional(t.string()),
}

// Buckets --------------------------------------------------------------------

export const DeclareBucketCommand = defineCommand({
  name: "storage.bucket.declare",
  version: 1,
  payload: t.object({
    name: t.string().min(1),
    provider: t.optional(t.string()),
    region: t.optional(t.string()),
    access: t.optional(t.string()),
    versioning: t.optional(t.boolean()),
    metadata: t.optional(t.any()),
    ...ctx,
  }),
})

export const ListBucketsQuery = defineQuery({
  name: "storage.bucket.list",
  version: 1,
  payload: t.object({
    provider: t.optional(t.string()),
    access: t.optional(t.string()),
    ...ctx,
  }),
})

// Objects --------------------------------------------------------------------

export const GetObjectQuery = defineQuery({
  name: "storage.object.get",
  version: 1,
  payload: t.object({
    ...objectRef,
    download: t.optional(t.boolean()),
    ...ctx,
  }),
})

export const ListObjectsQuery = defineQuery({
  name: "storage.object.list",
  version: 1,
  payload: t.object({
    bucket: t.optional(t.string()),
    prefix: t.optional(t.string()),
    status: t.optional(t.string()),
    contentType: t.optional(t.string()),
    limit: t.optional(t.number()),
    ...ctx,
  }),
})

export const DeleteObjectCommand = defineCommand({
  name: "storage.object.delete",
  version: 1,
  payload: t.object({
    ...objectRef,
    force: t.optional(t.boolean()),
    reason: t.optional(t.string()),
    ...ctx,
  }),
})

export const ReleaseObjectCommand = defineCommand({
  name: "storage.object.release",
  version: 1,
  payload: t.object({
    ...objectRef,
    reason: t.optional(t.string()),
    ...ctx,
  }),
})

// Presigned ------------------------------------------------------------------

export const PresignCommand = defineCommand({
  name: "storage.presign",
  version: 1,
  payload: t.object({
    bucket: t.string().min(1),
    key: t.string().min(1),
    operation: t.optional(t.string()),
    principalId: t.optional(t.string()),
    contentType: t.optional(t.string()),
    maxSize: t.optional(t.number()),
    ttlSeconds: t.optional(t.number()),
    ...ctx,
  }),
})

export const VerifyPresignQuery = defineQuery({
  name: "storage.presign.verify",
  version: 1,
  payload: t.object({
    token: t.string().min(1),
    operation: t.optional(t.string()),
    principalId: t.optional(t.string()),
    contentType: t.optional(t.string()),
    size: t.optional(t.number()),
    ...ctx,
  }),
})

// Uploads --------------------------------------------------------------------

export const CompleteUploadCommand = defineCommand({
  name: "storage.upload.complete",
  version: 1,
  payload: t.object({
    bucket: t.string().min(1),
    key: t.string().min(1),
    contentType: t.string().min(1),
    body: t.string().min(1),
    classification: t.optional(t.string()),
    metadata: t.optional(t.any()),
    originalName: t.optional(t.string()),
    ...ctx,
  }),
})

// Multipart ------------------------------------------------------------------

export const InitiateMultipartCommand = defineCommand({
  name: "storage.multipart.initiate",
  version: 1,
  payload: t.object({
    bucket: t.string().min(1),
    key: t.string().min(1),
    contentType: t.string().min(1),
    size: t.optional(t.number()),
    principalId: t.optional(t.string()),
    ttlSeconds: t.optional(t.number()),
    ...ctx,
  }),
})

export const UploadPartCommand = defineCommand({
  name: "storage.multipart.part",
  version: 1,
  payload: t.object({
    uploadId: t.string().min(1),
    partNumber: t.number(),
    body: t.string().min(1),
    ...ctx,
  }),
})

export const CompleteMultipartCommand = defineCommand({
  name: "storage.multipart.complete",
  version: 1,
  payload: t.object({
    uploadId: t.string().min(1),
    parts: t.optional(t.array(t.any())),
    ...ctx,
  }),
})

export const AbortMultipartCommand = defineCommand({
  name: "storage.multipart.abort",
  version: 1,
  payload: t.object({uploadId: t.string().min(1), ...ctx}),
})

// Variants -------------------------------------------------------------------

export const CreateVariantCommand = defineCommand({
  name: "storage.variant",
  version: 1,
  payload: t.object({
    ...objectRef,
    profile: t.any(),
    ...ctx,
  }),
})

export const ListVariantsQuery = defineQuery({
  name: "storage.variant.list",
  version: 1,
  payload: t.object({
    objectId: t.optional(t.string()),
    bucket: t.optional(t.string()),
    status: t.optional(t.string()),
    ...ctx,
  }),
})

// Quotas ---------------------------------------------------------------------

export const DeclareQuotaCommand = defineCommand({
  name: "storage.quota.declare",
  version: 1,
  payload: t.object({
    scope: t.optional(t.string()),
    principalId: t.optional(t.string()),
    bucket: t.optional(t.string()),
    maxBytes: t.optional(t.number()),
    maxObjects: t.optional(t.number()),
    maxBandwidthBytes: t.optional(t.number()),
    enforce: t.optional(t.boolean()),
    metadata: t.optional(t.any()),
    ...ctx,
  }),
})

export const QuotaMetricsQuery = defineQuery({
  name: "storage.quota.metrics",
  version: 1,
  payload: t.object({...ctx}),
})

// Antivirus ------------------------------------------------------------------

export const ScanCommand = defineCommand({
  name: "storage.scan",
  version: 1,
  payload: t.object({
    ...objectRef,
    ...ctx,
  }),
})

export const ListScansQuery = defineQuery({
  name: "storage.scan.list",
  version: 1,
  payload: t.object({
    objectId: t.optional(t.string()),
    bucket: t.optional(t.string()),
    status: t.optional(t.string()),
    ...ctx,
  }),
})

// Lifecycle ------------------------------------------------------------------

export const DeclareLifecycleCommand = defineCommand({
  name: "storage.lifecycle.declare",
  version: 1,
  payload: t.object({
    name: t.string().min(1),
    bucket: t.string().min(1),
    prefix: t.optional(t.string()),
    action: t.optional(t.string()),
    afterDays: t.optional(t.number()),
    transitionClass: t.optional(t.string()),
    enabled: t.optional(t.boolean()),
    referenceCheck: t.optional(t.boolean()),
    metadata: t.optional(t.any()),
    ...ctx,
  }),
})

export const RunLifecycleCommand = defineCommand({
  name: "storage.lifecycle.run",
  version: 1,
  payload: t.object({
    ruleId: t.optional(t.string()),
    dryRun: t.optional(t.boolean()),
    ...ctx,
  }),
})

export const ListLifecycleQuery = defineQuery({
  name: "storage.lifecycle.list",
  version: 1,
  payload: t.object({
    bucket: t.optional(t.string()),
    enabled: t.optional(t.boolean()),
    ...ctx,
  }),
})

// Health ---------------------------------------------------------------------

export const StorageHealthQuery = defineQuery({
  name: "storage.health",
  version: 1,
  payload: t.object({}),
})
