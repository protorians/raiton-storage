import {randomUUID} from "node:crypto"
import type {
  CompleteMultipartInput,
  InitiateMultipartInput,
  MultipartCleanupResult,
  MultipartFilter,
  MultipartPart,
  MultipartUpload,
  StorageAdapter,
  StorageConfig,
  StorageEventContext,
  StoredObject,
  UploadPartInput,
} from "../types.ts"
import {STORAGE_ERRORS, StorageError} from "../errors.ts"
import {StorageAuditService} from "./audit.ts"
import {BucketService, sha256} from "./providers.ts"
import {assertCapability, assertTenant, requireTenantScope} from "./common.ts"

export interface MultipartFinalizer {
  finalizeUpload(input: {
    bucket: string
    key: string
    body: Uint8Array
    contentType: string
    tenantId?: string
    actor?: StorageEventContext
    metadata?: Record<string, unknown>
    originalName?: string
  }): Promise<StoredObject>
}

export interface MultipartServiceOptions {
  audit: StorageAuditService
  finalizer: MultipartFinalizer
  now?: () => number
  emit?: (name: string, payload: Record<string, unknown>, context?: StorageEventContext) => Promise<void>
}

const DEFAULT_TTL_SECONDS = 86_400
const MAX_TTL_SECONDS = 604_800

export class MultipartService {
  private readonly now: () => number
  private readonly emit: NonNullable<MultipartServiceOptions["emit"]>
  private readonly parts = new Map<string, Map<number, Uint8Array>>()

  constructor(
    private readonly adapter: StorageAdapter,
    private readonly buckets: BucketService,
    private readonly config: StorageConfig,
    private readonly options: MultipartServiceOptions,
  ) {
    this.now = options.now ?? (() => Date.now())
    this.emit = options.emit ?? (async () => {})
  }

  async initiate(input: InitiateMultipartInput): Promise<MultipartUpload> {
    assertCapability(this.config, "multipart")
    const tenantId = input.tenantId ?? input.actor?.tenantId
    const bucket = await this.buckets.get(input.bucket, tenantId)
    const key = this.buckets.validateKey(input.key)
    if (!input.contentType?.trim()) {
      throw new StorageError(STORAGE_ERRORS.MULTIPART_INVALID, {field: "contentType"})
    }
    if (input.size !== undefined && (input.size < 0 || input.size > this.config.limits.maxUploadBytes)) {
      throw new StorageError(STORAGE_ERRORS.OBJECT_TOO_LARGE, {
        size: input.size,
        max: this.config.limits.maxUploadBytes,
      })
    }
    const ttl = Number(input.ttlSeconds ?? DEFAULT_TTL_SECONDS)
    if (!Number.isFinite(ttl) || ttl < 60 || ttl > MAX_TTL_SECONDS) {
      throw new StorageError(STORAGE_ERRORS.MULTIPART_INVALID, {
        field: "ttlSeconds",
        value: input.ttlSeconds,
        min: 60,
        max: MAX_TTL_SECONDS,
      })
    }
    const timestamp = new Date(this.now()).toISOString()
    const upload: MultipartUpload = {
      id: randomUUID(),
      tenantId: bucket.tenantId,
      bucket: bucket.name,
      key,
      contentType: input.contentType,
      principalId: input.principalId ?? input.actor?.actorId,
      status: "initiated",
      parts: [],
      size: input.size,
      expiresAt: new Date(this.now() + ttl * 1000).toISOString(),
      createdAt: timestamp,
      updatedAt: timestamp,
      metadata: input.metadata,
    }
    await this.adapter.createMultipart(upload)
    await this.options.audit.record({
      action: "multipart.initiate",
      outcome: "success",
      resourceType: "multipart",
      resourceId: upload.id,
      actor: input.actor ?? {tenantId},
      context: {bucket: bucket.name, key, expiresAt: upload.expiresAt},
    })
    await this.emit("StorageMultipartInitiated", {
      uploadId: upload.id,
      bucket: bucket.name,
      key,
      expiresAt: upload.expiresAt,
    }, input.actor ?? {tenantId})
    return upload
  }

