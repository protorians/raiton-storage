import {createHash, createHmac, randomUUID} from "node:crypto"
import fs from "node:fs/promises"
import path from "node:path"
import type {
  Bucket,
  BucketFilter,
  DeclareBucketInput,
  GetObjectResult,
  ProviderConfig,
  ProviderKind,
  PutObjectInput,
  StorageAdapter,
  StorageConfig,
  StorageEventContext,
  StorageVaultHook,
  StoredObject,
  StoredObjectFilter,
} from "../types.ts"
import {STORAGE_ERRORS, StorageError} from "../errors.ts"
import {StorageAuditService} from "./audit.ts"
import {StorageHookRegistry} from "./hooks.ts"
import {assertCapability, assertTenant, requireTenantScope} from "./common.ts"

export interface ProviderPutInput {
  tenantId?: string
  bucket: string
  key: string
  body: Uint8Array
  contentType: string
}

export interface ProviderPutResult {
  size: number
  hash: string
  etag?: string
}

export interface ProviderGetResult {
  body: Uint8Array
  contentType?: string
  etag?: string
}

export interface ProviderHeadResult {
  size: number
  hash?: string
  etag?: string
}

export interface StorageProvider {
  readonly name: string
  readonly kind: ProviderKind
  put(input: ProviderPutInput): Promise<ProviderPutResult>
  get(input: Omit<ProviderPutInput, "body" | "contentType">): Promise<ProviderGetResult>
  head(input: Omit<ProviderPutInput, "body" | "contentType">): Promise<ProviderHeadResult | null>
  delete(input: Omit<ProviderPutInput, "body" | "contentType">): Promise<boolean>
}

export function sha256(body: Uint8Array | string): string {
  return createHash("sha256").update(body).digest("hex")
}

function providerKey(input: {tenantId?: string; bucket: string; key: string}): string {
  return `${input.tenantId ?? "_"}::${input.bucket}::${input.key}`
}

function cloneBytes(body: Uint8Array): Uint8Array {
  return new Uint8Array(body)
}

/** Deterministic in-memory provider for tests, demos and agent evaluations. */
export class MemoryStorageProvider implements StorageProvider {
  readonly name = "memory"
  readonly kind: ProviderKind = "memory"
  private readonly objects = new Map<string, {body: Uint8Array; contentType: string; hash: string; etag: string}>()

  async put(input: ProviderPutInput): Promise<ProviderPutResult> {
    const id = providerKey(input)
    const hash = sha256(input.body)
    const etag = `"${hash.slice(0, 32)}"`
    this.objects.set(id, {
      body: cloneBytes(input.body),
      contentType: input.contentType,
      hash,
      etag,
    })
    return {size: input.body.byteLength, hash, etag}
  }

  async get(input: {tenantId?: string; bucket: string; key: string}): Promise<ProviderGetResult> {
    const record = this.objects.get(providerKey(input))
    if (!record) throw new StorageError(STORAGE_ERRORS.OBJECT_NOT_FOUND, {bucket: input.bucket})
    return {body: cloneBytes(record.body), contentType: record.contentType, etag: record.etag}
  }

  async head(input: {tenantId?: string; bucket: string; key: string}): Promise<ProviderHeadResult | null> {
    const record = this.objects.get(providerKey(input))
    if (!record) return null
    return {size: record.body.byteLength, hash: record.hash, etag: record.etag}
  }

  async delete(input: {tenantId?: string; bucket: string; key: string}): Promise<boolean> {
    return this.objects.delete(providerKey(input))
  }

  clear(): void {
    this.objects.clear()
  }
}

/**
 * Filesystem provider. Path traversal is rejected before any write, and every
 * tenant is isolated in its own directory.
 */
export class LocalStorageProvider implements StorageProvider {
  readonly kind: ProviderKind = "local"
  private readonly root: string

  constructor(readonly name: string, root: string) {
    this.root = path.resolve(root)
  }

