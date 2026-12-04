import {randomUUID} from "node:crypto"
import type {
  DeclareQuotaInput,
  Quota,
  QuotaCheck,
  QuotaDecisionInput,
  QuotaFilter,
  QuotaMetrics,
  QuotaScope,
  QuotaUsage,
  StorageAdapter,
  StorageConfig,
  StorageEventContext,
} from "../types.ts"
import {STORAGE_ERRORS, StorageError} from "../errors.ts"
import {StorageAuditService} from "./audit.ts"
import {assertCapability, assertTenant, requireTenantScope} from "./common.ts"

const SCOPES: QuotaScope[] = ["tenant", "user", "bucket"]

export interface QuotaServiceOptions {
  audit: StorageAuditService
  now?: () => number
  emit?: (name: string, payload: Record<string, unknown>, context?: StorageEventContext) => Promise<void>
}

export class QuotaService {
  private readonly now: () => number
  private readonly emit: NonNullable<QuotaServiceOptions["emit"]>
  private readonly bandwidth = new Map<string, number>()

  constructor(
    private readonly adapter: StorageAdapter,
    private readonly config: StorageConfig,
    private readonly options: QuotaServiceOptions,
  ) {
    this.now = options.now ?? (() => Date.now())
    this.emit = options.emit ?? (async () => {})
  }

