import type {
  DeleteObjectInput,
  DeleteObjectResult,
  GetObjectResult,
  PutObjectInput,
  StorageAdapter,
  StorageConfig,
  StorageEventContext,
  StoredObject,
  StoredObjectFilter,
} from "../types.ts"
import {STORAGE_ERRORS, StorageError} from "../errors.ts"
import {StorageAuditService} from "./audit.ts"
import {StorageHookRegistry} from "./hooks.ts"
import {BucketService, sha256} from "./providers.ts"
import {QuotaService} from "./quotas.ts"
import {AntivirusService} from "./antivirus.ts"
import {ImageService} from "./images.ts"
import {assertCapability, assertTenant, requireTenantScope} from "./common.ts"
import type {StorageComplianceHook} from "../types.ts"

export interface DetectedContent {
  contentType?: string
  binary: boolean
}

const MAGIC: Array<{contentType: string; bytes: number[]; offset?: number}> = [
  {contentType: "image/png", bytes: [0x89, 0x50, 0x4e, 0x47]},
  {contentType: "image/jpeg", bytes: [0xff, 0xd8, 0xff]},
  {contentType: "image/gif", bytes: [0x47, 0x49, 0x46, 0x38]},
  {contentType: "image/webp", bytes: [0x57, 0x45, 0x42, 0x50], offset: 8},
  {contentType: "application/pdf", bytes: [0x25, 0x50, 0x44, 0x46]},
  {contentType: "application/zip", bytes: [0x50, 0x4b, 0x03, 0x04]},
  {contentType: "application/gzip", bytes: [0x1f, 0x8b]},
]

/** Detect an obvious content type from the first bytes of a payload. */
export function sniffContentType(body: Uint8Array): DetectedContent {
  for (const signature of MAGIC) {
    const offset = signature.offset ?? 0
    if (body.byteLength < offset + signature.bytes.length) continue
    if (signature.bytes.every((value, index) => body[offset + index] === value)) {
      return {contentType: signature.contentType, binary: true}
    }
  }
  const sample = body.slice(0, Math.min(body.byteLength, 4096))
  const text = sample.every(byte => byte === 9 || byte === 10 || byte === 13 || (byte >= 32 && byte < 127))
  return text ? {contentType: "text/plain", binary: false} : {binary: true}
}

function compatible(declared: string, detected: string): boolean {
  const value = declared.toLowerCase().split(";")[0]?.trim() ?? ""
  if (!value) return false
  if (value === detected) return true
  if (detected === "image/jpeg" && (value === "image/jpg" || value === "image/pjpeg")) return true
  if (value === "application/octet-stream") return true
  if (detected === "text/plain") {
    return value.startsWith("text/")
      || ["application/json", "application/xml", "application/javascript", "application/x-yaml", "application/yaml", "application/csv"].includes(value)
  }
  return false
}

export interface UploadServiceOptions {
  audit: StorageAuditService
  hooks: StorageHookRegistry
  quotas?: QuotaService
  antivirus?: AntivirusService
  images?: ImageService
  compliance?: StorageComplianceHook
  now?: () => number
  emit?: (name: string, payload: Record<string, unknown>, context?: StorageEventContext) => Promise<void>
}

export class UploadService {
  private readonly now: () => number
  private readonly emit: NonNullable<UploadServiceOptions["emit"]>

  constructor(
    private readonly adapter: StorageAdapter,
    private readonly buckets: BucketService,
    private readonly config: StorageConfig,
    private readonly options: UploadServiceOptions,
  ) {
    this.now = options.now ?? (() => Date.now())
    this.emit = options.emit ?? (async () => {})
  }

