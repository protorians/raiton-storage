import fs from "node:fs"
import path from "node:path"
import {MemoryStorageAdapter} from "../adapters/memory.ts"
import {StorageKernel, StorageRuntime, createStorageKernel} from "../kernel.ts"
import {
  CAPABILITY_DEFINITIONS,
  IMPLEMENTED_CAPABILITIES,
  LIFECYCLE_ACTIONS,
  type BucketAccess,
  type LifecycleAction,
  type ObjectClassification,
  type PresignOperation,
  type ProviderKind,
  type StorageConfigInput,
} from "../types.ts"
import {
  CONFIG_FILE,
  PRESETS,
  loadProjectConfig,
  presetConfig,
  resolveStorageConfig,
  writeProjectConfig,
  type Preset,
} from "../config.ts"
import {planPersistence, writePersistence, type Dialect, type Orm} from "../persistence/generator.ts"
import {STORAGE_ERRORS, StorageError, toStorageError} from "../errors.ts"

export interface CliResult {
  code: number
  message?: string
  data?: unknown
}

function splitList(value: unknown): string[] | undefined {
  if (Array.isArray(value)) return value.map(String)
  if (typeof value !== "string" || !value.trim()) return undefined
  return value.split(",").map(item => item.trim()).filter(Boolean)
}

function failure(error: unknown): CliResult {
  const normalized = toStorageError(error)
  return {
    code: normalized.status >= 500 ? 2 : 1,
    message: `${normalized.code}: ${normalized.message}`,
    data: normalized.toJSON(),
  }
}

export class StorageCliService {
  private cachedKernel: StorageKernel | null = null

  constructor(private readonly workdir: string = process.cwd()) {}

  private async input(): Promise<StorageConfigInput> {
    return loadProjectConfig(this.workdir)
  }

  reset(): void {
    this.cachedKernel = null
    StorageRuntime.reset()
  }

  async kernel(input?: StorageConfigInput): Promise<StorageKernel> {
    if (!input && this.cachedKernel) {
      StorageRuntime.use(this.cachedKernel)
      return this.cachedKernel
    }
    const config = resolveStorageConfig(input ?? await this.input())
    const kernel = createStorageKernel(config, {
      adapter: new MemoryStorageAdapter(),
    })
    this.cachedKernel = kernel
    StorageRuntime.use(kernel)
    return kernel
  }

