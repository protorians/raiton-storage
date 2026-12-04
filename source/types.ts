/**
 * Public contracts of @raiton/storage.
 *
 * The module turns declared storage policies into executable controls:
 * providers, buckets, objects, presigned URLs, multipart uploads, image
 * variants, quotas, antivirus scans and lifecycle rules. It orchestrates the
 * host Raiton runtime and never reimplements auth, crypto or queues.
 */

// ---------------------------------------------------------------------------
// Capabilities
// ---------------------------------------------------------------------------

export const CAPABILITIES = [
  "foundation",
  "providers",
  "presigned",
  "multipart",
  "images",
  "quotas",
  "antivirus",
  "lifecycle",
] as const

export type CapabilityId = (typeof CAPABILITIES)[number]

export const CAPABILITY_CODES = {
  foundation: "001",
  providers: "002",
  presigned: "003",
  multipart: "004",
  images: "005",
  quotas: "006",
  antivirus: "007",
  lifecycle: "008",
} as const

export type CapabilityCode = (typeof CAPABILITY_CODES)[CapabilityId]
export type CapabilityInput = CapabilityId | CapabilityCode | string

export interface CapabilityDefinition {
  id: CapabilityId
  code: CapabilityCode
  label: string
  summary: string
  requires: readonly CapabilityId[]
  aliases: readonly string[]
  service: string | null
  routes: readonly string[]
  commands: readonly string[]
  mcpTools: readonly string[]
  events: readonly string[]
}

export const CAPABILITY_DEFINITIONS: readonly CapabilityDefinition[] = [
  {
    id: "foundation",
    code: "001",
    label: "Socle et configuration",
    summary: "Noyau, configuration validée, adaptateur, plugin Raiton, diagnostic et cycle de vie.",
    requires: [],
    aliases: ["core", "socle", "base"],
    service: "StorageKernel",
    routes: ["/storage/health"],
    commands: ["init", "doctor", "capabilities", "generate"],
    mcpTools: [],
    events: ["StorageStarted", "StorageInstallationCompleted"],
  },
  {
    id: "providers",
    code: "002",
    label: "Fournisseurs et objets",
    summary: "S3, R2, GCS, local et mémoire derrière un contrat unique, buckets et objets.",
    requires: ["foundation"],
    aliases: ["provider", "s3", "r2", "gcs", "local", "objects"],
    service: "BucketService",
    routes: ["/storage/buckets", "/storage/objects", "/storage/objects/get"],
    commands: ["bucket", "upload"],
    mcpTools: ["storage.put", "storage.get", "storage.list"],
    events: ["StorageBucketDeclared", "StorageObjectDeleted"],
  },
  {
    id: "presigned",
    code: "003",
    label: "URLs présignées",
    summary: "URLs d'upload et de téléchargement signées, bornées et expirables.",
    requires: ["providers"],
    aliases: ["presign", "signed-url", "urls"],
    service: "PresignedService",
    routes: ["/storage/presign", "/storage/presign/verify"],
    commands: ["presign"],
    mcpTools: ["storage.presign", "storage.get"],
    events: ["StoragePresignIssued"],
  },
  {
    id: "multipart",
    code: "004",
    label: "Upload multipart",
    summary: "Initiation, parties, reprise, finalisation idempotente et nettoyage.",
    requires: ["providers"],
    aliases: ["multipart-upload", "parts", "resumable"],
    service: "MultipartService",
    routes: ["/storage/multipart", "/storage/multipart/parts", "/storage/multipart/complete", "/storage/multipart/abort"],
    commands: ["upload"],
    mcpTools: ["storage.put"],
    events: ["StorageMultipartInitiated", "StorageMultipartCompleted", "StorageMultipartCleaned"],
  },
  {
    id: "images",
    code: "005",
    label: "Variantes d'images",
    summary: "Validation, plans de variantes, formats, dimensions et suppression EXIF.",
    requires: ["providers"],
    aliases: ["image", "variants", "thumbnails", "transform"],
    service: "ImageService",
    routes: ["/storage/variants"],
    commands: ["upload"],
    mcpTools: ["storage.get"],
    events: ["StorageVariantCreated"],
  },
  {
    id: "quotas",
    code: "006",
    label: "Quotas",
    summary: "Quotas par tenant, utilisateur et bucket, usage et refus explicites.",
    requires: ["providers"],
    aliases: ["quota", "limits", "usage"],
    service: "QuotaService",
    routes: ["/storage/quotas", "/storage/quotas/usage"],
    commands: ["doctor"],
    mcpTools: [],
    events: ["StorageQuotaExceeded"],
  },
  {
    id: "antivirus",
    code: "007",
    label: "Antivirus",
    summary: "Scan, quarantaine, reprise et politique de rejet.",
    requires: ["providers"],
    aliases: ["scan", "malware", "quarantine"],
    service: "AntivirusService",
    routes: ["/storage/scan", "/storage/scan/release"],
    commands: ["upload", "doctor"],
    mcpTools: ["storage.put"],
    events: ["StorageScanCompleted", "StorageObjectQuarantined"],
  },
  {
    id: "lifecycle",
    code: "008",
    label: "Cycle de vie",
    summary: "Rétention, archivage, transition de classe et suppression avec preuve.",
    requires: ["providers"],
    aliases: ["retention", "archive", "transition", "delete"],
    service: "LifecycleService",
    routes: ["/storage/lifecycle", "/storage/lifecycle/run"],
    commands: ["lifecycle"],
    mcpTools: [],
    events: ["StorageLifecycleExecuted"],
  },
]

