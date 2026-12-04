import {t} from "raiton/contracts"

const actor = {
  actorId: t.optional(t.string()),
  correlationId: t.optional(t.string()),
}

const tenant = {tenantId: t.optional(t.string())}

const objectRef = {
  objectId: t.optional(t.string()),
  bucket: t.optional(t.string()),
  key: t.optional(t.string()),
}

// Outputs --------------------------------------------------------------------

export const BucketOutput = t.object({
  id: t.string(),
  tenantId: t.optional(t.string()),
  name: t.string(),
  provider: t.string(),
  region: t.optional(t.string()),
  access: t.string(),
  versioning: t.boolean(),
  metadata: t.optional(t.any()),
  createdAt: t.string(),
  updatedAt: t.string(),
})

export const ObjectOutput = t.object({
  id: t.string(),
  tenantId: t.optional(t.string()),
  bucket: t.string(),
  key: t.string(),
  provider: t.string(),
  contentType: t.string(),
  size: t.number(),
  hash: t.string(),
  etag: t.optional(t.string()),
  status: t.string(),
  classification: t.optional(t.string()),
  metadata: t.optional(t.any()),
  createdBy: t.optional(t.string()),
  originalName: t.optional(t.string()),
  retentionUntil: t.optional(t.string()),
  storageClass: t.optional(t.string()),
  createdAt: t.string(),
  updatedAt: t.string(),
  deletedAt: t.optional(t.string()),
})

export const ObjectResultOutput = t.object({
  object: ObjectOutput,
  body: t.optional(t.string()),
})

export const DeleteResultOutput = t.object({
  deleted: t.boolean(),
  object: t.optional(ObjectOutput),
  variants: t.number(),
  references: t.number(),
})

export const PresignOutput = t.object({
  id: t.string(),
  url: t.string(),
  token: t.string(),
  operation: t.string(),
  bucket: t.string(),
  key: t.string(),
  expiresAt: t.string(),
  contentType: t.optional(t.string()),
  maxSize: t.optional(t.number()),
  tenantId: t.optional(t.string()),
})

export const PresignPayloadOutput = t.object({
  version: t.number(),
  operation: t.string(),
  bucket: t.string(),
  key: t.string(),
  tenantId: t.optional(t.string()),
  principalId: t.optional(t.string()),
  contentType: t.optional(t.string()),
  maxSize: t.optional(t.number()),
  expiresAt: t.string(),
  nonce: t.string(),
})

export const VariantOutput = t.object({
  id: t.string(),
  tenantId: t.optional(t.string()),
  objectId: t.string(),
  bucket: t.string(),
  key: t.string(),
  sourceKey: t.string(),
  name: t.string(),
  width: t.number(),
  height: t.number(),
  fit: t.string(),
  format: t.string(),
  quality: t.number(),
  contentType: t.string(),
  size: t.number(),
  hash: t.string(),
  status: t.string(),
  stripExif: t.boolean(),
  metadata: t.optional(t.any()),
  createdAt: t.string(),
  updatedAt: t.string(),
})

export const MultipartPartOutput = t.object({
  partNumber: t.number(),
  size: t.number(),
  hash: t.string(),
  etag: t.optional(t.string()),
  uploadedAt: t.string(),
})

export const MultipartOutput = t.object({
  id: t.string(),
  tenantId: t.optional(t.string()),
  bucket: t.string(),
  key: t.string(),
  contentType: t.string(),
  principalId: t.optional(t.string()),
  status: t.string(),
  parts: t.array(MultipartPartOutput),
  size: t.optional(t.number()),
  expiresAt: t.string(),
  createdAt: t.string(),
  updatedAt: t.string(),
  completedAt: t.optional(t.string()),
  objectId: t.optional(t.string()),
  metadata: t.optional(t.any()),
})

export const ScanOutput = t.object({
  id: t.string(),
  tenantId: t.optional(t.string()),
  objectId: t.optional(t.string()),
  bucket: t.optional(t.string()),
  key: t.optional(t.string()),
  engine: t.string(),
  engineVersion: t.string(),
  status: t.string(),
  signature: t.optional(t.string()),
  action: t.string(),
  scannedAt: t.string(),
  metadata: t.optional(t.any()),
})

export const QuotaOutput = t.object({
  id: t.string(),
  tenantId: t.optional(t.string()),
  scope: t.string(),
  principalId: t.optional(t.string()),
  bucket: t.optional(t.string()),
  maxBytes: t.number(),
  maxObjects: t.number(),
  maxBandwidthBytes: t.number(),
  enforce: t.boolean(),
  metadata: t.optional(t.any()),
  createdAt: t.string(),
  updatedAt: t.string(),
})

export const QuotaMetricsOutput = t.object({
  tenantId: t.optional(t.string()),
  usage: t.any(),
  byQuota: t.array(t.any()),
})

