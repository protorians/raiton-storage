import fs from "node:fs"
import path from "node:path"
import {randomBytes} from "node:crypto"
import {pathToFileURL} from "node:url"
import {
  CAPABILITIES,
  CAPABILITY_BY_CODE,
  CAPABILITY_BY_ID,
  CAPABILITY_DEFINITIONS,
  IMAGE_FORMATS,
  IMPLEMENTED_CAPABILITIES,
  LIFECYCLE_ACTIONS,
  PROVIDER_KINDS,
  type CapabilityId,
  type CapabilityInput,
  type BucketConfig,
  type ImageFormat,
  type ImageVariantProfile,
  type LifecycleAction,
  type ProviderConfig,
  type ProviderKind,
  type StorageConfig,
  type StorageConfigInput,
  type StorageDialect,
  type StorageMode,
} from "./types.ts"
import {STORAGE_ERRORS, StorageError} from "./errors.ts"

export const CONTRACT_VERSION = "1.0.0"
export const RAITON_SUPPORTED_RANGE = ">=6.20.1-beta.42 <7.0.0"
export const CONFIG_VERSION = 1
export const CONFIG_FILE = "raiton-storage.config.json"

export const PRESETS = ["local", "team", "regulated"] as const
export type Preset = (typeof PRESETS)[number]

const MODES: StorageMode[] = ["single", "multi"]
const DIALECTS: StorageDialect[] = ["postgres", "mysql", "sqlite"]
const ORMS = ["prisma", "drizzle", "typeorm", "kysely", "sequelize", "generic"]

export const DEFAULT_STORAGE_CONFIG: StorageConfig = {
  mode: "single",
  capabilities: [...IMPLEMENTED_CAPABILITIES],
  providers: {
    default: "memory",
    allowMemory: true,
    allowLocal: true,
    list: {
      memory: {kind: "memory"},
    },
  },
  buckets: [],
  presign: {
    secretEnv: "RAITON_STORAGE_PRESIGN_SECRET",
    requireSecret: false,
    ttlSeconds: 900,
    maxTtlSeconds: 86_400,
    maxSizeBytes: 104_857_600,
    baseUrl: "https://storage.raiton.local",
  },
  limits: {
    maxUploadBytes: 104_857_600,
    maxKeyLength: 512,
    minPartSizeBytes: 5_242_880,
    maxParts: 10_000,
    maxVariants: 16,
    requireMimeMatch: true,
  },
  images: {
    enabledFormats: ["jpeg", "png", "webp", "avif"],
    defaultQuality: 82,
    stripExif: true,
    maxDimension: 8192,
    variants: [
      {name: "thumb", width: 256, height: 256, fit: "cover", format: "webp", quality: 75},
      {name: "medium", width: 1024, fit: "inside", format: "webp", quality: 82},
    ],
  },
  quotas: {
    enforce: true,
    defaultMaxBytes: 1_073_741_824,
    defaultMaxObjects: 100_000,
    defaultMaxBandwidthBytes: 0,
  },
  antivirus: {
    engine: "deterministic",
    failClosed: true,
    quarantine: true,
    blockedTypes: [],
    maxScanBytes: 52_428_800,
  },
  lifecycle: {
    scanIntervalHours: 24,
    graceDays: 7,
    defaultAction: "archive",
    dryRun: false,
    maxRules: 100,
    requireReferenceCheck: true,
  },
  persistence: {
    orm: null,
    dialect: "postgres",
    directory: "source/database",
  },
}

const PRESET_VALUES: Record<Preset, StorageConfigInput> = {
  local: {},
  team: {
    mode: "multi",
    limits: {maxUploadBytes: 524_288_000},
    quotas: {enforce: true, defaultMaxBytes: 10_737_418_240, defaultMaxObjects: 250_000},
    antivirus: {failClosed: true, quarantine: true},
    lifecycle: {scanIntervalHours: 12, requireReferenceCheck: true},
  },
  regulated: {
    mode: "multi",
    presign: {requireSecret: true, ttlSeconds: 300, maxTtlSeconds: 3600},
    limits: {maxUploadBytes: 104_857_600, requireMimeMatch: true},
    quotas: {enforce: true, defaultMaxBytes: 5_368_709_120, defaultMaxObjects: 100_000},
    antivirus: {failClosed: true, quarantine: true},
    lifecycle: {scanIntervalHours: 6, graceDays: 3, defaultAction: "retention", requireReferenceCheck: true},
  },
}

