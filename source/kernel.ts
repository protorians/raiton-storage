import {randomUUID} from "node:crypto"
import path from "node:path"
import {CONTRACT_VERSION, resolvePresignSecret, resolveStorageConfig} from "./config.ts"
import type {
  AntivirusScanner,
  CapabilityId,
  StorageAdapter,
  StorageCheck,
  StorageComplianceHook,
  StorageConfig,
  StorageConfigInput,
  StorageEventContext,
  StorageHealthReport,
  StorageVaultHook,
} from "./types.ts"
import {STORAGE_ERRORS, StorageError} from "./errors.ts"
import {StorageAuditService} from "./services/audit.ts"
import {StorageHookRegistry} from "./services/hooks.ts"
import {
  BucketService,
  ProviderRegistry,
  createProviderRegistry,
  type ProviderRegistryOptions,
} from "./services/providers.ts"
import {PresignedService} from "./services/presigned.ts"
import {QuotaService} from "./services/quotas.ts"
import {DeterministicScanner, AntivirusService} from "./services/antivirus.ts"
import {ImageService} from "./services/images.ts"
import {LifecycleService} from "./services/lifecycle.ts"
import {MultipartService} from "./services/multipart.ts"
import {UploadService} from "./services/uploads.ts"

export type StorageListener = (
  name: string,
  payload: Record<string, unknown>,
  context?: StorageEventContext,
) => void | Promise<void>

export type StorageEventSink = (
  name: string,
  payload: Record<string, unknown>,
  context?: StorageEventContext,
) => Promise<void>

export interface StorageKernelOptions {
  adapter: StorageAdapter
  providers?: ProviderRegistry
  providerRegistryOptions?: ProviderRegistryOptions
  scanner?: AntivirusScanner
  secret?: string
  vault?: StorageVaultHook
  compliance?: StorageComplianceHook
  now?: () => number
  emit?: StorageEventSink
}

/** Process-wide runtime used by CQRS handlers, controllers and the CLI. */
export class StorageRuntime {
  private static currentKernel: StorageKernel | null = null

  static use(kernel: StorageKernel | null): void {
    StorageRuntime.currentKernel = kernel
  }

  static get current(): StorageKernel | null {
    return StorageRuntime.currentKernel
  }

  static require(): StorageKernel {
    if (!StorageRuntime.currentKernel) {
      throw new StorageError(STORAGE_ERRORS.ADAPTER_MISSING, {
        hint: "Configurez StoragePlugin ou appelez StorageRuntime.use(kernel).",
      })
    }
    return StorageRuntime.currentKernel
  }

  static reset(): void {
    StorageRuntime.currentKernel = null
  }
}

export class StorageKernel {
  readonly config: StorageConfig
  readonly adapter: StorageAdapter
  readonly providers: ProviderRegistry
  readonly defaultProvider: string
  readonly hooks: StorageHookRegistry
  readonly audit: StorageAuditService
  readonly buckets: BucketService
  readonly uploads: UploadService
  readonly presigned: PresignedService
  readonly multipart: MultipartService
  readonly images: ImageService
  readonly quotas: QuotaService
  readonly antivirus: AntivirusService
  readonly lifecycle: LifecycleService
  readonly scanner: AntivirusScanner
  readonly secretSource: "env" | "ephemeral" | "explicit"

  private readonly now: () => number
  private readonly listeners = new Map<string, Set<StorageListener>>()
  private readonly sink?: StorageEventSink
  private readonly injectedProviders: boolean

  constructor(config: StorageConfig, options: StorageKernelOptions) {
    this.config = config
    this.adapter = options.adapter
    this.now = options.now ?? (() => Date.now())
    this.sink = options.emit
    this.injectedProviders = options.providers !== undefined
    this.hooks = new StorageHookRegistry()
    this.providers = options.providers ?? createProviderRegistry(config, options.providerRegistryOptions)
    this.defaultProvider = config.providers.default

    const emit = (name: string, payload: Record<string, unknown>, context?: StorageEventContext) =>
      this.emitRecord(name, payload, context)

    const resolved = options.secret
      ? {secret: options.secret, source: "explicit" as const}
      : resolvePresignSecret(config)
    this.secretSource = resolved.source

    this.scanner = options.scanner ?? new DeterministicScanner({blockedTypes: config.antivirus.blockedTypes})
    this.audit = new StorageAuditService(this.adapter, this.now)
    this.buckets = new BucketService(this.adapter, this.providers, config, {
      audit: this.audit,
      hooks: this.hooks,
      vault: options.vault,
      now: this.now,
      emit,
    })
    this.quotas = new QuotaService(this.adapter, config, {audit: this.audit, now: this.now, emit})
    this.antivirus = new AntivirusService(this.adapter, this.buckets, this.scanner, config, {
      audit: this.audit,
      now: this.now,
      emit,
    })
    this.images = new ImageService(this.adapter, this.buckets, config, {
      audit: this.audit,
      now: this.now,
      emit,
    })
    this.uploads = new UploadService(this.adapter, this.buckets, config, {
      audit: this.audit,
      hooks: this.hooks,
      quotas: config.capabilities.includes("quotas") ? this.quotas : undefined,
      antivirus: config.capabilities.includes("antivirus") ? this.antivirus : undefined,
      images: config.capabilities.includes("images") ? this.images : undefined,
      compliance: options.compliance,
      now: this.now,
      emit,
    })
    this.presigned = new PresignedService(this.adapter, this.buckets, config, {
      secret: resolved.secret,
      audit: this.audit,
      now: this.now,
      emit,
    })
    this.multipart = new MultipartService(this.adapter, this.buckets, config, {
      audit: this.audit,
      finalizer: this.uploads,
      now: this.now,
      emit,
    })
    this.lifecycle = new LifecycleService(this.adapter, this.buckets, config, {
      audit: this.audit,
      hooks: this.hooks,
      now: this.now,
      emit,
    })
  }