  async init(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const preset = (options.preset ?? "local") as Preset
      if (!PRESETS.includes(preset)) {
        throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "preset", value: preset, allowed: PRESETS})
      }
      const capabilities = splitList(options.capabilities)
      const buckets = splitList(options.buckets)
      const provider = options.provider ? String(options.provider) : undefined
      const providerConfig = provider
        ? {
            default: provider,
            list: {
              [provider]: {
                kind: provider as ProviderKind,
                ...(options.bucket ? {bucket: String(options.bucket)} : {}),
                ...(options.root ? {root: String(options.root)} : {}),
                ...(options.region ? {region: String(options.region)} : {}),
              },
            },
          }
        : undefined
      const input: StorageConfigInput = {
        ...presetConfig(preset),
        ...(capabilities ? {capabilities} : {}),
        ...(options.mode ? {mode: options.mode as StorageConfigInput["mode"]} : {}),
        ...(providerConfig ? {providers: providerConfig} : {}),
        ...(buckets
          ? {
              buckets: buckets.map(name => ({
                name,
                ...(provider ? {provider} : {}),
                ...(options.access ? {access: options.access} : {}),
              })),
            }
          : {}),
        ...(options.orm || options.dialect || options.directory
          ? {
              persistence: {
                ...(options.orm ? {orm: String(options.orm)} : {}),
                ...(options.dialect ? {dialect: options.dialect} : {}),
                ...(options.directory ? {directory: String(options.directory)} : {}),
              },
            }
          : {}),
      }
      const config = resolveStorageConfig(input)
      const target = path.resolve(this.workdir, CONFIG_FILE)
      if (fs.existsSync(target) && !options.force) {
        throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
          file: CONFIG_FILE,
          hint: "Utilisez --force pour remplacer la configuration existante.",
        })
      }
      const files: string[] = []
      if (!options.dryRun) {
        files.push(writeProjectConfig(this.workdir, config))
        const plan = planPersistence({
          orm: options.orm as Orm | undefined,
          dialect: options.dialect as Dialect | undefined,
          directory: config.persistence.directory,
        })
        files.push(...writePersistence(plan, this.workdir))
      }
      this.reset()
      return {
        code: 0,
        message: options.dryRun
          ? `Configuration prête (${config.capabilities.join(", ")}), aucune écriture.`
          : `@raiton/storage initialisé : ${config.capabilities.join(", ")}.`,
        data: {
          config: CONFIG_FILE,
          capabilities: config.capabilities,
          adapter: options.adapter ?? "memory",
          provider: config.providers.default,
          files: options.dryRun ? [] : files,
          dryRun: Boolean(options.dryRun),
        },
      }
    } catch (error) {
      return failure(error)
    }
  }

  async doctor(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const health = await kernel.health()
      const failed = health.checks.filter(check => check.status === "fail")
      return {
        code: failed.length === 0 ? 0 : 2,
        message: failed.length === 0
          ? `Stockage sain (${health.adapter}, ${health.defaultProvider}, ${health.counts.objects} objet(s)).`
          : `Diagnostic en échec : ${failed.map(check => check.name).join(", ")}.`,
        data: health,
      }
    } catch (error) {
      return failure(error)
    }
  }

  async capabilities(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const config = resolveStorageConfig(await this.input(), {allowUnimplemented: true})
      const enabled = new Set(config.capabilities)
      const data = CAPABILITY_DEFINITIONS.map(definition => ({
        id: definition.id,
        code: definition.code,
        label: definition.label,
        requires: definition.requires,
        implemented: IMPLEMENTED_CAPABILITIES.includes(definition.id),
        enabled: enabled.has(definition.id),
      }))
      return {code: 0, data}
    } catch (error) {
      return failure(error)
    }
  }

  async bucket(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const tenant = options.tenant
      const actor = {actorId: "cli", tenantId: tenant}
      if (options.delete) {
        const name = String(options.delete === true ? options.name ?? "" : options.delete)
        const result = await kernel.buckets.delete(name, tenant, {force: options.force, actor})
        return {code: 0, message: `Bucket ${name} supprimé (${result.objects} objet(s)).`, data: result}
      }
      if (options.name) {
        const bucket = await kernel.buckets.declare({
          name: String(options.name),
          provider: options.provider,
          region: options.region,
          access: options.access as BucketAccess | undefined,
          versioning: options.versioning,
          tenantId: tenant,
          actor,
        })
        return {code: 0, message: `Bucket ${bucket.name} déclaré (${bucket.provider}).`, data: bucket}
      }
      const buckets = await kernel.buckets.list({tenantId: tenant})
      return {code: 0, message: `${buckets.length} bucket(s).`, data: buckets}
    } catch (error) {
      return failure(error)
    }
  }

  async upload(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const bucket = String(options.bucket ?? "")
      const file = options.file ? path.resolve(this.workdir, String(options.file)) : null
      if (!file || !fs.existsSync(file)) {
        throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "file", value: options.file})
      }
      const body = new Uint8Array(fs.readFileSync(file))
      const key = String(options.key ?? path.basename(file))
      const object = await kernel.uploads.finalizeUpload({
        bucket,
        key,
        body,
        contentType: String(options.contentType ?? options.content ?? "application/octet-stream"),
        classification: options.classification as ObjectClassification | undefined,
        originalName: path.basename(file),
        tenantId: options.tenant,
        actor: {actorId: "cli", tenantId: options.tenant},
      })
      return {
        code: 0,
        message: `Objet ${object.bucket}/${object.key} uploadé (${object.size} octets).`,
        data: {id: object.id, bucket: object.bucket, key: object.key, size: object.size, contentType: object.contentType, status: object.status, hash: object.hash},
      }
    } catch (error) {
      return failure(error)
    }
  }

  async presign(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      if (!options.bucket || !options.key) {
        throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "bucket/key"})
      }
      const url = await kernel.presigned.issue({
        bucket: String(options.bucket),
        key: String(options.key),
        operation: (options.operation ?? "put") as PresignOperation,
        principalId: options.principal,
        contentType: options.contentType ?? options.content,
        maxSize: options.maxSize ? Number(options.maxSize) : undefined,
        ttlSeconds: options.ttl ? Number(options.ttl) : undefined,
        tenantId: options.tenant,
        actor: {actorId: "cli", tenantId: options.tenant},
      })
      return {
        code: 0,
        message: `URL ${url.operation} présignée pour ${url.bucket}/${url.key}, expire ${url.expiresAt}.`,
        data: url,
      }
    } catch (error) {
      return failure(error)
    }
  }

  async lifecycle(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const kernel = await this.kernel()
      const tenant = options.tenant
      const actor = {actorId: "cli", tenantId: tenant}
      if (options.run) {
        const result = await kernel.lifecycle.run({
          ruleId: options.rule,
          dryRun: options.dryRun,
          tenantId: tenant,
          actor,
        })
        return {
          code: result.conflicts > 0 ? 1 : 0,
          message: `Cycle de vie : ${result.executed} exécution(s), ${result.skipped} ignorée(s), ${result.conflicts} conflit(s).`,
          data: result,
        }
      }
      if (options.name) {
        if (!options.bucket) {
          throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "bucket"})
        }
        const action = (options.action ?? "archive") as LifecycleAction
        if (!LIFECYCLE_ACTIONS.includes(action)) {
          throw new StorageError(STORAGE_ERRORS.LIFECYCLE_INVALID, {field: "action", value: action})
        }
        const rule = await kernel.lifecycle.declare({
          name: String(options.name),
          bucket: String(options.bucket),
          prefix: options.prefix,
          action,
          afterDays: options.after !== undefined ? Number(options.after) : undefined,
          transitionClass: options.transitionClass,
          tenantId: tenant,
          actor,
        })
        return {code: 0, message: `Règle ${rule.name} déclarée (${rule.action}).`, data: rule}
      }
      const rules = await kernel.lifecycle.list({tenantId: tenant, bucket: options.bucket})
      return {code: 0, message: `${rules.length} règle(s) de cycle de vie.`, data: rules}
    } catch (error) {
      return failure(error)
    }
  }

  async generate(options: Record<string, any> = {}): Promise<CliResult> {
    try {
      const plan = planPersistence({
        orm: (options.orm ?? "generic") as Orm,
        dialect: (options.dialect ?? "postgres") as Dialect,
        directory: options.out,
        tablePrefix: options.prefix ?? "",
      })
      if (!options.dryRun) writePersistence(plan, this.workdir)
      return {
        code: 0,
        message: options.dryRun
          ? `Plan ${plan.orm}/${plan.dialect} prêt pour ${plan.directory}.`
          : `Plan ${plan.orm}/${plan.dialect} écrit dans ${plan.directory}.`,
        data: {
          orm: plan.orm,
          dialect: plan.dialect,
          directory: plan.directory,
          entities: plan.entities.map(entity => entity.entity),
          files: options.dryRun ? [] : Object.keys(plan.files),
        },
      }
    } catch (error) {
      return failure(error)
    }
  }
}