export function presetConfig(preset: Preset): StorageConfigInput {
  const value = PRESET_VALUES[preset]
  return JSON.parse(JSON.stringify(value)) as StorageConfigInput
}

function isPlainObject(value: unknown): value is Record<string, any> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value)
}

function mergeDefined<T extends Record<string, any>>(base: T, patch?: Record<string, any>): T {
  const result: Record<string, any> = {...base}
  if (!patch) return result as T
  for (const [key, value] of Object.entries(patch)) {
    if (value === undefined) continue
    if (isPlainObject(value) && isPlainObject(base[key])) {
      result[key] = mergeDefined(base[key], value)
    } else {
      result[key] = value
    }
  }
  return result as T
}

export function normalizeCapability(input: CapabilityInput): CapabilityId {
  const raw = String(input ?? "").trim().toLowerCase()
  if (!raw) throw new StorageError(STORAGE_ERRORS.CAPABILITY_UNKNOWN, {capability: input})
  if ((CAPABILITIES as readonly string[]).includes(raw)) return raw as CapabilityId
  const byCode = CAPABILITY_BY_CODE[raw]
  if (byCode) return byCode.id
  const byAlias = CAPABILITY_DEFINITIONS.find(definition =>
    definition.aliases.some(alias => alias.toLowerCase() === raw),
  )
  if (byAlias) return byAlias.id
  throw new StorageError(STORAGE_ERRORS.CAPABILITY_UNKNOWN, {
    capability: input,
    available: CAPABILITIES,
  })
}

export function resolveCapabilities(input: CapabilityInput[] = [...IMPLEMENTED_CAPABILITIES]): CapabilityId[] {
  const selected = new Set<CapabilityId>()
  const visit = (capability: CapabilityId): void => {
    if (selected.has(capability)) return
    selected.add(capability)
    for (const dependency of CAPABILITY_BY_ID[capability].requires) visit(dependency)
  }
  for (const value of input) visit(normalizeCapability(value))
  return CAPABILITIES.filter(capability => selected.has(capability))
}

export interface CapabilityValidationOptions {
  allowUnimplemented?: boolean
}

export function validateCapabilityComposition(
  config: StorageConfig,
  options: CapabilityValidationOptions = {},
): void {
  for (const capability of config.capabilities) {
    const definition = CAPABILITY_BY_ID[capability]
    if (!definition) throw new StorageError(STORAGE_ERRORS.CAPABILITY_UNKNOWN, {capability})
    for (const dependency of definition.requires) {
      if (!config.capabilities.includes(dependency)) {
        throw new StorageError(STORAGE_ERRORS.CAPABILITY_DEPENDENCY, {
          capability,
          missing: dependency,
        })
      }
    }
    if (!options.allowUnimplemented && !IMPLEMENTED_CAPABILITIES.includes(capability)) {
      throw new StorageError(STORAGE_ERRORS.CAPABILITY_NOT_IMPLEMENTED, {
        capability,
        implemented: IMPLEMENTED_CAPABILITIES,
        hint: "Activez uniquement les capacités implémentées.",
      })
    }
  }
}

function assertRange(value: number, field: string, min: number, max: number): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field, value, min, max})
  }
}

function assertStringList(value: unknown, field: string): string[] {
  if (!Array.isArray(value) || value.some(item => typeof item !== "string" || !item.trim())) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field, value})
  }
  return value.map(item => String(item).trim())
}

function normalizeProvider(name: string, input: Partial<ProviderConfig>): ProviderConfig {
  const kind = String(input.kind ?? "").trim().toLowerCase() as ProviderKind
  if (!(PROVIDER_KINDS as readonly string[]).includes(kind)) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
      field: `providers.list.${name}.kind`,
      value: input.kind,
      allowed: PROVIDER_KINDS,
    })
  }
  const provider: ProviderConfig = {kind}
  if (input.bucket !== undefined) provider.bucket = String(input.bucket).trim()
  if (input.region !== undefined) provider.region = String(input.region).trim()
  if (input.endpoint !== undefined) provider.endpoint = String(input.endpoint).trim()
  if (input.root !== undefined) provider.root = String(input.root).trim()
  if (input.accessKeyEnv !== undefined) provider.accessKeyEnv = String(input.accessKeyEnv).trim()
  if (input.secretKeyEnv !== undefined) provider.secretKeyEnv = String(input.secretKeyEnv).trim()
  if (kind === "local" && !provider.root) provider.root = path.join(".raiton-storage", name)
  if (kind === "s3" || kind === "r2" || kind === "gcs") {
    const prefix = `RAITON_STORAGE_${kind.toUpperCase()}`
    provider.accessKeyEnv = provider.accessKeyEnv ?? `${prefix}_ACCESS_KEY`
    provider.secretKeyEnv = provider.secretKeyEnv ?? `${prefix}_SECRET_KEY`
    if (kind === "s3" && !provider.region) provider.region = "us-east-1"
    if (kind === "r2" && !provider.region) provider.region = "auto"
    if (kind === "gcs" && !provider.region) provider.region = "auto"
  }
  return provider
}