  private target(input: {tenantId?: string; bucket: string; key: string}): string {
    const segments = [input.tenantId ?? "_", input.bucket, ...input.key.split("/")]
    if (segments.some(segment => !segment || segment === "." || segment === ".." || segment.includes("\0"))) {
      throw new StorageError(STORAGE_ERRORS.OBJECT_KEY_INVALID, {key: input.key})
    }
    const target = path.resolve(this.root, ...segments)
    if (target !== this.root && !target.startsWith(`${this.root}${path.sep}`)) {
      throw new StorageError(STORAGE_ERRORS.OBJECT_KEY_INVALID, {key: input.key})
    }
    return target
  }

  async put(input: ProviderPutInput): Promise<ProviderPutResult> {
    const target = this.target(input)
    await fs.mkdir(path.dirname(target), {recursive: true})
    await fs.writeFile(target, input.body)
    const hash = sha256(input.body)
    return {size: input.body.byteLength, hash, etag: `"${hash.slice(0, 32)}"`}
  }

  async get(input: {tenantId?: string; bucket: string; key: string}): Promise<ProviderGetResult> {
    try {
      const body = new Uint8Array(await fs.readFile(this.target(input)))
      return {body, etag: `"${sha256(body).slice(0, 32)}"`}
    } catch (error: any) {
      if (error?.code === "ENOENT") throw new StorageError(STORAGE_ERRORS.OBJECT_NOT_FOUND, {bucket: input.bucket})
      throw new StorageError(STORAGE_ERRORS.PROVIDER_FAILED, {provider: this.name, message: error?.message})
    }
  }

  async head(input: {tenantId?: string; bucket: string; key: string}): Promise<ProviderHeadResult | null> {
    try {
      const stat = await fs.stat(this.target(input))
      return {size: stat.size}
    } catch (error: any) {
      if (error?.code === "ENOENT") return null
      throw new StorageError(STORAGE_ERRORS.PROVIDER_FAILED, {provider: this.name, message: error?.message})
    }
  }

  async delete(input: {tenantId?: string; bucket: string; key: string}): Promise<boolean> {
    try {
      await fs.unlink(this.target(input))
      return true
    } catch (error: any) {
      if (error?.code === "ENOENT") return false
      throw new StorageError(STORAGE_ERRORS.PROVIDER_FAILED, {provider: this.name, message: error?.message})
    }
  }
}

// ---------------------------------------------------------------------------
// S3-compatible provider (S3, R2, GCS interoperability)
// ---------------------------------------------------------------------------

type FetchLike = (url: string, init?: RequestInit) => Promise<Response>

export interface S3CompatibleOptions {
  name: string
  kind: "s3" | "r2" | "gcs"
  bucket: string
  region: string
  endpoint?: string
  accessKey: string
  secretKey: string
  fetch?: FetchLike
}

function hmac(key: Uint8Array | string, data: string): Uint8Array {
  return new Uint8Array(createHmac("sha256", key).update(data).digest())
}

function encodePath(key: string): string {
  return key.split("/").map(segment => encodeURIComponent(segment)).join("/")
}

/**
 * Minimal AWS SigV4 client for the S3 object API. It works with Amazon S3,
 * Cloudflare R2 and the GCS XML interoperability endpoint without requiring an
 * external SDK.
 */
export class S3CompatibleStorageProvider implements StorageProvider {
  readonly kind: "s3" | "r2" | "gcs"
  private readonly endpoint: string
  private readonly fetchImpl: FetchLike