export const CAPABILITY_BY_ID: Readonly<Record<CapabilityId, CapabilityDefinition>> = Object.fromEntries(
  CAPABILITY_DEFINITIONS.map(definition => [definition.id, definition]),
) as Record<CapabilityId, CapabilityDefinition>

export const CAPABILITY_BY_CODE: Readonly<Record<string, CapabilityDefinition>> = Object.fromEntries(
  CAPABILITY_DEFINITIONS.map(definition => [definition.code, definition]),
) as Record<string, CapabilityDefinition>

/** Capabilities with a working implementation in this revision. */
export const IMPLEMENTED_CAPABILITIES: readonly CapabilityId[] = [...CAPABILITIES]

// ---------------------------------------------------------------------------
// Common value objects
// ---------------------------------------------------------------------------

export type StorageMode = "single" | "multi"
export type StorageErrorOutcome = "success" | "failure" | "denied"

export interface StorageActor {
  actorId?: string
  tenantId?: string
  scopes?: readonly string[]
  correlationId?: string
}

export interface StorageEventContext {
  tenantId?: string
  actorId?: string
  correlationId?: string
}

export interface StorageFilterContext {
  tenantId?: string
  actor?: StorageActor
}

// ---------------------------------------------------------------------------
// Providers, buckets and objects
// ---------------------------------------------------------------------------

export const PROVIDER_KINDS = ["memory", "local", "s3", "r2", "gcs"] as const
export type ProviderKind = (typeof PROVIDER_KINDS)[number]

export type BucketAccess = "private" | "public" | "signed"

export type ObjectStatus = "pending" | "available" | "quarantined" | "archived" | "deleted"
export type ObjectClassification = "public" | "internal" | "pii" | "sensitive" | "secret"