  validate(): this {
    const supported = new Set(this.adapter.capabilities.map(capability => String(capability)))
    for (const capability of this.config.capabilities) {
      if (capability === "foundation") continue
      if (!supported.has(capability)) {
        throw new StorageError(STORAGE_ERRORS.ADAPTER_INCOMPLETE, {
          adapter: this.adapter.name,
          capability,
          supported: [...supported],
        })
      }
    }
    const entry = this.providers.get(this.defaultProvider)
    if (!entry) {
      throw new StorageError(STORAGE_ERRORS.PROVIDER_UNKNOWN, {
        provider: this.defaultProvider,
        available: this.providers.list().map(item => item.name),
      })
    }
    if (this.config.capabilities.includes("presigned")
      && this.config.presign.requireSecret
      && this.secretSource === "ephemeral") {
      throw new StorageError(STORAGE_ERRORS.SECRET_MISSING, {
        field: "presign.secretEnv",
        env: this.config.presign.secretEnv,
        hint: "Définissez le secret de signature ou désactivez presign.requireSecret en développement.",
      })
    }
    this.assertProviderSecrets()
    return this
  }

  on(name: string, listener: StorageListener): () => void {
    const listeners = this.listeners.get(name) ?? new Set<StorageListener>()
    listeners.add(listener)
    this.listeners.set(name, listeners)
    return () => listeners.delete(listener)
  }

  async emit(name: string, payload: Record<string, unknown>, context?: StorageEventContext): Promise<void> {
    await this.emitRecord(name, payload, context)
  }

  async logEvent(name: string, payload: Record<string, unknown>, context: StorageEventContext = {}): Promise<void> {
    await this.emit(name, payload, context)
  }

  async health(): Promise<StorageHealthReport> {
    const checks: StorageCheck[] = []
    checks.push({
      name: "adapter",
      status: this.adapter.name ? "pass" : "fail",
      message: `Adaptateur ${this.adapter.name}`,
      remediation: this.adapter.name ? undefined : "Configurez un adaptateur de persistance.",
    })
    const providers = this.providers.list()
    const entry = this.providers.get(this.defaultProvider)
    checks.push({
      name: "providers",
      status: entry ? "pass" : "fail",
      message: entry
        ? `${providers.length} fournisseur(s), défaut ${this.defaultProvider} (${entry.kind})`
        : `Fournisseur ${this.defaultProvider} introuvable`,
      remediation: entry ? undefined : "Déclarez le fournisseur par défaut dans providers.list.",
    })
    const buckets = await this.adapter.listBuckets()
    checks.push({
      name: "buckets",
      status: "pass",
      message: `${buckets.length} bucket(s) déclaré(s)`,
    })
    if (this.config.mode === "single" && this.config.buckets.length > 0) {
      const missing: string[] = []
      for (const declared of this.config.buckets) {
        if (!(await this.adapter.findBucket(declared.name, undefined))) missing.push(declared.name)
      }
      checks.push({
        name: "configured-buckets",
        status: missing.length === 0 ? "pass" : "warn",
        message: missing.length === 0
          ? `${this.config.buckets.length} bucket(s) configuré(s) présent(s)`
          : `${missing.length} bucket(s) configuré(s) manquant(s) : ${missing.join(", ")}`,
        remediation: missing.length === 0 ? undefined : "Déclarez les buckets configurés avec `raiton storage bucket --name <nom>`.",
      })
    }
    if (this.config.capabilities.includes("quotas")) {
      checks.push({
        name: "quotas",
        status: this.config.quotas.enforce ? "pass" : "warn",
        message: this.config.quotas.enforce ? "Quotas appliqués" : "Quotas désactivés",
        remediation: this.config.quotas.enforce ? undefined : "Activez quotas.enforce pour refuser les dépassements.",
      })
    }
    checks.push({
      name: "scanner",
      status: this.config.capabilities.includes("antivirus") && !this.scanner ? "fail" : "pass",
      message: this.config.capabilities.includes("antivirus")
        ? `Scanner ${this.scanner.name} ${this.scanner.version}`
        : "Antivirus désactivé",
      remediation: this.scanner ? undefined : "Fournissez un AntivirusScanner.",
    })
    const pending = this.config.persistence.orm ? ["storage:schema"] : []
    checks.push({
      name: "migrations",
      status: pending.length === 0 ? "pass" : "warn",
      message: pending.length === 0 ? "Aucune migration en attente" : `${pending.length} migration(s) en attente`,
      remediation: pending.length === 0 ? undefined : "Exécutez `raiton storage generate` pour produire le schéma.",
    })
    checks.push({
      name: "presign",
      status: this.config.capabilities.includes("presigned") && this.secretSource === "ephemeral" && this.config.presign.requireSecret
        ? "fail"
        : "pass",
      message: this.config.capabilities.includes("presigned")
        ? `Signature présignée (${this.secretSource})`
        : "Presign désactivé",
      remediation: this.secretSource === "ephemeral"
        ? `Définissez ${this.config.presign.secretEnv} pour un secret stable.`
        : undefined,
    })

    const objects = await this.adapter.listObjects()
    const variants = await this.adapter.listVariants()
    const uploads = await this.adapter.listUploads()
    const multipart = await this.adapter.listMultipart()
    const quotas = await this.adapter.listQuotas()
    const scans = await this.adapter.listScans()
    const rules = await this.adapter.listLifecycleRules()

    const status = checks.some(check => check.status === "fail")
      ? "unhealthy"
      : checks.some(check => check.status === "warn")
        ? "degraded"
        : "healthy"

    return {
      status,
      mode: this.config.mode,
      adapter: this.adapter.name,
      defaultProvider: this.defaultProvider,
      provider: entry?.kind ?? "unknown",
      capabilities: [...this.config.capabilities],
      contractVersion: CONTRACT_VERSION,
      migrations: {applied: 0, pending},
      counts: {
        buckets: buckets.length,
        objects: objects.filter(object => object.status !== "deleted").length,
        variants: variants.length,
        uploads: uploads.length,
        multipart: multipart.length,
        quotas: quotas.length,
        scans: scans.length,
        lifecycleRules: rules.length,
      },
      checks,
    }
  }