  async declare(input: DeclareQuotaInput): Promise<Quota> {
    assertCapability(this.config, "quotas")
    const tenantId = input.tenantId ?? input.actor?.tenantId
    requireTenantScope(this.config, tenantId)
    const scope = input.scope ?? "tenant"
    if (!SCOPES.includes(scope)) {
      throw new StorageError(STORAGE_ERRORS.QUOTA_INVALID, {field: "scope", value: scope})
    }
    if (scope === "user" && !input.principalId?.trim()) {
      throw new StorageError(STORAGE_ERRORS.QUOTA_INVALID, {field: "principalId"})
    }
    if (scope === "bucket" && !input.bucket?.trim()) {
      throw new StorageError(STORAGE_ERRORS.QUOTA_INVALID, {field: "bucket"})
    }
    const maxBytes = Number(input.maxBytes ?? this.config.quotas.defaultMaxBytes)
    const maxObjects = Number(input.maxObjects ?? this.config.quotas.defaultMaxObjects)
    const maxBandwidthBytes = Number(input.maxBandwidthBytes ?? this.config.quotas.defaultMaxBandwidthBytes)
    for (const [field, value] of [["maxBytes", maxBytes], ["maxObjects", maxObjects], ["maxBandwidthBytes", maxBandwidthBytes]] as const) {
      if (!Number.isFinite(value) || value < 0) {
        throw new StorageError(STORAGE_ERRORS.QUOTA_INVALID, {field, value})
      }
    }
    if (maxBytes === 0 && maxObjects === 0 && maxBandwidthBytes === 0) {
      throw new StorageError(STORAGE_ERRORS.QUOTA_INVALID, {
        field: "quota",
        hint: "Déclarez au moins une dimension positive.",
      })
    }
    const timestamp = new Date(this.now()).toISOString()
    const quota: Quota = {
      id: randomUUID(),
      tenantId,
      scope,
      principalId: input.principalId,
      bucket: input.bucket,
      maxBytes,
      maxObjects,
      maxBandwidthBytes,
      enforce: input.enforce ?? true,
      metadata: input.metadata,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await this.adapter.upsertQuota(quota)
    await this.options.audit.record({
      action: "quota.declare",
      outcome: "success",
      resourceType: "quota",
      resourceId: quota.id,
      actor: input.actor ?? {tenantId},
      context: {scope, maxBytes, maxObjects, maxBandwidthBytes},
    })
    return quota
  }

  async list(filter: QuotaFilter = {}): Promise<Quota[]> {
    assertCapability(this.config, "quotas")
    requireTenantScope(this.config, filter.tenantId)
    return this.adapter.listQuotas(filter)
  }

  async get(id: string, tenantId?: string): Promise<Quota> {
    assertCapability(this.config, "quotas")
    const quota = await this.adapter.getQuota(id)
    if (!quota) throw new StorageError(STORAGE_ERRORS.QUOTA_NOT_FOUND, {quotaId: id})
    assertTenant(quota.tenantId, tenantId)
    return quota
  }

  async usage(tenantId?: string, bucket?: string): Promise<QuotaUsage> {
    assertCapability(this.config, "quotas")
    requireTenantScope(this.config, tenantId)
    const objects = await this.adapter.listObjects({tenantId, bucket})
    const live = objects.filter(object => object.status !== "deleted")
    const quotas = await this.adapter.listQuotas({tenantId, bucket})
    return {
      bytes: live.reduce((total, object) => total + object.size, 0),
      objects: live.length,
      bandwidthBytes: this.bandwidth.get(this.bandwidthKey(tenantId, bucket)) ?? 0,
      quotas: quotas.length,
    }
  }

  async metrics(tenantId?: string): Promise<QuotaMetrics> {
    const usage = await this.usage(tenantId)
    const quotas = await this.adapter.listQuotas({tenantId})
    return {
      tenantId,
      usage,
      byQuota: quotas.flatMap(quota => {
        const used = quota.scope === "bucket" ? usage.bytes : usage.bytes
        const limit = quota.maxBytes
        return [{
          quotaId: quota.id,
          scope: quota.scope,
          used,
          limit,
          dimension: "bytes" as const,
          exceeded: limit > 0 && used >= limit,
        }]
      }),
    }
  }

  /** Record bytes downloaded so bandwidth quotas can be enforced. */
  recordDownload(tenantId: string | undefined, bytes: number, bucket?: string): number {
    const key = this.bandwidthKey(tenantId, bucket)
    const next = (this.bandwidth.get(key) ?? 0) + Math.max(0, bytes)
    this.bandwidth.set(key, next)
    return next
  }

  async checkUpload(input: QuotaDecisionInput): Promise<QuotaCheck> {
    return this.check(input, "upload")
  }

  async checkDownload(input: QuotaDecisionInput): Promise<QuotaCheck> {
    return this.check(input, "download")
  }

  async assertCanUpload(input: QuotaDecisionInput): Promise<QuotaCheck> {
    return this.assertDecision(input, "upload")
  }

  async assertCanDownload(input: QuotaDecisionInput): Promise<QuotaCheck> {
    return this.assertDecision(input, "download")
  }

  private async check(input: QuotaDecisionInput, direction: "upload" | "download"): Promise<QuotaCheck> {
    assertCapability(this.config, "quotas")
    if (!this.config.quotas.enforce) return {allowed: true}
    const usage = await this.usage(input.tenantId, input.bucket)
    const quotas = await this.effectiveQuotas(input)
    const bytes = Math.max(0, input.bytes ?? 0)
    const objects = Math.max(0, input.objects ?? 1)
    for (const quota of quotas) {
      if (!quota.enforce) continue
      if (direction === "upload") {
        if (quota.maxBytes > 0 && usage.bytes + bytes > quota.maxBytes) {
          return {
            allowed: false,
            quota,
            dimension: "bytes",
            used: usage.bytes,
            limit: quota.maxBytes,
            message: "Le quota d'octets stockés est dépassé.",
          }
        }
        if (quota.maxObjects > 0 && usage.objects + objects > quota.maxObjects) {
          return {
            allowed: false,
            quota,
            dimension: "objects",
            used: usage.objects,
            limit: quota.maxObjects,
            message: "Le quota d'objets est dépassé.",
          }
        }
      } else if (quota.maxBandwidthBytes > 0 && usage.bandwidthBytes + bytes > quota.maxBandwidthBytes) {
        return {
          allowed: false,
          quota,
          dimension: "bandwidth",
          used: usage.bandwidthBytes,
          limit: quota.maxBandwidthBytes,
          message: "Le quota de bande passante est dépassé.",
        }
      }
    }
    return {allowed: true}
  }

  private async assertDecision(input: QuotaDecisionInput, direction: "upload" | "download"): Promise<QuotaCheck> {
    const decision = await this.check(input, direction)
    if (decision.allowed) return decision
    await this.options.audit.record({
      action: "quota.exceeded",
      outcome: "denied",
      resourceType: "quota",
      resourceId: decision.quota?.id ?? "default",
      actor: {tenantId: input.tenantId},
      context: {
        dimension: decision.dimension,
        used: decision.used,
        limit: decision.limit,
        direction,
      },
    })
    await this.emit("StorageQuotaExceeded", {
      quotaId: decision.quota?.id ?? "default",
      scope: decision.quota?.scope ?? "tenant",
      dimension: decision.dimension,
      used: decision.used,
      limit: decision.limit,
    }, {tenantId: input.tenantId})
    throw new StorageError(STORAGE_ERRORS.QUOTA_EXCEEDED, {
      dimension: decision.dimension,
      used: decision.used,
      limit: decision.limit,
      message: decision.message,
    })
  }

  private async effectiveQuotas(input: QuotaDecisionInput): Promise<Quota[]> {
    const declared = await this.adapter.listQuotas({tenantId: input.tenantId})
    const matching = declared.filter(quota => {
      if (quota.scope === "tenant") return true
      if (quota.scope === "user") return quota.principalId === input.principalId
      return quota.bucket === input.bucket
    })
    if (matching.length > 0) return matching
    return [{
      id: "default",
      tenantId: input.tenantId,
      scope: "tenant",
      maxBytes: this.config.quotas.defaultMaxBytes,
      maxObjects: this.config.quotas.defaultMaxObjects,
      maxBandwidthBytes: this.config.quotas.defaultMaxBandwidthBytes,
      enforce: this.config.quotas.enforce,
      createdAt: new Date(this.now()).toISOString(),
      updatedAt: new Date(this.now()).toISOString(),
    }]
  }

  private bandwidthKey(tenantId: string | undefined, bucket?: string): string {
    return `${tenantId ?? "_"}::${bucket ?? "*"}`
  }
}