  async uploadPart(input: UploadPartInput): Promise<MultipartUpload> {
    assertCapability(this.config, "multipart")
    const upload = await this.get(input.uploadId, input.tenantId)
    this.assertWritable(upload)
    const partNumber = Number(input.partNumber)
    if (!Number.isInteger(partNumber) || partNumber < 1 || partNumber > this.config.limits.maxParts) {
      throw new StorageError(STORAGE_ERRORS.MULTIPART_PART_INVALID, {
        field: "partNumber",
        value: input.partNumber,
        max: this.config.limits.maxParts,
      })
    }
    if (!input.body || input.body.byteLength === 0) {
      throw new StorageError(STORAGE_ERRORS.MULTIPART_PART_INVALID, {field: "body"})
    }
    if (input.body.byteLength < this.config.limits.minPartSizeBytes) {
      throw new StorageError(STORAGE_ERRORS.MULTIPART_PART_TOO_SMALL, {
        size: input.body.byteLength,
        min: this.config.limits.minPartSizeBytes,
      })
    }
    const hash = sha256(input.body)
    const existing = upload.parts.find(part => part.partNumber === partNumber)
    if (existing && existing.hash === hash && existing.size === input.body.byteLength) {
      return upload
    }
    const part: MultipartPart = {
      partNumber,
      size: input.body.byteLength,
      hash,
      etag: `"${hash.slice(0, 32)}"`,
      uploadedAt: new Date(this.now()).toISOString(),
    }
    const store = this.parts.get(upload.id) ?? new Map<number, Uint8Array>()
    store.set(partNumber, new Uint8Array(input.body))
    this.parts.set(upload.id, store)
    upload.parts = [...upload.parts.filter(item => item.partNumber !== partNumber), part]
      .sort((left, right) => left.partNumber - right.partNumber)
    upload.updatedAt = new Date(this.now()).toISOString()
    await this.adapter.updateMultipart(upload)
    await this.options.audit.record({
      action: "multipart.part",
      outcome: "success",
      resourceType: "multipart",
      resourceId: upload.id,
      actor: input.actor ?? {tenantId: upload.tenantId},
      context: {partNumber, size: part.size, hash},
    })
    return upload
  }

  async complete(input: CompleteMultipartInput): Promise<StoredObject> {
    assertCapability(this.config, "multipart")
    const upload = await this.get(input.uploadId, input.tenantId)
    assertTenant(upload.tenantId, input.tenantId)
    if (upload.status === "completed") {
      if (!upload.objectId) throw new StorageError(STORAGE_ERRORS.MULTIPART_INCOMPLETE, {uploadId: upload.id})
      const object = await this.adapter.getObject(upload.objectId)
      if (!object) throw new StorageError(STORAGE_ERRORS.OBJECT_NOT_FOUND, {objectId: upload.objectId})
      return object
    }
    this.assertWritable(upload)
    if (upload.parts.length === 0) {
      throw new StorageError(STORAGE_ERRORS.MULTIPART_INCOMPLETE, {uploadId: upload.id, reason: "no-parts"})
    }
    const expected = input.parts
    if (expected) {
      for (const item of expected) {
        const part = upload.parts.find(candidate => candidate.partNumber === item.partNumber)
        if (!part) {
          throw new StorageError(STORAGE_ERRORS.MULTIPART_INCOMPLETE, {
            uploadId: upload.id,
            missing: item.partNumber,
          })
        }
        if (item.hash && item.hash !== part.hash) {
          throw new StorageError(STORAGE_ERRORS.MULTIPART_PART_INVALID, {
            partNumber: item.partNumber,
            reason: "hash-mismatch",
          })
        }
      }
    }
    const ordered = [...upload.parts].sort((left, right) => left.partNumber - right.partNumber)
    ordered.forEach((part, index) => {
      if (part.partNumber !== index + 1) {
        throw new StorageError(STORAGE_ERRORS.MULTIPART_INCOMPLETE, {
          uploadId: upload.id,
          expected: index + 1,
          actual: part.partNumber,
        })
      }
    })
    const store = this.parts.get(upload.id)
    if (!store) {
      throw new StorageError(STORAGE_ERRORS.MULTIPART_INCOMPLETE, {uploadId: upload.id, reason: "parts-expired"})
    }
    const total = ordered.reduce((sum, part) => sum + part.size, 0)
    const body = new Uint8Array(total)
    let offset = 0
    for (const part of ordered) {
      const bytes = store.get(part.partNumber)
      if (!bytes) {
        throw new StorageError(STORAGE_ERRORS.MULTIPART_INCOMPLETE, {uploadId: upload.id, missing: part.partNumber})
      }
      body.set(bytes, offset)
      offset += bytes.byteLength
    }
    const object = await this.options.finalizer.finalizeUpload({
      bucket: upload.bucket,
      key: upload.key,
      body,
      contentType: upload.contentType,
      tenantId: upload.tenantId,
      actor: input.actor ?? {tenantId: upload.tenantId},
      metadata: {...upload.metadata, multipartId: upload.id},
      originalName: upload.key.split("/").pop(),
    })
    upload.status = "completed"
    upload.objectId = object.id
    upload.size = total
    upload.completedAt = new Date(this.now()).toISOString()
    upload.updatedAt = upload.completedAt
    await this.adapter.updateMultipart(upload)
    this.parts.delete(upload.id)
    await this.options.audit.record({
      action: "multipart.complete",
      outcome: "success",
      resourceType: "multipart",
      resourceId: upload.id,
      actor: input.actor ?? {tenantId: upload.tenantId},
      context: {objectId: object.id, parts: ordered.length, size: total},
    })
    await this.emit("StorageMultipartCompleted", {
      uploadId: upload.id,
      objectId: object.id,
      bucket: upload.bucket,
      key: upload.key,
      parts: ordered.length,
      size: total,
    }, input.actor ?? {tenantId: upload.tenantId})
    return object
  }

