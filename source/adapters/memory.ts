import type {
  Bucket,
  BucketFilter,
  LifecycleFilter,
  LifecycleRule,
  MultipartFilter,
  MultipartUpload,
  Quota,
  QuotaFilter,
  ScanFilter,
  ScanResult,
  StorageAdapter,
  StorageAuditEntry,
  StorageAuditFilter,
  StoredObject,
  StoredObjectFilter,
  Upload,
  UploadFilter,
  Variant,
  VariantFilter,
} from "../types.ts"

function clone<T>(value: T): T {
  return structuredClone(value)
}

function exactTenant(recordTenant: string | undefined, filterTenant: string | undefined): boolean {
  if (filterTenant === undefined) return true
  return recordTenant === filterTenant
}

/** In-memory, tenant-aware adapter for tests, demos and agent evaluations. */
export class MemoryStorageAdapter implements StorageAdapter {
  readonly name = "memory"
  readonly capabilities: readonly string[] = [
    "foundation",
    "providers",
    "presigned",
    "multipart",
    "images",
    "quotas",
    "antivirus",
    "lifecycle",
  ]

  private readonly buckets = new Map<string, Bucket>()
  private readonly objects = new Map<string, StoredObject>()
  private readonly variants = new Map<string, Variant>()
  private readonly uploads = new Map<string, Upload>()
  private readonly multipart = new Map<string, MultipartUpload>()
  private readonly quotas = new Map<string, Quota>()
  private readonly scans: ScanResult[] = []
  private readonly lifecycleRules = new Map<string, LifecycleRule>()
  private readonly audit: StorageAuditEntry[] = []

  async createBucket(bucket: Bucket): Promise<void> {
    this.buckets.set(bucket.id, clone(bucket))
  }

  async updateBucket(bucket: Bucket): Promise<void> {
    this.buckets.set(bucket.id, clone(bucket))
  }

  async getBucket(id: string): Promise<Bucket | null> {
    const bucket = this.buckets.get(id)
    return bucket ? clone(bucket) : null
  }

  async findBucket(name: string, tenantId?: string): Promise<Bucket | null> {
    const bucket = [...this.buckets.values()].find(item =>
      item.name === name && item.tenantId === tenantId,
    )
    return bucket ? clone(bucket) : null
  }

  async listBuckets(filter: BucketFilter = {}): Promise<Bucket[]> {
    return [...this.buckets.values()]
      .filter(bucket => {
        if (!exactTenant(bucket.tenantId, filter.tenantId)) return false
        if (filter.provider && bucket.provider !== filter.provider) return false
        if (filter.access && bucket.access !== filter.access) return false
        return true
      })
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(clone)
  }

  async deleteBucket(id: string): Promise<void> {
    this.buckets.delete(id)
  }

  async createObject(object: StoredObject): Promise<void> {
    this.objects.set(object.id, clone(object))
  }

  async updateObject(object: StoredObject): Promise<void> {
    this.objects.set(object.id, clone(object))
  }

  async getObject(id: string): Promise<StoredObject | null> {
    const object = this.objects.get(id)
    return object ? clone(object) : null
  }

  async findObject(bucket: string, key: string, tenantId?: string): Promise<StoredObject | null> {
    const object = [...this.objects.values()].find(item =>
      item.bucket === bucket
      && item.key === key
      && item.tenantId === tenantId
      && item.status !== "deleted",
    )
    return object ? clone(object) : null
  }

  async listObjects(filter: StoredObjectFilter = {}): Promise<StoredObject[]> {
    const objects = [...this.objects.values()]
      .filter(object => {
        if (!exactTenant(object.tenantId, filter.tenantId)) return false
        if (filter.bucket && object.bucket !== filter.bucket) return false
        if (filter.prefix && !object.key.startsWith(filter.prefix)) return false
        if (filter.status && object.status !== filter.status) return false
        if (filter.contentType && object.contentType !== filter.contentType) return false
        return true
      })
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(clone)
    return filter.limit && filter.limit > 0 ? objects.slice(0, filter.limit) : objects
  }

  async deleteObjectRecord(id: string): Promise<void> {
    this.objects.delete(id)
  }

  async createVariant(variant: Variant): Promise<void> {
    this.variants.set(variant.id, clone(variant))
  }

  async updateVariant(variant: Variant): Promise<void> {
    this.variants.set(variant.id, clone(variant))
  }

  async getVariant(id: string): Promise<Variant | null> {
    const variant = this.variants.get(id)
    return variant ? clone(variant) : null
  }

  async listVariants(filter: VariantFilter = {}): Promise<Variant[]> {
    return [...this.variants.values()]
      .filter(variant => {
        if (!exactTenant(variant.tenantId, filter.tenantId)) return false
        if (filter.objectId && variant.objectId !== filter.objectId) return false
        if (filter.bucket && variant.bucket !== filter.bucket) return false
        if (filter.status && variant.status !== filter.status) return false
        return true
      })
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(clone)
  }

  async deleteVariant(id: string): Promise<void> {
    this.variants.delete(id)
  }

  async createUpload(upload: Upload): Promise<void> {
    this.uploads.set(upload.id, clone(upload))
  }

  async updateUpload(upload: Upload): Promise<void> {
    this.uploads.set(upload.id, clone(upload))
  }

  async getUpload(id: string): Promise<Upload | null> {
    const upload = this.uploads.get(id)
    return upload ? clone(upload) : null
  }