function normalizeVariant(value: ImageVariantProfile, index: number): ImageVariantProfile {
  const name = String(value.name ?? `variant-${index + 1}`).trim()
  if (!name) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: `images.variants.${index}.name`})
  }
  const width = Number(value.width)
  if (!Number.isFinite(width) || width < 1 || width > 16_384) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
      field: `images.variants.${index}.width`,
      value: value.width,
    })
  }
  let height: number | undefined
  if (value.height !== undefined) {
    height = Number(value.height)
    if (!Number.isFinite(height) || height < 1 || height > 16_384) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
        field: `images.variants.${index}.height`,
        value: value.height,
      })
    }
  }
  const fit = value.fit ?? "inside"
  if (!["cover", "contain", "inside"].includes(fit)) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
      field: `images.variants.${index}.fit`,
      value: fit,
    })
  }
  const format = (value.format ?? "webp") as ImageFormat
  if (!IMAGE_FORMATS.includes(format)) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
      field: `images.variants.${index}.format`,
      value: format,
      allowed: IMAGE_FORMATS,
    })
  }
  const quality = value.quality ?? 82
  assertRange(quality, `images.variants.${index}.quality`, 1, 100)
  return {name, width, height, fit, format, quality, stripExif: value.stripExif ?? true}
}

export function resolveStorageConfig(
  input: StorageConfigInput = {},
  options: CapabilityValidationOptions = {},
): StorageConfig {
  const mode = input.mode ?? DEFAULT_STORAGE_CONFIG.mode
  if (!MODES.includes(mode)) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "mode", value: mode})
  }

  const config = mergeDefined(DEFAULT_STORAGE_CONFIG as any, input as any) as StorageConfig
  config.mode = mode
  config.capabilities = resolveCapabilities(input.capabilities ?? DEFAULT_STORAGE_CONFIG.capabilities)

  // Providers --------------------------------------------------------------
  const providers: Record<string, ProviderConfig> = {}
  for (const [name, definition] of Object.entries(config.providers.list ?? {})) {
    if (!isPlainObject(definition)) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: `providers.list.${name}`})
    }
    providers[name] = normalizeProvider(name, definition)
  }
  if (Object.keys(providers).length === 0) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "providers.list"})
  }
  config.providers.list = providers
  config.providers.default = String(config.providers.default ?? "").trim()
  if (!providers[config.providers.default]) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
      field: "providers.default",
      value: config.providers.default,
      available: Object.keys(providers),
    })
  }
  for (const [name, provider] of Object.entries(providers)) {
    if (provider.kind === "memory" && !config.providers.allowMemory) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: `providers.list.${name}`, value: "memory"})
    }
    if (provider.kind === "local" && !config.providers.allowLocal) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: `providers.list.${name}`, value: "local"})
    }
    if (provider.kind !== "memory" && provider.kind !== "local" && !provider.bucket) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
        field: `providers.list.${name}.bucket`,
        hint: "Déclarez le bucket distant du fournisseur.",
      })
    }
  }

  // Buckets ----------------------------------------------------------------
  const bucketNames = new Set<string>()
  config.buckets = (config.buckets ?? []).map((bucket, index): BucketConfig => {
    if (!isPlainObject(bucket)) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: `buckets.${index}`})
    }
    const name = String(bucket.name ?? "").trim().toLowerCase()
    if (!/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(name)) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
        field: `buckets.${index}.name`,
        value: bucket.name,
      })
    }
    if (bucketNames.has(name)) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: `buckets.${index}.name`, value: name})
    }
    bucketNames.add(name)
    const provider = String(bucket.provider ?? config.providers.default).trim()
    if (!providers[provider]) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
        field: `buckets.${index}.provider`,
        value: provider,
        available: Object.keys(providers),
      })
    }
    const access = String(bucket.access ?? "private").trim().toLowerCase()
    if (!["private", "public", "signed"].includes(access)) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
        field: `buckets.${index}.access`,
        value: bucket.access,
      })
    }
    return {
      name,
      provider,
      region: bucket.region ? String(bucket.region).trim() : undefined,
      access: access as BucketConfig["access"],
      versioning: bucket.versioning ?? false,
    }
  })

  // Presign ----------------------------------------------------------------
  config.presign.secretEnv = String(config.presign.secretEnv ?? "").trim()
  if (!config.presign.secretEnv) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "presign.secretEnv"})
  }
  assertRange(config.presign.ttlSeconds, "presign.ttlSeconds", 1, 604_800)
  assertRange(config.presign.maxTtlSeconds, "presign.maxTtlSeconds", 1, 604_800)
  if (config.presign.maxTtlSeconds < config.presign.ttlSeconds) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
      field: "presign.maxTtlSeconds",
      value: config.presign.maxTtlSeconds,
      min: config.presign.ttlSeconds,
    })
  }
  assertRange(config.presign.maxSizeBytes, "presign.maxSizeBytes", 1, 5_368_709_120)
  if (!config.presign.baseUrl.trim()) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "presign.baseUrl"})
  }
  if (typeof config.presign.requireSecret !== "boolean") {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "presign.requireSecret"})
  }

  // Limits -----------------------------------------------------------------
  assertRange(config.limits.maxUploadBytes, "limits.maxUploadBytes", 1, 5_368_709_120)
  assertRange(config.limits.maxKeyLength, "limits.maxKeyLength", 1, 1024)
  assertRange(config.limits.minPartSizeBytes, "limits.minPartSizeBytes", 1, config.limits.maxUploadBytes)
  assertRange(config.limits.maxParts, "limits.maxParts", 1, 100_000)
  assertRange(config.limits.maxVariants, "limits.maxVariants", 1, 64)
  if (typeof config.limits.requireMimeMatch !== "boolean") {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "limits.requireMimeMatch"})
  }

  // Images -----------------------------------------------------------------
  config.images.enabledFormats = assertStringList(config.images.enabledFormats, "images.enabledFormats") as ImageFormat[]
  for (const format of config.images.enabledFormats) {
    if (!IMAGE_FORMATS.includes(format)) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
        field: "images.enabledFormats",
        value: format,
        allowed: IMAGE_FORMATS,
      })
    }
  }
  assertRange(config.images.defaultQuality, "images.defaultQuality", 1, 100)
  assertRange(config.images.maxDimension, "images.maxDimension", 1, 32_768)
  config.images.variants = (config.images.variants ?? []).map(normalizeVariant)
  if (config.images.variants.length > config.limits.maxVariants) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
      field: "images.variants",
      value: config.images.variants.length,
      max: config.limits.maxVariants,
    })
  }

  // Quotas -----------------------------------------------------------------
  assertRange(config.quotas.defaultMaxBytes, "quotas.defaultMaxBytes", 0, Number.MAX_SAFE_INTEGER)
  assertRange(config.quotas.defaultMaxObjects, "quotas.defaultMaxObjects", 0, Number.MAX_SAFE_INTEGER)
  assertRange(config.quotas.defaultMaxBandwidthBytes, "quotas.defaultMaxBandwidthBytes", 0, Number.MAX_SAFE_INTEGER)
  if (typeof config.quotas.enforce !== "boolean") {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "quotas.enforce"})
  }

  // Antivirus --------------------------------------------------------------
  if (config.antivirus.engine !== "deterministic") {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
      field: "antivirus.engine",
      value: config.antivirus.engine,
    })
  }
  config.antivirus.blockedTypes = assertStringList(config.antivirus.blockedTypes, "antivirus.blockedTypes")
  assertRange(config.antivirus.maxScanBytes, "antivirus.maxScanBytes", 1, 5_368_709_120)
  if (typeof config.antivirus.failClosed !== "boolean" || typeof config.antivirus.quarantine !== "boolean") {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "antivirus"})
  }

  // Lifecycle --------------------------------------------------------------
  assertRange(config.lifecycle.scanIntervalHours, "lifecycle.scanIntervalHours", 1, 720)
  assertRange(config.lifecycle.graceDays, "lifecycle.graceDays", 0, 365)
  assertRange(config.lifecycle.maxRules, "lifecycle.maxRules", 1, 1000)
  if (!LIFECYCLE_ACTIONS.includes(config.lifecycle.defaultAction)) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
      field: "lifecycle.defaultAction",
      value: config.lifecycle.defaultAction,
      allowed: LIFECYCLE_ACTIONS,
    })
  }
  if (typeof config.lifecycle.dryRun !== "boolean" || typeof config.lifecycle.requireReferenceCheck !== "boolean") {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "lifecycle"})
  }

  // Persistence ------------------------------------------------------------
  if (!DIALECTS.includes(config.persistence.dialect)) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
      field: "persistence.dialect",
      value: config.persistence.dialect,
    })
  }
  if (config.persistence.orm !== null && !ORMS.includes(String(config.persistence.orm))) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
      field: "persistence.orm",
      value: config.persistence.orm,
      allowed: ORMS,
    })
  }
  config.persistence.directory = String(config.persistence.directory ?? "").trim()
  if (!config.persistence.directory) {
    throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {field: "persistence.directory"})
  }

  validateCapabilityComposition(config, options)
  return config
}