  constructor(readonly name: string, private readonly options: S3CompatibleOptions) {
    this.kind = options.kind
    this.endpoint = (options.endpoint
      ?? (options.kind === "s3"
        ? `https://s3.${options.region}.amazonaws.com`
        : options.kind === "gcs"
          ? "https://storage.googleapis.com"
          : "")).replace(/\/$/, "")
    if (!this.endpoint) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
        field: "providers.list.endpoint",
        hint: "Déclarez l'endpoint du fournisseur R2.",
      })
    }
    this.fetchImpl = options.fetch ?? ((url, init) => fetch(url, init))
  }

  private url(input: {key: string; tenantId?: string}): string {
    const key = input.tenantId ? `${input.tenantId}/${input.key}` : input.key
    return `${this.endpoint}/${encodeURIComponent(this.options.bucket)}/${encodePath(key)}`
  }

  private async request(
    method: "PUT" | "GET" | "HEAD" | "DELETE",
    input: {key: string; tenantId?: string},
    body?: Uint8Array,
    contentType?: string,
  ): Promise<Response> {
    const url = new URL(this.url(input))
    const payload = body ?? new Uint8Array()
    const payloadHash = sha256(payload)
    const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "")
    const dateStamp = amzDate.slice(0, 8)
    const canonicalHeaders = `host:${url.host}\nx-amz-content-sha256:${payloadHash}\nx-amz-date:${amzDate}\n`
    const signedHeaders = "host;x-amz-content-sha256;x-amz-date"
    const canonicalRequest = [
      method,
      url.pathname,
      "",
      canonicalHeaders,
      signedHeaders,
      payloadHash,
    ].join("\n")
    const scope = `${dateStamp}/${this.options.region}/s3/aws4_request`
    const stringToSign = [
      "AWS4-HMAC-SHA256",
      amzDate,
      scope,
      sha256(canonicalRequest),
    ].join("\n")
    const signingKey = hmac(
      hmac(hmac(hmac(`AWS4${this.options.secretKey}`, dateStamp), this.options.region), "s3"),
      "aws4_request",
    )
    const signature = Buffer.from(hmac(signingKey, stringToSign)).toString("hex")
    const headers: Record<string, string> = {
      host: url.host,
      "x-amz-content-sha256": payloadHash,
      "x-amz-date": amzDate,
      authorization: `AWS4-HMAC-SHA256 Credential=${this.options.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`,
    }
    if (contentType) headers["content-type"] = contentType
    try {
      return await this.fetchImpl(url.toString(), {
        method,
        headers,
        body: method === "PUT" ? (body as unknown as BodyInit) : undefined,
      })
    } catch (error: any) {
      throw new StorageError(STORAGE_ERRORS.PROVIDER_UNAVAILABLE, {
        provider: this.name,
        message: error?.message ?? String(error),
      })
    }
  }

  async put(input: ProviderPutInput): Promise<ProviderPutResult> {
    const response = await this.request("PUT", input, input.body, input.contentType)
    if (!response.ok) {
      throw new StorageError(STORAGE_ERRORS.PROVIDER_FAILED, {provider: this.name, status: response.status})
    }
    return {
      size: input.body.byteLength,
      hash: sha256(input.body),
      etag: response.headers.get("etag") ?? undefined,
    }
  }

  async get(input: {tenantId?: string; bucket: string; key: string}): Promise<ProviderGetResult> {
    const response = await this.request("GET", input)
    if (response.status === 404) throw new StorageError(STORAGE_ERRORS.OBJECT_NOT_FOUND, {bucket: input.bucket})
    if (!response.ok) {
      throw new StorageError(STORAGE_ERRORS.PROVIDER_FAILED, {provider: this.name, status: response.status})
    }
    return {
      body: new Uint8Array(await response.arrayBuffer()),
      contentType: response.headers.get("content-type") ?? undefined,
      etag: response.headers.get("etag") ?? undefined,
    }
  }

  async head(input: {tenantId?: string; bucket: string; key: string}): Promise<ProviderHeadResult | null> {
    const response = await this.request("HEAD", input)
    if (response.status === 404) return null
    if (!response.ok) {
      throw new StorageError(STORAGE_ERRORS.PROVIDER_FAILED, {provider: this.name, status: response.status})
    }
    return {
      size: Number(response.headers.get("content-length") ?? 0),
      etag: response.headers.get("etag") ?? undefined,
    }
  }

  async delete(input: {tenantId?: string; bucket: string; key: string}): Promise<boolean> {
    const response = await this.request("DELETE", input)
    if (response.status === 404) return false
    if (!response.ok && response.status !== 204) {
      throw new StorageError(STORAGE_ERRORS.PROVIDER_FAILED, {provider: this.name, status: response.status})
    }
    return true
  }
}

// ---------------------------------------------------------------------------
// Registry
// ---------------------------------------------------------------------------

export interface ProviderEntry {
  name: string
  kind: ProviderKind
  provider: StorageProvider
  config: ProviderConfig
}