  async listUploads(filter: UploadFilter = {}): Promise<Upload[]> {
    return [...this.uploads.values()]
      .filter(upload => {
        if (!exactTenant(upload.tenantId, filter.tenantId)) return false
        if (filter.bucket && upload.bucket !== filter.bucket) return false
        if (filter.status && upload.status !== filter.status) return false
        if (filter.operation && upload.operation !== filter.operation) return false
        return true
      })
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(clone)
  }

  async createMultipart(upload: MultipartUpload): Promise<void> {
    this.multipart.set(upload.id, clone(upload))
  }

  async updateMultipart(upload: MultipartUpload): Promise<void> {
    this.multipart.set(upload.id, clone(upload))
  }

  async getMultipart(id: string): Promise<MultipartUpload | null> {
    const upload = this.multipart.get(id)
    return upload ? clone(upload) : null
  }

  async listMultipart(filter: MultipartFilter = {}): Promise<MultipartUpload[]> {
    return [...this.multipart.values()]
      .filter(upload => {
        if (!exactTenant(upload.tenantId, filter.tenantId)) return false
        if (filter.bucket && upload.bucket !== filter.bucket) return false
        if (filter.status && upload.status !== filter.status) return false
        return true
      })
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(clone)
  }

  async upsertQuota(quota: Quota): Promise<void> {
    const existing = [...this.quotas.values()].find(item =>
      item.tenantId === quota.tenantId
      && item.scope === quota.scope
      && item.principalId === quota.principalId
      && item.bucket === quota.bucket,
    )
    if (existing) {
      this.quotas.set(existing.id, {...clone(quota), id: existing.id, createdAt: existing.createdAt})
      return
    }
    this.quotas.set(quota.id, clone(quota))
  }

  async getQuota(id: string): Promise<Quota | null> {
    const quota = this.quotas.get(id)
    return quota ? clone(quota) : null
  }

  async listQuotas(filter: QuotaFilter = {}): Promise<Quota[]> {
    return [...this.quotas.values()]
      .filter(quota => {
        if (!exactTenant(quota.tenantId, filter.tenantId)) return false
        if (filter.scope && quota.scope !== filter.scope) return false
        if (filter.principalId && quota.principalId !== filter.principalId) return false
        if (filter.bucket && quota.bucket !== filter.bucket) return false
        return true
      })
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(clone)
  }

  async deleteQuota(id: string): Promise<void> {
    this.quotas.delete(id)
  }

  async appendScan(result: ScanResult): Promise<void> {
    this.scans.push(clone(result))
  }

  async listScans(filter: ScanFilter = {}): Promise<ScanResult[]> {
    const scans = this.scans
      .filter(scan => {
        if (!exactTenant(scan.tenantId, filter.tenantId)) return false
        if (filter.objectId && scan.objectId !== filter.objectId) return false
        if (filter.bucket && scan.bucket !== filter.bucket) return false
        if (filter.status && scan.status !== filter.status) return false
        return true
      })
      .sort((left, right) => left.scannedAt.localeCompare(right.scannedAt))
      .map(clone)
    return scans
  }

  async createLifecycleRule(rule: LifecycleRule): Promise<void> {
    this.lifecycleRules.set(rule.id, clone(rule))
  }

  async updateLifecycleRule(rule: LifecycleRule): Promise<void> {
    this.lifecycleRules.set(rule.id, clone(rule))
  }

  async getLifecycleRule(id: string): Promise<LifecycleRule | null> {
    const rule = this.lifecycleRules.get(id)
    return rule ? clone(rule) : null
  }

  async listLifecycleRules(filter: LifecycleFilter = {}): Promise<LifecycleRule[]> {
    return [...this.lifecycleRules.values()]
      .filter(rule => {
        if (!exactTenant(rule.tenantId, filter.tenantId)) return false
        if (filter.bucket && rule.bucket !== filter.bucket) return false
        if (filter.enabled !== undefined && rule.enabled !== filter.enabled) return false
        if (filter.action && rule.action !== filter.action) return false
        return true
      })
      .sort((left, right) => left.createdAt.localeCompare(right.createdAt))
      .map(clone)
  }

  async deleteLifecycleRule(id: string): Promise<void> {
    this.lifecycleRules.delete(id)
  }

  async appendAudit(entry: StorageAuditEntry): Promise<void> {
    this.audit.push(clone(entry))
  }

  async listAudit(filter: StorageAuditFilter = {}): Promise<StorageAuditEntry[]> {
    const entries = this.audit
      .filter(entry => {
        if (!exactTenant(entry.tenantId, filter.tenantId)) return false
        if (filter.actorId && entry.actorId !== filter.actorId) return false
        if (filter.action && entry.action !== filter.action) return false
        if (filter.resourceId && entry.resourceId !== filter.resourceId) return false
        if (filter.since && entry.occurredAt < filter.since) return false
        return true
      })
      .sort((left, right) => left.occurredAt.localeCompare(right.occurredAt))
      .map(clone)
    return filter.limit && filter.limit > 0 ? entries.slice(-filter.limit) : entries
  }

  /** Remove every record. Intended for test isolation. */
  clear(): void {
    this.buckets.clear()
    this.objects.clear()
    this.variants.clear()
    this.uploads.clear()
    this.multipart.clear()
    this.quotas.clear()
    this.scans.length = 0
    this.lifecycleRules.clear()
    this.audit.length = 0
  }
}
