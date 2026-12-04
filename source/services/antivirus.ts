import {randomUUID} from "node:crypto"
import type {
  AntivirusScanner,
  ReleaseObjectInput,
  ScanFilter,
  ScanInput,
  ScanResult,
  ScanVerdict,
  StorageAdapter,
  StorageConfig,
  StorageEventContext,
  StoredObject,
} from "../types.ts"
import {STORAGE_ERRORS, StorageError} from "../errors.ts"
import {StorageAuditService} from "./audit.ts"
import {BucketService} from "./providers.ts"
import {assertCapability, assertTenant, requireTenantScope} from "./common.ts"

export const EICAR_SIGNATURE = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"

export interface DeterministicScannerOptions {
  blockedTypes?: string[]
  eicar?: boolean
}

/** Deterministic scanner used for tests, demos and local development. */
export class DeterministicScanner implements AntivirusScanner {
  readonly name = "deterministic"
  readonly version = "1.0.0"
  private readonly blocked: string[]
  private readonly eicar: boolean

  constructor(options: DeterministicScannerOptions = {}) {
    this.blocked = (options.blockedTypes ?? []).map(item => item.trim().toLowerCase()).filter(Boolean)
    this.eicar = options.eicar ?? true
  }

  scan(input: {body: Uint8Array; contentType: string; key?: string}): ScanVerdict {
    const text = Buffer.from(input.body).toString("utf-8")
    if (this.eicar && text.includes(EICAR_SIGNATURE)) {
      return {status: "infected", signature: "EICAR-Test-File", metadata: {signature: "EICAR-Test-File"}}
    }
    const contentType = input.contentType.toLowerCase()
    const key = (input.key ?? "").toLowerCase()
    const blocked = this.blocked.find(type =>
      type === contentType
      || (type.startsWith(".") && key.endsWith(type))
      || (!type.includes("/") && !type.startsWith(".") && key.endsWith(`.${type}`)),
    )
    if (blocked) {
      return {status: "blocked", signature: `blocked:${blocked}`, metadata: {policy: blocked}}
    }
    return {status: "clean"}
  }
}

export interface AntivirusServiceOptions {
  audit: StorageAuditService
  now?: () => number
  emit?: (name: string, payload: Record<string, unknown>, context?: StorageEventContext) => Promise<void>
}

export class AntivirusService {
  private readonly now: () => number
  private readonly emit: NonNullable<AntivirusServiceOptions["emit"]>

  constructor(
    private readonly adapter: StorageAdapter,
    private readonly buckets: BucketService,
    private readonly scanner: AntivirusScanner,
    private readonly config: StorageConfig,
    private readonly options: AntivirusServiceOptions,
  ) {
    this.now = options.now ?? (() => Date.now())
    this.emit = options.emit ?? (async () => {})
  }