export const LifecycleOutput = t.object({
  id: t.string(),
  tenantId: t.optional(t.string()),
  name: t.string(),
  bucket: t.string(),
  prefix: t.optional(t.string()),
  action: t.string(),
  afterDays: t.number(),
  transitionClass: t.optional(t.string()),
  enabled: t.boolean(),
  referenceCheck: t.boolean(),
  metadata: t.optional(t.any()),
  createdAt: t.string(),
  updatedAt: t.string(),
})

export const LifecycleRunOutput = t.object({
  rules: t.number(),
  evaluated: t.number(),
  executed: t.number(),
  skipped: t.number(),
  conflicts: t.number(),
  results: t.array(t.any()),
})

export const HealthOutput = t.object({
  status: t.string(),
  mode: t.string(),
  adapter: t.string(),
  defaultProvider: t.string(),
  provider: t.string(),
  capabilities: t.array(t.string()),
  contractVersion: t.string(),
  migrations: t.any(),
  counts: t.any(),
  checks: t.array(t.any()),
})

// Bodies ---------------------------------------------------------------------

export const DeclareBucketBody = t.object({
  name: t.string().min(1),
  provider: t.optional(t.string()),
  region: t.optional(t.string()),
  access: t.optional(t.string()),
  versioning: t.optional(t.boolean()),
  metadata: t.optional(t.any()),
  ...tenant,
  ...actor,
})

export const BucketsQuery = t.object({
  provider: t.optional(t.string()),
  access: t.optional(t.string()),
  ...tenant,
})

export const GetObjectHttpQuery = t.object({
  ...objectRef,
  download: t.optional(t.boolean()),
  ...tenant,
})

export const ListObjectsHttpQuery = t.object({
  bucket: t.optional(t.string()),
  prefix: t.optional(t.string()),
  status: t.optional(t.string()),
  contentType: t.optional(t.string()),
  limit: t.optional(t.number()),
  ...tenant,
})

export const DeleteObjectBody = t.object({
  ...objectRef,
  force: t.optional(t.boolean()),
  reason: t.optional(t.string()),
  ...tenant,
  ...actor,
})

export const ReleaseObjectBody = t.object({
  ...objectRef,
  reason: t.optional(t.string()),
  ...tenant,
  ...actor,
})

export const PresignBody = t.object({
  bucket: t.string().min(1),
  key: t.string().min(1),
  operation: t.optional(t.string()),
  principalId: t.optional(t.string()),
  contentType: t.optional(t.string()),
  maxSize: t.optional(t.number()),
  ttlSeconds: t.optional(t.number()),
  ...tenant,
  ...actor,
})

export const VerifyPresignHttpQuery = t.object({
  token: t.string().min(1),
  operation: t.optional(t.string()),
  principalId: t.optional(t.string()),
  contentType: t.optional(t.string()),
  size: t.optional(t.number()),
  ...tenant,
})

export const CompleteUploadBody = t.object({
  bucket: t.string().min(1),
  key: t.string().min(1),
  contentType: t.string().min(1),
  body: t.string().min(1),
  classification: t.optional(t.string()),
  metadata: t.optional(t.any()),
  originalName: t.optional(t.string()),
  ...tenant,
  ...actor,
})

export const InitiateMultipartBody = t.object({
  bucket: t.string().min(1),
  key: t.string().min(1),
  contentType: t.string().min(1),
  size: t.optional(t.number()),
  principalId: t.optional(t.string()),
  ttlSeconds: t.optional(t.number()),
  ...tenant,
  ...actor,
})

export const UploadPartBody = t.object({
  uploadId: t.string().min(1),
  partNumber: t.number(),
  body: t.string().min(1),
  ...tenant,
  ...actor,
})

export const CompleteMultipartBody = t.object({
  uploadId: t.string().min(1),
  parts: t.optional(t.array(t.any())),
  ...tenant,
  ...actor,
})

export const AbortMultipartBody = t.object({
  uploadId: t.string().min(1),
  ...tenant,
  ...actor,
})

export const CreateVariantBody = t.object({
  ...objectRef,
  profile: t.any(),
  ...tenant,
  ...actor,
})

export const VariantsQuery = t.object({
  objectId: t.optional(t.string()),
  bucket: t.optional(t.string()),
  status: t.optional(t.string()),
  ...tenant,
})

export const DeclareQuotaBody = t.object({
  scope: t.optional(t.string()),
  principalId: t.optional(t.string()),
  bucket: t.optional(t.string()),
  maxBytes: t.optional(t.number()),
  maxObjects: t.optional(t.number()),
  maxBandwidthBytes: t.optional(t.number()),
  enforce: t.optional(t.boolean()),
  metadata: t.optional(t.any()),
  ...tenant,
  ...actor,
})

export const QuotaQuery = t.object({...tenant})

export const ScanBody = t.object({
  ...objectRef,
  ...tenant,
  ...actor,
})

export const ScansQuery = t.object({
  objectId: t.optional(t.string()),
  bucket: t.optional(t.string()),
  status: t.optional(t.string()),
  ...tenant,
})