  /** Finalize an upload: quota, MIME policy, antivirus, metadata, variants. */
  async finalizeUpload(input: {
    bucket: string
    key: string
    body: Uint8Array
    contentType: string
    tenantId?: string
    actor?: StorageEventContext
    classification?: PutObjectInput["classification"]
    metadata?: Record<string, unknown>
    originalName?: string
    storageClass?: string
    skipScan?: boolean
  }): Promise<StoredObject> {
    assertCapability(this.config, "providers")
    const tenantId = input.tenantId ?? input.actor?.tenantId
    requireTenantScope(this.config, tenantId)
    const bucket = await this.buckets.get(input.bucket, tenantId)
    if (input.body.byteLength > this.config.limits.maxUploadBytes) {
      throw new StorageError(STORAGE_ERRORS.OBJECT_TOO_LARGE, {
        size: input.body.byteLength,
        max: this.config.limits.maxUploadBytes,
      })
    }
    const contentType = this.validateContentType(input.contentType, input.body)
    if (this.options.antivirus) {
      if (input.skipScan === true) {
        throw new StorageError(STORAGE_ERRORS.PERMISSION_DENIED, {
          hint: "Le scan antivirus ne peut pas être contourné lorsque la capacité est active.",
        })
      }
      const blocked = this.config.antivirus.blockedTypes.some(type => this.matchesBlocked(type, contentType, input.key))
      if (blocked) {
        throw new StorageError(STORAGE_ERRORS.CONTENT_TYPE_BLOCKED, {contentType})
      }
    }
    if (this.options.quotas) {
      await this.options.quotas.assertCanUpload({
        tenantId: bucket.tenantId,
        principalId: input.actor?.actorId,
        bucket: bucket.name,
        bytes: input.body.byteLength,
        objects: 1,
        direction: "upload",
      })
    }
    let object = await this.buckets.putObject({
      bucket: bucket.name,
      key: input.key,
      body: input.body,
      contentType,
      tenantId: bucket.tenantId,
      actor: input.actor,
      classification: input.classification,
      metadata: input.metadata,
      originalName: input.originalName,
      storageClass: input.storageClass,
    })
    if (this.options.antivirus) {
      const scan = await this.options.antivirus.scan({
        body: input.body,
        contentType,
        key: object.key,
        bucket: object.bucket,
        objectId: object.id,
        tenantId: object.tenantId,
        actor: input.actor,
      })
      if (scan.status !== "clean") {
        object = (await this.adapter.getObject(object.id)) ?? object
        throw new StorageError(
          scan.status === "blocked" ? STORAGE_ERRORS.CONTENT_TYPE_BLOCKED : STORAGE_ERRORS.SCAN_INFECTED,
          {
            objectId: object.id,
            status: scan.status,
            signature: scan.signature,
            statusObject: object.status,
          },
        )
      }
    }
    object = await this.applyClassification(object, input.classification, input.actor)
    object.status = "available"
    object.updatedAt = new Date(this.now()).toISOString()
    await this.adapter.updateObject(object)
    await this.options.audit.record({
      action: "object.put",
      outcome: "success",
      resourceType: "object",
      resourceId: object.id,
      actor: input.actor ?? {tenantId: object.tenantId},
      context: {bucket: object.bucket, key: object.key, size: object.size, contentType, hash: object.hash},
    })
    await this.emit("StorageUploadCompleted", {
      objectId: object.id,
      bucket: object.bucket,
      key: object.key,
      size: object.size,
      contentType: object.contentType,
      hash: object.hash,
    }, input.actor ?? {tenantId: object.tenantId})
    await this.options.hooks.notifyClassification({
      object,
      tenantId: object.tenantId,
      actorId: input.actor?.actorId,
    })
    if (this.options.images && object.contentType.startsWith("image/")) {
      await this.options.images.createForObject(object)
    }
    return object
  }

  async getObject(input: {
    bucket?: string
    key?: string
    objectId?: string
    tenantId?: string
    actor?: StorageEventContext
    download?: boolean
    signed?: boolean
  }): Promise<GetObjectResult> {
    if (input.download && this.options.quotas) {
      const object = await this.buckets.resolveObject(input)
      await this.options.quotas.assertCanDownload({
        tenantId: object.tenantId,
        principalId: input.actor?.actorId,
        bucket: object.bucket,
        bytes: object.size,
        direction: "download",
      })
      const result = await this.buckets.getObject(input)
      this.options.quotas.recordDownload(object.tenantId, object.size, object.bucket)
      return result
    }
    return this.buckets.getObject(input)
  }

  async listObjects(filter: StoredObjectFilter = {}): Promise<StoredObject[]> {
    return this.buckets.listObjects(filter)
  }