  async scan(input: ScanInput): Promise<ScanResult> {
    assertCapability(this.config, "antivirus")
    if (input.body.byteLength > this.config.antivirus.maxScanBytes) {
      if (this.config.antivirus.failClosed) {
        throw new StorageError(STORAGE_ERRORS.SCAN_FAILED, {
          reason: "size",
          size: input.body.byteLength,
          max: this.config.antivirus.maxScanBytes,
        })
      }
    }
    let verdict: ScanVerdict
    try {
      verdict = await this.scanner.scan({body: input.body, contentType: input.contentType, key: input.key})
    } catch (error: any) {
      if (this.config.antivirus.failClosed) {
        throw new StorageError(STORAGE_ERRORS.SCAN_FAILED, {message: error?.message ?? String(error)})
      }
      verdict = {status: "error", metadata: {message: error?.message ?? String(error)}}
    }
    const action = verdict.status === "clean"
      ? "none"
      : this.config.antivirus.quarantine
        ? "quarantine"
        : "reject"
    const result: ScanResult = {
      id: randomUUID(),
      tenantId: input.tenantId,
      objectId: input.objectId,
      bucket: input.bucket,
      key: input.key,
      engine: this.scanner.name,
      engineVersion: this.scanner.version,
      status: verdict.status,
      signature: verdict.signature,
      action,
      scannedAt: new Date(this.now()).toISOString(),
      metadata: verdict.metadata,
    }
    await this.adapter.appendScan(result)
    await this.options.audit.record({
      action: "scan.run",
      outcome: verdict.status === "clean" ? "success" : "denied",
      resourceType: "scan",
      resourceId: result.id,
      actor: input.actor ?? {tenantId: input.tenantId},
      context: {objectId: input.objectId, status: verdict.status, signature: verdict.signature, action},
    })
    await this.emit("StorageScanCompleted", {
      scanId: result.id,
      objectId: result.objectId,
      bucket: result.bucket,
      key: result.key,
      status: result.status,
      action: result.action,
      signature: result.signature,
    }, input.actor ?? {tenantId: input.tenantId})
    if (result.objectId && verdict.status !== "clean") {
      await this.quarantineRecord(result)
    }
    return result
  }

  async scanObject(input: {objectId?: string; bucket?: string; key?: string; tenantId?: string; actor?: StorageEventContext}): Promise<ScanResult> {
    assertCapability(this.config, "antivirus")
    const object = await this.buckets.resolveObject(input)
    const body = await this.buckets.readBytes(object)
    return this.scan({
      body,
      contentType: object.contentType,
      key: object.key,
      bucket: object.bucket,
      objectId: object.id,
      tenantId: object.tenantId,
      actor: input.actor,
    })
  }

  async release(input: ReleaseObjectInput): Promise<StoredObject> {
    assertCapability(this.config, "antivirus")
    const object = await this.buckets.resolveObject(input)
    assertTenant(object.tenantId, input.tenantId)
    if (object.status !== "quarantined") {
      throw new StorageError(STORAGE_ERRORS.OBJECT_NOT_AVAILABLE, {objectId: object.id, status: object.status})
    }
    object.status = "available"
    object.metadata = {
      ...object.metadata,
      releasedAt: new Date(this.now()).toISOString(),
      releaseReason: input.reason ?? "manual-release",
    }
    object.updatedAt = new Date(this.now()).toISOString()
    await this.adapter.updateObject(object)
    await this.options.audit.record({
      action: "object.release",
      outcome: "success",
      resourceType: "object",
      resourceId: object.id,
      actor: input.actor ?? {tenantId: object.tenantId},
      context: {reason: input.reason ?? "manual-release"},
    })
    return object
  }

  async list(filter: ScanFilter = {}): Promise<ScanResult[]> {
    assertCapability(this.config, "antivirus")
    requireTenantScope(this.config, filter.tenantId)
    return this.adapter.listScans(filter)
  }

  async releases(): Promise<StoredObject[]> {
    return this.adapter.listObjects({status: "quarantined"})
  }

  private async quarantineRecord(scan: ScanResult): Promise<void> {
    if (!scan.objectId) return
    const object = await this.adapter.getObject(scan.objectId)
    if (!object) return
    object.status = "quarantined"
    object.metadata = {...object.metadata, quarantine: {scanId: scan.id, reason: scan.signature ?? scan.status}}
    object.updatedAt = new Date(this.now()).toISOString()
    await this.adapter.updateObject(object)
    await this.options.audit.record({
      action: "scan.quarantine",
      outcome: "denied",
      resourceType: "object",
      resourceId: object.id,
      actor: {tenantId: object.tenantId},
      context: {scanId: scan.id, signature: scan.signature},
    })
    await this.emit("StorageObjectQuarantined", {
      objectId: object.id,
      bucket: object.bucket,
      key: object.key,
      scanId: scan.id,
      reason: scan.signature ?? scan.status,
    }, {tenantId: object.tenantId})
  }
}
