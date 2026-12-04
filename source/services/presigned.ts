import {createHmac, randomUUID, timingSafeEqual} from "node:crypto"
import type {
  PresignInput,
  PresignPayload,
  PresignVerifyInput,
  PresignedUrl,
  StorageAdapter,
  StorageConfig,
  StorageEventContext,
} from "../types.ts"
import {STORAGE_ERRORS, StorageError} from "../errors.ts"
import {StorageAuditService} from "./audit.ts"
import {BucketService} from "./providers.ts"
import {assertCapability, requireTenantScope} from "./common.ts"

export interface PresignedServiceOptions {
  secret: string
  audit: StorageAuditService
  now?: () => number
  emit?: (name: string, payload: Record<string, unknown>, context?: StorageEventContext) => Promise<void>
}

function encode(value: Uint8Array | string): string {
  return Buffer.from(value).toString("base64url")
}

function encodePath(key: string): string {
  return key.split("/").map(segment => encodeURIComponent(segment)).join("/")
}

export class PresignedService {
  private readonly now: () => number
  private readonly emit: NonNullable<PresignedServiceOptions["emit"]>

  constructor(
    private readonly adapter: StorageAdapter,
    private readonly buckets: BucketService,
    private readonly config: StorageConfig,
    private readonly options: PresignedServiceOptions,
  ) {
    if (!options.secret || options.secret.length < 16) {
      throw new StorageError(STORAGE_ERRORS.SECRET_MISSING, {
        hint: "Fournissez un secret de signature d'au moins 16 caractères.",
      })
    }
    this.now = options.now ?? (() => Date.now())
    this.emit = options.emit ?? (async () => {})
  }

  private sign(payload: string): string {
    return encode(createHmac("sha256", this.options.secret).update(payload).digest())
  }

  async issue(input: PresignInput): Promise<PresignedUrl> {
    assertCapability(this.config, "presigned")
    const tenantId = input.tenantId ?? input.actor?.tenantId
    requireTenantScope(this.config, tenantId)
    const bucket = await this.buckets.get(input.bucket, tenantId)
    const key = this.buckets.validateKey(input.key)
    const operation = input.operation ?? "put"
    if (operation !== "put" && operation !== "get") {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_SCOPE_DENIED, {operation})
    }
    const ttl = Number(input.ttlSeconds ?? this.config.presign.ttlSeconds)
    if (!Number.isFinite(ttl) || ttl < 1 || ttl > this.config.presign.maxTtlSeconds) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
        field: "ttlSeconds",
        value: input.ttlSeconds,
        min: 1,
        max: this.config.presign.maxTtlSeconds,
      })
    }
    const maxSize = Number(input.maxSize ?? Math.min(this.config.presign.maxSizeBytes, this.config.limits.maxUploadBytes))
    if (!Number.isFinite(maxSize) || maxSize < 1 || maxSize > this.config.presign.maxSizeBytes) {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_LIMIT_EXCEEDED, {
        field: "maxSize",
        value: input.maxSize,
        max: this.config.presign.maxSizeBytes,
      })
    }
    const expiresAt = new Date(this.now() + ttl * 1000).toISOString()
    const payload: PresignPayload = {
      version: 1,
      operation,
      bucket: bucket.name,
      key,
      tenantId: bucket.tenantId,
      principalId: input.principalId,
      contentType: input.contentType,
      maxSize: operation === "put" ? maxSize : undefined,
      expiresAt,
      nonce: randomUUID(),
    }
    const encoded = encode(JSON.stringify(payload))
    const token = `${encoded}.${this.sign(encoded)}`
    const uploadId = randomUUID()
    await this.adapter.createUpload({
      id: uploadId,
      tenantId: bucket.tenantId,
      bucket: bucket.name,
      key,
      principalId: input.principalId,
      operation,
      contentType: input.contentType,
      maxSize: payload.maxSize,
      expiresAt,
      status: "issued",
      createdAt: new Date(this.now()).toISOString(),
      metadata: {actorId: input.actor?.actorId},
    })
    const url = `${this.config.presign.baseUrl.replace(/\/$/, "")}/${encodeURIComponent(bucket.name)}/${encodePath(key)}?token=${encodeURIComponent(token)}&operation=${operation}`
    await this.options.audit.record({
      action: "presign.issue",
      outcome: "success",
      resourceType: "upload",
      resourceId: uploadId,
      actor: input.actor ?? {tenantId},
      context: {bucket: bucket.name, operation, expiresAt, contentType: input.contentType, maxSize: payload.maxSize},
    })
    await this.emit("StoragePresignIssued", {
      uploadId,
      operation,
      bucket: bucket.name,
      key,
      expiresAt,
      maxSize: payload.maxSize,
      contentType: input.contentType,
    }, input.actor ?? {tenantId})
    return {
      id: uploadId,
      url,
      token,
      operation,
      bucket: bucket.name,
      key,
      expiresAt,
      contentType: input.contentType,
      maxSize: payload.maxSize,
      tenantId: bucket.tenantId,
    }
  }

  verify(token: string, input: PresignVerifyInput = {}): PresignPayload {
    assertCapability(this.config, "presigned")
    const payload = this.decode(token)
    if (input.operation && input.operation !== payload.operation) {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_SCOPE_DENIED, {operation: input.operation})
    }
    if (payload.tenantId !== undefined && input.tenantId !== payload.tenantId) {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_SCOPE_DENIED, {scope: "tenant"})
    }
    if (payload.principalId !== undefined && input.principalId !== payload.principalId) {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_SCOPE_DENIED, {scope: "principal"})
    }
    if (payload.contentType && input.contentType && payload.contentType.toLowerCase() !== input.contentType.toLowerCase()) {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_SCOPE_DENIED, {scope: "contentType"})
    }
    if (input.size !== undefined && payload.maxSize !== undefined && input.size > payload.maxSize) {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_LIMIT_EXCEEDED, {size: input.size, max: payload.maxSize})
    }
    return payload
  }

  /** Verify and mark the corresponding upload as completed. */
  async consume(token: string, input: PresignVerifyInput = {}): Promise<PresignPayload> {
    const payload = this.verify(token, input)
    const existing = await this.adapter.listUploads({
      tenantId: payload.tenantId,
      bucket: payload.bucket,
      operation: payload.operation,
    })
    const upload = existing.find(item =>
      item.key === payload.key
      && item.expiresAt === payload.expiresAt
      && item.status === "issued",
    )
    if (upload) {
      upload.status = "completed"
      upload.completedAt = new Date(this.now()).toISOString()
      await this.adapter.updateUpload(upload)
    }
    return payload
  }

  private decode(token: string): PresignPayload {
    if (typeof token !== "string" || !token.includes(".")) {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_INVALID)
    }
    const [encoded, signature] = token.split(".", 2)
    if (!encoded || !signature) throw new StorageError(STORAGE_ERRORS.PRESIGN_INVALID)
    const expected = this.sign(encoded)
    const left = Buffer.from(signature)
    const right = Buffer.from(expected)
    if (left.length !== right.length || !timingSafeEqual(left, right)) {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_INVALID)
    }
    let payload: PresignPayload
    try {
      payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf-8")) as PresignPayload
    } catch {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_INVALID)
    }
    if (!payload || payload.version !== 1 || !payload.bucket || !payload.key || !payload.expiresAt) {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_INVALID)
    }
    const expires = Date.parse(payload.expiresAt)
    if (!Number.isFinite(expires) || expires <= this.now()) {
      throw new StorageError(STORAGE_ERRORS.PRESIGN_EXPIRED, {expiresAt: payload.expiresAt})
    }
    return payload
  }
}