export function configPath(workdir: string): string | null {
  const candidates = [CONFIG_FILE, "raiton.storage.json"]
  for (const candidate of candidates) {
    const target = path.join(workdir, candidate)
    if (fs.existsSync(target)) return target
  }
  return null
}

export async function loadProjectConfig(workdir: string): Promise<StorageConfigInput> {
  const file = configPath(workdir)
  if (file) {
    try {
      const parsed = JSON.parse(fs.readFileSync(file, "utf-8"))
      if (!isPlainObject(parsed)) {
        throw new Error("La configuration doit être un objet JSON.")
      }
      const version = parsed.configVersion
      if (version !== undefined && version !== CONFIG_VERSION) {
        throw new StorageError(STORAGE_ERRORS.CONTRACT_INCOMPATIBLE, {
          file: path.relative(workdir, file),
          configVersion: version,
          supported: CONFIG_VERSION,
        })
      }
      return parsed as StorageConfigInput
    } catch (error: any) {
      if (error instanceof StorageError) throw error
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
        file: path.relative(workdir, file),
        message: error?.message ?? String(error),
      })
    }
  }
  for (const candidate of ["raiton.config.ts", "raiton.config.js", "raiton.config.mjs"]) {
    const target = path.join(workdir, candidate)
    if (!fs.existsSync(target)) continue
    try {
      const module = await import(pathToFileURL(target).href)
      const value = module.default ?? module.config ?? {}
      const storage = value.storage ?? value.module ?? {}
      return isPlainObject(storage) ? storage : {}
    } catch (error: any) {
      throw new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {
        file: candidate,
        message: error?.message ?? String(error),
      })
    }
  }
  return {}
}