export class ProviderRegistry {
  private readonly entries = new Map<string, ProviderEntry>()

  register(name: string, provider: StorageProvider, config?: ProviderConfig): void {
    this.entries.set(name, {
      name,
      kind: provider.kind,
      provider,
      config: config ?? {kind: provider.kind},
    })
  }

  get(name: string): ProviderEntry | null {
    return this.entries.get(name) ?? null
  }

  require(name: string): ProviderEntry {
    const entry = this.entries.get(name)
    if (!entry) {
      throw new StorageError(STORAGE_ERRORS.PROVIDER_UNKNOWN, {
        provider: name,
        available: [...this.entries.keys()],
      })
    }
    return entry
  }

  list(): ProviderEntry[] {
    return [...this.entries.values()]
  }

  clear(): void {
    this.entries.clear()
  }
}

export interface ProviderRegistryOptions {
  fetch?: FetchLike
  env?: Record<string, string | undefined>
}

export function createProviderRegistry(
  config: StorageConfig,
  options: ProviderRegistryOptions = {},
): ProviderRegistry {
  const registry = new ProviderRegistry()
  const env = options.env ?? process.env
  for (const [name, definition] of Object.entries(config.providers.list)) {
    if (definition.kind === "memory") {
      registry.register(name, new MemoryStorageProvider(), definition)
      continue
    }
    if (definition.kind === "local") {
      registry.register(name, new LocalStorageProvider(name, definition.root ?? path.join(".raiton-storage", name)), definition)
      continue
    }
    const accessKey = definition.accessKeyEnv ? env[definition.accessKeyEnv] ?? "" : ""
    const secretKey = definition.secretKeyEnv ? env[definition.secretKeyEnv] ?? "" : ""
    const provider = new S3CompatibleStorageProvider(name, {
      name,
      kind: definition.kind,
      bucket: definition.bucket ?? name,
      region: definition.region ?? "auto",
      endpoint: definition.endpoint,
      accessKey,
      secretKey,
      fetch: options.fetch,
    })
    registry.register(name, provider, definition)
  }
  return registry
}

// ---------------------------------------------------------------------------
// Bucket and low-level object service
// ---------------------------------------------------------------------------

export interface BucketServiceOptions {
  audit: StorageAuditService
  hooks: StorageHookRegistry
  vault?: StorageVaultHook
  now?: () => number
  emit?: (name: string, payload: Record<string, unknown>, context?: StorageEventContext) => Promise<void>
}

const BUCKET_NAME = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/

export class BucketService {
  private readonly now: () => number
  private readonly emit: NonNullable<BucketServiceOptions["emit"]>

  constructor(
    private readonly adapter: StorageAdapter,
    private readonly registry: ProviderRegistry,
    private readonly config: StorageConfig,
    private readonly options: BucketServiceOptions,
  ) {
    this.now = options.now ?? (() => Date.now())
    this.emit = options.emit ?? (async () => {})
  }