  async abort(uploadId: string, tenantId?: string, actor?: StorageEventContext): Promise<MultipartUpload> {
    assertCapability(this.config, "multipart")
    const upload = await this.get(uploadId, tenantId)
    if (upload.status === "completed") {
      throw new StorageError(STORAGE_ERRORS.MULTIPART_INVALID, {uploadId, status: upload.status})
    }
    upload.status = "aborted"
    upload.updatedAt = new Date(this.now()).toISOString()
    await this.adapter.updateMultipart(upload)
    this.parts.delete(upload.id)
    await this.options.audit.record({
      action: "multipart.abort",
      outcome: "success",
      resourceType: "multipart",
      resourceId: upload.id,
      actor: actor ?? {tenantId: upload.tenantId},
    })
    return upload
  }

  async cleanup(now = this.now()): Promise<MultipartCleanupResult> {
    assertCapability(this.config, "multipart")
    const initiated = await this.adapter.listMultipart({status: "initiated"})
    const uploads: MultipartUpload[] = []
    let expired = 0
    for (const upload of initiated) {
      if (Date.parse(upload.expiresAt) > now) continue
      upload.status = "expired"
      upload.updatedAt = new Date(now).toISOString()
      await this.adapter.updateMultipart(upload)
      this.parts.delete(upload.id)
      expired += 1
      uploads.push(upload)
    }
    if (expired > 0) {
      await this.options.audit.record({
        action: "multipart.cleanup",
        outcome: "success",
        resourceType: "multipart",
        resourceId: "cleanup",
        context: {scanned: initiated.length, expired},
      })
      await this.emit("StorageMultipartCleaned", {scanned: initiated.length, expired}, {})
    }
    return {scanned: initiated.length, expired, uploads}
  }

  async get(id: string, tenantId?: string): Promise<MultipartUpload> {
    assertCapability(this.config, "multipart")
    const upload = await this.adapter.getMultipart(id)
    if (!upload) throw new StorageError(STORAGE_ERRORS.MULTIPART_NOT_FOUND, {uploadId: id})
    assertTenant(upload.tenantId, tenantId)
    return upload
  }

  async list(filter: MultipartFilter = {}): Promise<MultipartUpload[]> {
    assertCapability(this.config, "multipart")
    requireTenantScope(this.config, filter.tenantId)
    return this.adapter.listMultipart(filter)
  }

  private assertWritable(upload: MultipartUpload): void {
    if (upload.status === "expired" || Date.parse(upload.expiresAt) <= this.now()) {
      throw new StorageError(STORAGE_ERRORS.MULTIPART_EXPIRED, {uploadId: upload.id, expiresAt: upload.expiresAt})
    }
    if (upload.status !== "initiated") {
      throw new StorageError(STORAGE_ERRORS.MULTIPART_INVALID, {uploadId: upload.id, status: upload.status})
    }
  }
}