export interface Bucket {
  id: string
  tenantId?: string
  name: string
  provider: string
  region?: string
  access: BucketAccess
  versioning: boolean
  metadata?: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export interface StoredObject {
  id: string
  tenantId?: string
  bucket: string
  key: string
  provider: string
  contentType: string
  size: number
  hash: string
  etag?: string
  status: ObjectStatus
  classification?: ObjectClassification
  metadata?: Record<string, unknown>
  createdBy?: string
  originalName?: string
  retentionUntil?: string
  storageClass?: string
  createdAt: string
  updatedAt: string
  deletedAt?: string
}

export interface DeclareBucketInput {
  name: string
  provider?: string
  region?: string
  access?: BucketAccess
  versioning?: boolean
  metadata?: Record<string, unknown>
  tenantId?: string
  actor?: StorageActor
}

export interface BucketFilter {
  tenantId?: string
  provider?: string
  access?: BucketAccess
}

export interface PutObjectInput {
  bucket: string
  key: string
  body: Uint8Array
  contentType: string
  tenantId?: string
  actor?: StorageActor
  classification?: ObjectClassification
  metadata?: Record<string, unknown>
  originalName?: string
  storageClass?: string
  /** Bypass the antivirus step. Only available when the capability is disabled. */
  skipScan?: boolean
}

export interface StoredObjectFilter {
  tenantId?: string
  bucket?: string
  prefix?: string
  status?: ObjectStatus
  contentType?: string
  limit?: number
}

export interface GetObjectResult {
  object: StoredObject
  body?: Uint8Array
}

export interface DeleteObjectInput {
  bucket?: string
  key?: string
  objectId?: string
  tenantId?: string
  actor?: StorageActor
  force?: boolean
  reason?: string
}

export interface DeleteObjectResult {
  deleted: boolean
  object?: StoredObject
  variants: number
  references: number
}

// ---------------------------------------------------------------------------
// Presigned URLs
// ---------------------------------------------------------------------------

export type PresignOperation = "put" | "get"

export type UploadStatus = "issued" | "completed" | "expired" | "failed"

export interface Upload {
  id: string
  tenantId?: string
  bucket: string
  key: string
  principalId?: string
  operation: PresignOperation
  contentType?: string
  maxSize?: number
  expiresAt: string
  status: UploadStatus
  createdAt: string
  completedAt?: string
  metadata?: Record<string, unknown>
}

export interface PresignInput {
  bucket: string
  key: string
  operation?: PresignOperation
  principalId?: string
  contentType?: string
  maxSize?: number
  ttlSeconds?: number
  tenantId?: string
  actor?: StorageActor
}

export interface PresignedUrl {
  id: string
  url: string
  token: string
  operation: PresignOperation
  bucket: string
  key: string
  expiresAt: string
  contentType?: string
  maxSize?: number
  tenantId?: string
}

export interface PresignPayload {
  version: 1
  operation: PresignOperation
  bucket: string
  key: string
  tenantId?: string
  principalId?: string
  contentType?: string
  maxSize?: number
  expiresAt: string
  nonce: string
}

export interface PresignVerifyInput {
  operation?: PresignOperation
  tenantId?: string
  principalId?: string
  contentType?: string
  size?: number
}

export interface UploadFilter {
  tenantId?: string
  bucket?: string
  status?: UploadStatus
  operation?: PresignOperation
}

// ---------------------------------------------------------------------------
// Multipart uploads
// ---------------------------------------------------------------------------

export type MultipartStatus = "initiated" | "completed" | "aborted" | "expired"

export interface MultipartPart {
  partNumber: number
  size: number
  hash: string
  etag?: string
  uploadedAt: string
}

export interface MultipartUpload {
  id: string
  tenantId?: string
  bucket: string
  key: string
  contentType: string
  principalId?: string
  status: MultipartStatus
  parts: MultipartPart[]
  size?: number
  expiresAt: string
  createdAt: string
  updatedAt: string
  completedAt?: string
  objectId?: string
  metadata?: Record<string, unknown>
}

export interface InitiateMultipartInput {
  bucket: string
  key: string
  contentType: string
  size?: number
  principalId?: string
  ttlSeconds?: number
  tenantId?: string
  actor?: StorageActor
  metadata?: Record<string, unknown>
}

export interface UploadPartInput {
  uploadId: string
  partNumber: number
  body: Uint8Array
  tenantId?: string
  actor?: StorageActor
}

export interface CompleteMultipartInput {
  uploadId: string
  parts?: Array<{partNumber: number; hash?: string}>
  tenantId?: string
  actor?: StorageActor
}

export interface MultipartFilter {
  tenantId?: string
  bucket?: string
  status?: MultipartStatus
}

export interface MultipartCleanupResult {
  scanned: number
  expired: number
  uploads: MultipartUpload[]
}

// ---------------------------------------------------------------------------
// Images and variants
// ---------------------------------------------------------------------------

export const IMAGE_FORMATS = ["jpeg", "png", "webp", "avif", "gif"] as const
export type ImageFormat = (typeof IMAGE_FORMATS)[number]
export type ImageFit = "cover" | "contain" | "inside"

export interface ImageVariantProfile {
  name: string
  width: number
  height?: number
  fit?: ImageFit
  format?: ImageFormat
  quality?: number
  stripExif?: boolean
}

export interface ImageMetadata {
  contentType: string
  size: number
  width?: number
  height?: number
  format?: ImageFormat
}

export interface ImageValidationResult {
  valid: boolean
  metadata: ImageMetadata
  reason?: string
}

export interface VariantPlan {
  name: string
  key: string
  width: number
  height: number
  fit: ImageFit
  format: ImageFormat
  quality: number
  stripExif: boolean
}

export type VariantStatus = "planned" | "ready" | "failed" | "deleted"

export interface Variant {
  id: string
  tenantId?: string
  objectId: string
  bucket: string
  key: string
  sourceKey: string
  name: string
  width: number
  height: number
  fit: ImageFit
  format: ImageFormat
  quality: number
  contentType: string
  size: number
  hash: string
  status: VariantStatus
  stripExif: boolean
  metadata?: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export interface VariantFilter {
  tenantId?: string
  objectId?: string
  bucket?: string
  status?: VariantStatus
}

export interface CreateVariantInput {
  bucket: string
  key?: string
  objectId?: string
  profile: string | ImageVariantProfile
  tenantId?: string
  actor?: StorageActor
}

// ---------------------------------------------------------------------------
// Quotas
// ---------------------------------------------------------------------------

export type QuotaScope = "tenant" | "user" | "bucket"
export type QuotaDimension = "bytes" | "objects" | "bandwidth"

export interface Quota {
  id: string
  tenantId?: string
  scope: QuotaScope
  principalId?: string
  bucket?: string
  maxBytes: number
  maxObjects: number
  maxBandwidthBytes: number
  enforce: boolean
  metadata?: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export interface DeclareQuotaInput {
  scope?: QuotaScope
  principalId?: string
  bucket?: string
  maxBytes?: number
  maxObjects?: number
  maxBandwidthBytes?: number
  enforce?: boolean
  metadata?: Record<string, unknown>
  tenantId?: string
  actor?: StorageActor
}

export interface QuotaFilter {
  tenantId?: string
  scope?: QuotaScope
  principalId?: string
  bucket?: string
}

export interface QuotaUsage {
  bytes: number
  objects: number
  bandwidthBytes: number
  quotas: number
}

export interface QuotaCheck {
  allowed: boolean
  quota?: Quota
  dimension?: QuotaDimension
  used?: number
  limit?: number
  message?: string
}

export interface QuotaDecisionInput {
  tenantId?: string
  principalId?: string
  bucket?: string
  bytes?: number
  objects?: number
  direction: "upload" | "download"
}

export interface QuotaMetrics {
  tenantId?: string
  usage: QuotaUsage
  byQuota: Array<{quotaId: string; scope: QuotaScope; used: number; limit: number; dimension: QuotaDimension; exceeded: boolean}>
}

// ---------------------------------------------------------------------------
// Antivirus
// ---------------------------------------------------------------------------

export type ScanStatus = "clean" | "infected" | "blocked" | "error"
export type ScanAction = "none" | "quarantine" | "reject"

export interface ScanResult {
  id: string
  tenantId?: string
  objectId?: string
  bucket?: string
  key?: string
  engine: string
  engineVersion: string
  status: ScanStatus
  signature?: string
  action: ScanAction
  scannedAt: string
  metadata?: Record<string, unknown>
}

export interface ScanInput {
  body: Uint8Array
  contentType: string
  key?: string
  bucket?: string
  objectId?: string
  tenantId?: string
  actor?: StorageActor
}

export interface ScanVerdict {
  status: ScanStatus
  signature?: string
  metadata?: Record<string, unknown>
}

export interface AntivirusScanner {
  readonly name: string
  readonly version: string
  scan(input: {body: Uint8Array; contentType: string; key?: string}): ScanVerdict | Promise<ScanVerdict>
}

export interface ScanFilter {
  tenantId?: string
  objectId?: string
  bucket?: string
  status?: ScanStatus
}

export interface ReleaseObjectInput {
  objectId?: string
  bucket?: string
  key?: string
  reason?: string
  tenantId?: string
  actor?: StorageActor
}

// ---------------------------------------------------------------------------
// Lifecycle
// ---------------------------------------------------------------------------

export const LIFECYCLE_ACTIONS = ["retention", "archive", "transition", "delete"] as const
export type LifecycleAction = (typeof LIFECYCLE_ACTIONS)[number]

export interface LifecycleRule {
  id: string
  tenantId?: string
  name: string
  bucket: string
  prefix?: string
  action: LifecycleAction
  afterDays: number
  transitionClass?: string
  enabled: boolean
  referenceCheck: boolean
  metadata?: Record<string, unknown>
  createdAt: string
  updatedAt: string
}

export interface DeclareLifecycleRuleInput {
  name: string
  bucket: string
  prefix?: string
  action?: LifecycleAction
  afterDays?: number
  transitionClass?: string
  enabled?: boolean
  referenceCheck?: boolean
  metadata?: Record<string, unknown>
  tenantId?: string
  actor?: StorageActor
}

export interface LifecycleFilter {
  tenantId?: string
  bucket?: string
  enabled?: boolean
  action?: LifecycleAction
}

export interface LifecycleRuleResult {
  ruleId: string
  bucket: string
  action: LifecycleAction
  evaluated: number
  executed: number
  skipped: number
  conflicts: number
  objects: string[]
  dryRun: boolean
}

export interface LifecycleRunResult {
  rules: number
  evaluated: number
  executed: number
  skipped: number
  conflicts: number
  results: LifecycleRuleResult[]
}

// ---------------------------------------------------------------------------
// Hooks (ecosystem integration)
// ---------------------------------------------------------------------------

export interface ReferenceCheckInput {
  object: StoredObject
  rule?: LifecycleRule
  tenantId?: string
  actorId?: string
}

export interface ReferenceCheckResult {
  referenced: boolean
  count?: number
  module?: string
  reason?: string
}

export interface StorageModuleHooks {
  module: string
  references?(input: ReferenceCheckInput): ReferenceCheckResult | Promise<ReferenceCheckResult>
  classify?(input: {object: StoredObject; tenantId?: string; actorId?: string}): void | Promise<void>
  evidence?(entry: StorageAuditEntry): void | Promise<void>
}

export interface VaultHookInput {
  tenantId?: string
  bucket: string
  key: string
  body: Uint8Array
}

export interface StorageVaultHook {
  name: string
  encrypt?(input: VaultHookInput): Uint8Array | Promise<Uint8Array>
  decrypt?(input: VaultHookInput): Uint8Array | Promise<Uint8Array>
  sign?(data: Uint8Array): Promise<{signature: string; keyId?: string}>
}

export interface ComplianceHookInput {
  object: StoredObject
  tenantId?: string
  actorId?: string
}

export interface StorageComplianceHook {
  name: string
  classify?(input: ComplianceHookInput): {classification?: ObjectClassification; retentionDays?: number} | Promise<{classification?: ObjectClassification; retentionDays?: number}>
  record?(entry: StorageAuditEntry): void | Promise<void>
}

// ---------------------------------------------------------------------------
// Scan, health and audit
// ---------------------------------------------------------------------------

export interface StorageCheck {
  name: string
  status: "pass" | "warn" | "fail"
  message: string
  remediation?: string
}

export interface StorageHealthReport {
  status: "healthy" | "degraded" | "unhealthy"
  mode: StorageMode
  adapter: string
  defaultProvider: string
  provider: string
  capabilities: CapabilityId[]
  contractVersion: string
  migrations: {applied: number; pending: string[]}
  counts: {
    buckets: number
    objects: number
    variants: number
    uploads: number
    multipart: number
    quotas: number
    scans: number
    lifecycleRules: number
  }
  checks: StorageCheck[]
}

export type StorageAuditAction =
  | "bucket.declare"
  | "bucket.delete"
  | "object.put"
  | "object.get"
  | "object.delete"
  | "object.release"
  | "presign.issue"
  | "presign.verify"
  | "presign.deny"
  | "multipart.initiate"
  | "multipart.part"
  | "multipart.complete"
  | "multipart.abort"
  | "multipart.cleanup"
  | "variant.create"
  | "quota.declare"
  | "quota.exceeded"
  | "scan.run"
  | "scan.quarantine"
  | "lifecycle.declare"
  | "lifecycle.run"
  | "lifecycle.skip"
  | "health.check"

export interface StorageAuditEntry {
  id: string
  action: StorageAuditAction
  outcome: StorageErrorOutcome
  resourceType: string
  resourceId: string
  tenantId?: string
  actorId?: string
  correlationId?: string
  context?: Record<string, unknown>
  occurredAt: string
}

export interface StorageAuditFilter {
  tenantId?: string
  actorId?: string
  action?: StorageAuditAction
  resourceId?: string
  since?: string
  limit?: number
}

// ---------------------------------------------------------------------------
// Configuration
// ---------------------------------------------------------------------------

export type StorageOrm = "prisma" | "drizzle" | "typeorm" | "kysely" | "sequelize" | "generic"
export type StorageDialect = "postgres" | "mysql" | "sqlite"

export interface ProviderConfig {
  kind: ProviderKind
  bucket?: string
  region?: string
  endpoint?: string
  root?: string
  accessKeyEnv?: string
  secretKeyEnv?: string
}

export interface ProvidersConfig {
  default: string
  allowMemory: boolean
  allowLocal: boolean
  list: Record<string, ProviderConfig>
}

export interface BucketConfig {
  name: string
  provider?: string
  region?: string
  access?: BucketAccess
  versioning?: boolean
}

export interface PresignConfig {
  secretEnv: string
  requireSecret: boolean
  ttlSeconds: number
  maxTtlSeconds: number
  maxSizeBytes: number
  baseUrl: string
}

export interface LimitsConfig {
  maxUploadBytes: number
  maxKeyLength: number
  minPartSizeBytes: number
  maxParts: number
  maxVariants: number
  requireMimeMatch: boolean
}

export interface ImagesConfig {
  enabledFormats: ImageFormat[]
  defaultQuality: number
  stripExif: boolean
  maxDimension: number
  variants: ImageVariantProfile[]
}

export interface QuotasConfig {
  enforce: boolean
  defaultMaxBytes: number
  defaultMaxObjects: number
  defaultMaxBandwidthBytes: number
}

export interface AntivirusConfig {
  engine: "deterministic"
  failClosed: boolean
  quarantine: boolean
  blockedTypes: string[]
  maxScanBytes: number
}

export interface LifecycleConfig {
  scanIntervalHours: number
  graceDays: number
  defaultAction: LifecycleAction
  dryRun: boolean
  maxRules: number
  requireReferenceCheck: boolean
}

export interface PersistenceConfig {
  orm: string | null
  dialect: StorageDialect
  directory: string
}

export interface StorageConfig {
  mode: StorageMode
  capabilities: CapabilityId[]
  providers: ProvidersConfig
  buckets: BucketConfig[]
  presign: PresignConfig
  limits: LimitsConfig
  images: ImagesConfig
  quotas: QuotasConfig
  antivirus: AntivirusConfig
  lifecycle: LifecycleConfig
  persistence: PersistenceConfig
}

export interface StorageConfigInput {
  mode?: StorageMode
  capabilities?: CapabilityInput[]
  providers?: Partial<Omit<ProvidersConfig, "list">> & {list?: Record<string, Partial<ProviderConfig> & {kind?: ProviderKind}>}
  buckets?: BucketConfig[]
  presign?: Partial<PresignConfig>
  limits?: Partial<LimitsConfig>
  images?: Partial<Omit<ImagesConfig, "variants">> & {variants?: ImageVariantProfile[]}
  quotas?: Partial<QuotasConfig>
  antivirus?: Partial<AntivirusConfig>
  lifecycle?: Partial<LifecycleConfig>
  persistence?: Partial<PersistenceConfig>
}

// ---------------------------------------------------------------------------
// Adapters
// ---------------------------------------------------------------------------

/**
 * ORM-agnostic persistence contract. The core never imports an ORM and never
 * stores raw object bytes here: providers own the payload, the adapter owns
 * metadata. Implementations must be tenant-aware and fail closed.
 */
export interface StorageAdapter {
  readonly name: string
  readonly capabilities: readonly string[]