export async function loadResolvedConfig(workdir: string): Promise<StorageConfig> {
  return resolveStorageConfig(await loadProjectConfig(workdir))
}

export function writeProjectConfig(workdir: string, config: StorageConfigInput): string {
  const target = path.join(workdir, CONFIG_FILE)
  const payload = {configVersion: CONFIG_VERSION, ...config}
  fs.writeFileSync(target, `${JSON.stringify(payload, null, 2)}\n`, "utf-8")
  return target
}

export function capabilitySummary(
  config: StorageConfig,
): Array<{id: CapabilityId; enabled: boolean; implemented: boolean}> {
  return CAPABILITIES.map(id => ({
    id,
    enabled: config.capabilities.includes(id),
    implemented: IMPLEMENTED_CAPABILITIES.includes(id),
  }))
}

/** Read the presign signing secret without ever persisting it. */
export function resolvePresignSecret(config: StorageConfig): {secret: string; source: "env" | "ephemeral"} {
  const fromEnv = process.env[config.presign.secretEnv]
  if (fromEnv && fromEnv.trim().length >= 16) return {secret: fromEnv, source: "env"}
  return {secret: randomBytes(32).toString("base64url"), source: "ephemeral"}
}

export function lifecycleAction(value: unknown, fallback: LifecycleAction = "archive"): LifecycleAction {
  return LIFECYCLE_ACTIONS.includes(value as LifecycleAction) ? (value as LifecycleAction) : fallback
}