export const DeclareLifecycleBody = t.object({
  name: t.string().min(1),
  bucket: t.string().min(1),
  prefix: t.optional(t.string()),
  action: t.optional(t.string()),
  afterDays: t.optional(t.number()),
  transitionClass: t.optional(t.string()),
  enabled: t.optional(t.boolean()),
  referenceCheck: t.optional(t.boolean()),
  metadata: t.optional(t.any()),
  ...tenant,
  ...actor,
})

export const RunLifecycleBody = t.object({
  ruleId: t.optional(t.string()),
  dryRun: t.optional(t.boolean()),
  ...tenant,
  ...actor,
})

export const LifecycleQuery = t.object({
  bucket: t.optional(t.string()),
  enabled: t.optional(t.boolean()),
  ...tenant,
})

/**
 * Schema-first surface consumed by REST, OpenAPI, MCP, Studio and AI structured
 * outputs. Every entry delegates to the same CQRS handler and guards.
 */
export const STORAGE_HTTP_CONTRACTS = {
  "storage.bucket.declare": {method: "POST", path: "/storage/buckets", input: DeclareBucketBody, output: BucketOutput, scopes: ["storage:write"]},
  "storage.bucket.list": {method: "GET", path: "/storage/buckets", input: BucketsQuery, output: t.array(BucketOutput), scopes: ["storage:read"]},

  "storage.object.get": {method: "GET", path: "/storage/objects/get", input: GetObjectHttpQuery, output: ObjectResultOutput, scopes: ["storage:read"]},
  "storage.object.list": {method: "GET", path: "/storage/objects", input: ListObjectsHttpQuery, output: t.array(ObjectOutput), scopes: ["storage:read"]},
  "storage.object.delete": {method: "POST", path: "/storage/objects/delete", input: DeleteObjectBody, output: DeleteResultOutput, scopes: ["storage:write"]},
  "storage.object.release": {method: "POST", path: "/storage/scan/release", input: ReleaseObjectBody, output: ObjectOutput, scopes: ["storage:admin"]},

  "storage.presign": {method: "POST", path: "/storage/presign", input: PresignBody, output: PresignOutput, scopes: ["storage:presign"]},
  "storage.presign.verify": {method: "GET", path: "/storage/presign/verify", input: VerifyPresignHttpQuery, output: PresignPayloadOutput, scopes: ["storage:presign"]},

  "storage.upload.complete": {method: "POST", path: "/storage/uploads/complete", input: CompleteUploadBody, output: ObjectOutput, scopes: ["storage:write"]},

  "storage.multipart.initiate": {method: "POST", path: "/storage/multipart", input: InitiateMultipartBody, output: MultipartOutput, scopes: ["storage:write"]},
  "storage.multipart.part": {method: "POST", path: "/storage/multipart/parts", input: UploadPartBody, output: MultipartOutput, scopes: ["storage:write"]},
  "storage.multipart.complete": {method: "POST", path: "/storage/multipart/complete", input: CompleteMultipartBody, output: ObjectOutput, scopes: ["storage:write"]},
  "storage.multipart.abort": {method: "POST", path: "/storage/multipart/abort", input: AbortMultipartBody, output: MultipartOutput, scopes: ["storage:write"]},

  "storage.variant": {method: "POST", path: "/storage/variants", input: CreateVariantBody, output: VariantOutput, scopes: ["storage:write"]},
  "storage.variant.list": {method: "GET", path: "/storage/variants", input: VariantsQuery, output: t.array(VariantOutput), scopes: ["storage:read"]},

  "storage.quota.declare": {method: "POST", path: "/storage/quotas", input: DeclareQuotaBody, output: QuotaOutput, scopes: ["storage:admin"]},
  "storage.quota.metrics": {method: "GET", path: "/storage/quotas/usage", input: QuotaQuery, output: QuotaMetricsOutput, scopes: ["storage:read"]},

  "storage.scan": {method: "POST", path: "/storage/scan", input: ScanBody, output: ScanOutput, scopes: ["storage:scan"]},
  "storage.scan.list": {method: "GET", path: "/storage/scan", input: ScansQuery, output: t.array(ScanOutput), scopes: ["storage:scan"]},

  "storage.lifecycle.declare": {method: "POST", path: "/storage/lifecycle", input: DeclareLifecycleBody, output: LifecycleOutput, scopes: ["storage:admin"]},
  "storage.lifecycle.run": {method: "POST", path: "/storage/lifecycle/run", input: RunLifecycleBody, output: LifecycleRunOutput, scopes: ["storage:admin"]},
  "storage.lifecycle.list": {method: "GET", path: "/storage/lifecycle", input: LifecycleQuery, output: t.array(LifecycleOutput), scopes: ["storage:read"]},

  "storage.health": {method: "GET", path: "/storage/health", input: t.object({}), output: HealthOutput, scopes: ["storage:read"]},
} as const