  private async emitRecord(
    name: string,
    payload: Record<string, unknown>,
    context?: StorageEventContext,
  ): Promise<void> {
    const envelope = {
      eventId: randomUUID(),
      occurredAt: new Date(this.now()).toISOString(),
      tenantId: context?.tenantId,
      actorId: context?.actorId,
      correlationId: context?.correlationId,
      ...payload,
    }
    for (const listener of this.listeners.get(name) ?? []) {
      await listener(name, envelope, context)
    }
    if (this.sink) await this.sink(name, envelope, context)
  }

  private assertProviderSecrets(): void {
    if (this.injectedProviders) return
    for (const entry of this.providers.list()) {
      if (entry.kind !== "s3" && entry.kind !== "r2" && entry.kind !== "gcs") continue
      const definition = this.config.providers.list[entry.name]
      if (!definition) continue
      const access = definition.accessKeyEnv ? process.env[definition.accessKeyEnv] : undefined
      const secret = definition.secretKeyEnv ? process.env[definition.secretKeyEnv] : undefined
      if (!access || !secret) {
        throw new StorageError(STORAGE_ERRORS.SECRET_MISSING, {
          provider: entry.name,
          accessKeyEnv: definition.accessKeyEnv,
          secretKeyEnv: definition.secretKeyEnv,
          hint: "Définissez les variables d'environnement du fournisseur ou utilisez memory/local en développement.",
        })
      }
    }
  }
}

export interface CreateStorageKernelOptions extends Partial<Omit<StorageKernelOptions, "adapter">> {
  adapter?: StorageAdapter
  allowUnimplemented?: boolean
}

export function createStorageKernel(
  input: StorageConfigInput = {},
  options: CreateStorageKernelOptions = {},
): StorageKernel {
  const config = resolveStorageConfig(input, {allowUnimplemented: options.allowUnimplemented})
  if (!options.adapter) {
    throw new StorageError(STORAGE_ERRORS.ADAPTER_MISSING, {
      hint: "Passez MemoryStorageAdapter ou un adaptateur ORM généré.",
    })
  }
  return new StorageKernel(config, {
    adapter: options.adapter,
    providers: options.providers,
    providerRegistryOptions: options.providerRegistryOptions,
    scanner: options.scanner,
    secret: options.secret,
    vault: options.vault,
    compliance: options.compliance,
    now: options.now,
    emit: options.emit,
  }).validate()
}

export function capabilityEnabled(kernel: StorageKernel, capability: CapabilityId): boolean {
  return kernel.config.capabilities.includes(capability)
}

export function providerRoot(kernel: StorageKernel): string {
  const entry = kernel.providers.get(kernel.defaultProvider)
  return entry?.config.root ?? path.join(".raiton-storage", kernel.defaultProvider)
}