  createBucket(bucket: Bucket): Promise<void>
  updateBucket(bucket: Bucket): Promise<void>
  getBucket(id: string): Promise<Bucket | null>
  findBucket(name: string, tenantId?: string): Promise<Bucket | null>
  listBuckets(filter?: BucketFilter): Promise<Bucket[]>
  deleteBucket(id: string): Promise<void>

  createObject(object: StoredObject): Promise<void>
  updateObject(object: StoredObject): Promise<void>
  getObject(id: string): Promise<StoredObject | null>
  findObject(bucket: string, key: string, tenantId?: string): Promise<StoredObject | null>
  listObjects(filter?: StoredObjectFilter): Promise<StoredObject[]>
  deleteObjectRecord(id: string): Promise<void>

  createVariant(variant: Variant): Promise<void>
  updateVariant(variant: Variant): Promise<void>
  getVariant(id: string): Promise<Variant | null>
  listVariants(filter?: VariantFilter): Promise<Variant[]>
  deleteVariant(id: string): Promise<void>

  createUpload(upload: Upload): Promise<void>
  updateUpload(upload: Upload): Promise<void>
  getUpload(id: string): Promise<Upload | null>
  listUploads(filter?: UploadFilter): Promise<Upload[]>

  createMultipart(upload: MultipartUpload): Promise<void>
  updateMultipart(upload: MultipartUpload): Promise<void>
  getMultipart(id: string): Promise<MultipartUpload | null>
  listMultipart(filter?: MultipartFilter): Promise<MultipartUpload[]>

  upsertQuota(quota: Quota): Promise<void>
  getQuota(id: string): Promise<Quota | null>
  listQuotas(filter?: QuotaFilter): Promise<Quota[]>
  deleteQuota(id: string): Promise<void>

  appendScan(result: ScanResult): Promise<void>
  listScans(filter?: ScanFilter): Promise<ScanResult[]>

  createLifecycleRule(rule: LifecycleRule): Promise<void>
  updateLifecycleRule(rule: LifecycleRule): Promise<void>
  getLifecycleRule(id: string): Promise<LifecycleRule | null>
  listLifecycleRules(filter?: LifecycleFilter): Promise<LifecycleRule[]>
  deleteLifecycleRule(id: string): Promise<void>

  appendAudit(entry: StorageAuditEntry): Promise<void>
  listAudit(filter?: StorageAuditFilter): Promise<StorageAuditEntry[]>
}