  async deleteObject(input: DeleteObjectInput): Promise<DeleteObjectResult> {
    assertCapability(this.config, "providers")
    const object = await this.buckets.resolveObject(input)
    assertTenant(object.tenantId, input.tenantId)
    let references = 0
    if (!input.force) {
      const check = await this.options.hooks.checkReferences({
        object,
        tenantId: object.tenantId,
        actorId: input.actor?.actorId,
      })
      references = check.references
      if (references > 0) {
        await this.options.audit.record({
          action: "object.delete",
          outcome: "denied",
          resourceType: "object",
          resourceId: object.id,
          actor: input.actor ?? {tenantId: object.tenantId},
          context: {references, modules: check.modules, reasons: check.reasons},
        })
        throw new StorageError(STORAGE_ERRORS.REFERENCE_CONFLICT, {
          objectId: object.id,
          references,
          modules: check.modules,
        })
      }
    }
    const variants = await this.adapter.listVariants({objectId: object.id, tenantId: object.tenantId})
    for (const variant of variants) await this.adapter.deleteVariant(variant.id)
    await this.buckets.deleteBytes(object)
    object.status = "deleted"
    object.deletedAt = new Date(this.now()).toISOString()
    object.updatedAt = object.deletedAt
    await this.adapter.updateObject(object)
    await this.options.audit.record({
      action: "object.delete",
      outcome: "success",
      resourceType: "object",
      resourceId: object.id,
      actor: input.actor ?? {tenantId: object.tenantId},
      context: {bucket: object.bucket, key: object.key, variants: variants.length, reason: input.reason},
    })
    await this.emit("StorageObjectDeleted", {
      objectId: object.id,
      bucket: object.bucket,
      key: object.key,
      variants: variants.length,
      reason: input.reason,
    }, input.actor ?? {tenantId: object.tenantId})
    return {deleted: true, object, variants: variants.length, references}
  }

  /** Verify that the declared MIME type matches the payload and the policy. */
  validateContentType(declared: string, body: Uint8Array): string {
    const contentType = String(declared ?? "").trim().toLowerCase()
    if (!contentType) throw new StorageError(STORAGE_ERRORS.CONTENT_TYPE_MISMATCH, {field: "contentType"})
    const detected = sniffContentType(body)
    if (!detected.contentType) return contentType
    if (declared.startsWith("image/") && !detected.contentType.startsWith("image/")) {
      throw new StorageError(STORAGE_ERRORS.CONTENT_TYPE_MISMATCH, {
        declared: contentType,
        detected: detected.contentType,
      })
    }
    if (this.config.limits.requireMimeMatch && !compatible(contentType, detected.contentType)) {
      throw new StorageError(STORAGE_ERRORS.CONTENT_TYPE_MISMATCH, {
        declared: contentType,
        detected: detected.contentType,
      })
    }
    return contentType
  }

  private async applyClassification(
    object: StoredObject,
    classification: PutObjectInput["classification"],
    actor?: StorageEventContext,
  ): Promise<StoredObject> {
    let resolved = classification ?? object.classification
    let retentionUntil = object.retentionUntil
    if (this.options.compliance?.classify) {
      const decision = await this.options.compliance.classify({
        object,
        tenantId: object.tenantId,
        actorId: actor?.actorId,
      })
      if (decision.classification) resolved = decision.classification
      if (decision.retentionDays) {
        retentionUntil = new Date(this.now() + decision.retentionDays * 86_400_000).toISOString()
      }
    }
    if (resolved) object.classification = resolved
    if (retentionUntil) object.retentionUntil = retentionUntil
    if (resolved === "sensitive" || resolved === "secret") {
      object.metadata = {...object.metadata, sensitivity: resolved}
    }
    return object
  }

  private matchesBlocked(type: string, contentType: string, key: string): boolean {
    const value = type.trim().toLowerCase()
    if (!value) return false
    if (value === contentType) return true
    if (value.startsWith(".")) return key.toLowerCase().endsWith(value)
    return !value.includes("/") && key.toLowerCase().endsWith(`.${value}`)
  }

  /** Recompute the hash of a stored object from the provider. Used by doctor. */
  async verifyHash(object: StoredObject): Promise<boolean> {
    const body = await this.buckets.readBytes(object)
    return sha256(body) === object.hash
  }
}