  async declare(input: DeclareBucketInput): Promise<Bucket> {
    assertCapability(this.config, "providers")
    const tenantId = input.tenantId ?? input.actor?.tenantId
    requireTenantScope(this.config, tenantId)
    const name = String(input.name ?? "").trim().toLowerCase()
    if (!BUCKET_NAME.test(name)) {
      throw new StorageError(STORAGE_ERRORS.BUCKET_INVALID, {field: "name", value: name})
    }
    const provider = String(input.provider ?? this.config.providers.default).trim()
    this.registry.require(provider)
    const existing = await this.adapter.findBucket(name, tenantId)
    if (existing) {
      if (existing.provider !== provider) {
        throw new StorageError(STORAGE_ERRORS.BUCKET_EXISTS, {bucket: name, provider: existing.provider})
      }
      return existing
    }
    const timestamp = new Date(this.now()).toISOString()
    const bucket: Bucket = {
      id: randomUUID(),
      tenantId,
      name,
      provider,
      region: input.region,
      access: input.access ?? "private",
      versioning: input.versioning ?? false,
      metadata: input.metadata,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await this.adapter.createBucket(bucket)
    await this.options.audit.record({
      action: "bucket.declare",
      outcome: "success",
      resourceType: "bucket",
      resourceId: bucket.id,
      actor: input.actor ?? {tenantId},
      context: {name, provider, access: bucket.access},
    })
    await this.emit("StorageBucketDeclared", {
      bucketId: bucket.id,
      name: bucket.name,
      provider: bucket.provider,
      access: bucket.access,
    }, input.actor ?? {tenantId})
    return bucket
  }

  async get(name: string, tenantId?: string): Promise<Bucket> {
    assertCapability(this.config, "providers")
    const bucket = await this.adapter.findBucket(name, tenantId)
    if (!bucket) throw new StorageError(STORAGE_ERRORS.BUCKET_NOT_FOUND, {bucket: name})
    assertTenant(bucket.tenantId, tenantId)
    return bucket
  }

  async find(name: string, tenantId?: string): Promise<Bucket | null> {
    return this.adapter.findBucket(name, tenantId)
  }

  async list(filter: BucketFilter = {}): Promise<Bucket[]> {
    assertCapability(this.config, "providers")
    requireTenantScope(this.config, filter.tenantId)
    return this.adapter.listBuckets(filter)
  }

  async delete(name: string, tenantId?: string, options: {force?: boolean; actor?: StorageEventContext} = {}): Promise<{deleted: boolean; objects: number}> {
    assertCapability(this.config, "providers")
    const bucket = await this.get(name, tenantId)
    const objects = await this.adapter.listObjects({bucket: bucket.name, tenantId: bucket.tenantId})
    const live = objects.filter(object => object.status !== "deleted")
    if (live.length > 0 && !options.force) {
      throw new StorageError(STORAGE_ERRORS.BUCKET_NOT_EMPTY, {bucket: bucket.name, objects: live.length})
    }
    for (const object of live) {
      await this.deleteBytes(object)
      object.status = "deleted"
      object.deletedAt = new Date(this.now()).toISOString()
      object.updatedAt = object.deletedAt
      await this.adapter.updateObject(object)
      const variants = await this.adapter.listVariants({objectId: object.id, tenantId: object.tenantId})
      for (const variant of variants) await this.adapter.deleteVariant(variant.id)
    }
    await this.adapter.deleteBucket(bucket.id)
    await this.options.audit.record({
      action: "bucket.delete",
      outcome: "success",
      resourceType: "bucket",
      resourceId: bucket.id,
      actor: options.actor ?? {tenantId: bucket.tenantId},
      context: {name: bucket.name, objects: live.length, force: Boolean(options.force)},
    })
    return {deleted: true, objects: live.length}
  }

  /** Persist a pending object: the upload service decides when it becomes available. */
  async putObject(input: PutObjectInput): Promise<StoredObject> {
    assertCapability(this.config, "providers")
    const tenantId = input.tenantId ?? input.actor?.tenantId
    requireTenantScope(this.config, tenantId)
    const bucket = await this.get(input.bucket, tenantId)
    const key = this.validateKey(input.key)
    if (input.body.byteLength > this.config.limits.maxUploadBytes) {
      throw new StorageError(STORAGE_ERRORS.OBJECT_TOO_LARGE, {
        size: input.body.byteLength,
        max: this.config.limits.maxUploadBytes,
      })
    }
    const entry = this.registry.require(bucket.provider)
    const encrypted = await this.encryptIfNeeded(input, tenantId)
    const body = encrypted.body
    const stored = await entry.provider.put({
      tenantId: bucket.tenantId,
      bucket: bucket.name,
      key,
      body,
      contentType: input.contentType,
    })
    const timestamp = new Date(this.now()).toISOString()
    const object: StoredObject = {
      id: randomUUID(),
      tenantId: bucket.tenantId,
      bucket: bucket.name,
      key,
      provider: bucket.provider,
      contentType: input.contentType,
      size: input.body.byteLength,
      hash: encrypted.encrypted ? sha256(input.body) : stored.hash,
      etag: stored.etag,
      status: "pending",
      classification: input.classification,
      metadata: {
        ...input.metadata,
        ...(encrypted.encrypted ? {encrypted: true} : {}),
      },
      createdBy: input.actor?.actorId,
      originalName: input.originalName,
      storageClass: input.storageClass,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await this.adapter.createObject(object)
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
    assertCapability(this.config, "providers")
    const object = await this.resolveObject(input)
    const bucket = await this.get(object.bucket, input.tenantId)
    if (bucket.access === "signed" && !input.signed) {
      throw new StorageError(STORAGE_ERRORS.PERMISSION_DENIED, {bucket: bucket.name, access: bucket.access})
    }
    if (object.status === "quarantined") {
      throw new StorageError(STORAGE_ERRORS.OBJECT_QUARANTINED, {objectId: object.id})
    }
    if (object.status === "deleted") {
      throw new StorageError(STORAGE_ERRORS.OBJECT_NOT_FOUND, {bucket: object.bucket})
    }
    if (object.status === "pending") {
      throw new StorageError(STORAGE_ERRORS.OBJECT_NOT_AVAILABLE, {objectId: object.id})
    }
    if (!input.download) return {object}
    const body = await this.readBytes(object)
    await this.options.audit.record({
      action: "object.get",
      outcome: "success",
      resourceType: "object",
      resourceId: object.id,
      actor: input.actor ?? {tenantId: input.tenantId},
      context: {bucket: object.bucket, size: object.size},
    })
    return {object, body}
  }

  async listObjects(filter: StoredObjectFilter = {}): Promise<StoredObject[]> {
    assertCapability(this.config, "providers")
    requireTenantScope(this.config, filter.tenantId)
    return this.adapter.listObjects(filter)
  }

  async resolveObject(input: {
    bucket?: string
    key?: string
    objectId?: string
    tenantId?: string
  }): Promise<StoredObject> {
    let object: StoredObject | null = null
    if (input.objectId) {
      object = await this.adapter.getObject(input.objectId)
    } else if (input.bucket && input.key) {
      object = await this.adapter.findObject(input.bucket, input.key, input.tenantId)
    }
    if (!object) throw new StorageError(STORAGE_ERRORS.OBJECT_NOT_FOUND, {bucket: input.bucket})
    assertTenant(object.tenantId, input.tenantId)
    return object
  }

  async readBytes(object: StoredObject): Promise<Uint8Array> {
    const entry = this.registry.require(object.provider)
    const result = await entry.provider.get({
      tenantId: object.tenantId,
      bucket: object.bucket,
      key: object.key,
    })
    if (!object.metadata?.encrypted || !this.options.vault?.decrypt) return result.body
    return this.options.vault.decrypt({
      tenantId: object.tenantId,
      bucket: object.bucket,
      key: object.key,
      body: result.body,
    })
  }

  async deleteBytes(object: StoredObject): Promise<boolean> {
    const entry = this.registry.require(object.provider)
    return entry.provider.delete({
      tenantId: object.tenantId,
      bucket: object.bucket,
      key: object.key,
    })
  }

  async touch(object: StoredObject): Promise<void> {
    object.updatedAt = new Date(this.now()).toISOString()
    await this.adapter.updateObject(object)
  }

  validateKey(key: string): string {
    const value = String(key ?? "").replace(/^\/+/, "").trim()
    if (!value || value.length > this.config.limits.maxKeyLength) {
      throw new StorageError(STORAGE_ERRORS.OBJECT_KEY_INVALID, {
        key,
        maxLength: this.config.limits.maxKeyLength,
      })
    }
    if (value.split("/").some(segment => !segment || segment === "." || segment === "..")) {
      throw new StorageError(STORAGE_ERRORS.OBJECT_KEY_INVALID, {key})
    }
    return value
  }

  private async encryptIfNeeded(input: PutObjectInput, tenantId?: string): Promise<{body: Uint8Array; encrypted: boolean}> {
    const classify = input.classification
    const sensitive = classify === "sensitive" || classify === "secret"
    const requested = input.metadata?.encrypted === true
    if (!this.options.vault?.encrypt || (!sensitive && !requested)) {
      return {body: input.body, encrypted: false}
    }
    const body = await this.options.vault.encrypt({
      tenantId,
      bucket: input.bucket,
      key: input.key,
      body: input.body,
    })
    return {body, encrypted: true}
  }
}
