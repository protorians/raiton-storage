import "reflect-metadata"
import fs from "node:fs"
import path from "node:path"
import {pathToFileURL} from "node:url"
import {Plugin} from "raiton/framework"
import {Application, RaitonConfig} from "raiton/core"
import type {PluginScope} from "raiton/core"
import type {
  AntivirusScanner,
  StorageAdapter,
  StorageConfigInput,
  StorageHealthReport,
  StorageVaultHook,
} from "./types.ts"
import {MemoryStorageAdapter} from "./adapters/memory.ts"
import {StorageKernel, StorageRuntime} from "./kernel.ts"
import {CONTRACT_VERSION, loadProjectConfig, resolveStorageConfig} from "./config.ts"
import {STORAGE_ERRORS, StorageError} from "./errors.ts"
import {ProviderRegistry} from "./services/providers.ts"

let providedAdapter: StorageAdapter | (() => StorageAdapter) | null = null
let providedProviders: ProviderRegistry | (() => ProviderRegistry) | null = null
let providedScanner: AntivirusScanner | (() => AntivirusScanner) | null = null
let providedVault: StorageVaultHook | null = null
let providedSecret: string | null = null
let lastKernel: StorageKernel | null = null

export function setStorageAdapter(adapter: StorageAdapter | (() => StorageAdapter) | null): void {
  providedAdapter = adapter
}

export function getStorageAdapter(): StorageAdapter {
  if (!providedAdapter) return new MemoryStorageAdapter()
  return typeof providedAdapter === "function" ? providedAdapter() : providedAdapter
}

export function setStorageProviders(registry: ProviderRegistry | (() => ProviderRegistry) | null): void {
  providedProviders = registry
}

export function getStorageProviders(): ProviderRegistry | undefined {
  if (!providedProviders) return undefined
  return typeof providedProviders === "function" ? providedProviders() : providedProviders
}

export function setStorageScanner(scanner: AntivirusScanner | (() => AntivirusScanner) | null): void {
  providedScanner = scanner
}

export function getStorageScanner(): AntivirusScanner | undefined {
  if (!providedScanner) return undefined
  return typeof providedScanner === "function" ? providedScanner() : providedScanner
}

export function setStorageVault(hook: StorageVaultHook | null): void {
  providedVault = hook
}

export function setStoragePresignSecret(secret: string | null): void {
  providedSecret = secret
}

export function getStorageKernel(): StorageKernel | null {
  return lastKernel
}

async function moduleConfig(project: Record<string, any>): Promise<StorageConfigInput> {
  const storage = project.storage ?? {}
  const nested = storage.module ?? project.storageModule ?? {}
  const adapter = storage.adapter
  if (adapter && typeof adapter === "object" && Array.isArray(adapter.capabilities)) {
    providedAdapter = adapter as StorageAdapter
  }
  const scanner = storage.scanner
  if (scanner && typeof scanner === "object" && typeof scanner.scan === "function") {
    providedScanner = scanner as AntivirusScanner
  }
  const fileConfig = await loadProjectConfig(process.cwd())
  return {...fileConfig, ...nested} as StorageConfigInput
}

async function generatedAdapter(
  config: ReturnType<typeof resolveStorageConfig>,
  project: Record<string, any>,
): Promise<StorageAdapter | undefined> {
  if (providedAdapter) return undefined
  const orm = config.persistence.orm
  if (!orm) return undefined
  const candidates = [
    path.join("source", "storage", "persistence", String(orm), "adapter.ts"),
    path.join(config.persistence.directory, "storage", "persistence", String(orm), "adapter.ts"),
    path.join(config.persistence.directory, "adapter.ts"),
  ]
  for (const candidate of candidates) {
    if (!fs.existsSync(candidate)) continue
    try {
      const module = await import(pathToFileURL(path.resolve(candidate)).href)
      const factoryName = Object.keys(module).find(key => /^create.*StorageAdapter$/.test(key))
      const token = (typeof project.orm === "string" ? project.orm : project.orm?.token) ?? orm
      const provider = Application.container.get(token) as any
      const db = provider?.db ?? provider?.client ?? provider?.connection ?? provider
      if (module.default && Array.isArray(module.default.capabilities)) return module.default as StorageAdapter
      if (factoryName && typeof module[factoryName] === "function") {
        if (!db) throw new Error(`Le provider ORM "${token}" est introuvable dans le conteneur.`)
        const adapter = module[factoryName](db)
        if (adapter && Array.isArray(adapter.capabilities)) return adapter as StorageAdapter
      }
      throw new Error(`Le fichier ${candidate} n'expose pas de fabrique d'adaptateur.`)
    } catch (error: any) {
      throw new StorageError(STORAGE_ERRORS.ADAPTER_INCOMPLETE, {
        file: candidate,
        message: error?.message ?? String(error),
        hint: "Générez le kit ORM Raiton et vérifiez le token du provider.",
      })
    }
  }
  return undefined
}

/** Idempotent module plugin: configures the kernel and publishes lifecycle events. */
@Plugin({name: "raiton-storage"})
export class StoragePlugin {
  async setup(scope: PluginScope): Promise<void> {
    const project = RaitonConfig.toObject() as Record<string, any>
    const input = await moduleConfig(project)
    const config = resolveStorageConfig(input)

    const configuredAdapter = await generatedAdapter(config, project)
    const adapter = configuredAdapter ?? getStorageAdapter()
    const kernel = new StorageKernel(config, {
      adapter,
      providers: getStorageProviders(),
      scanner: getStorageScanner(),
      vault: providedVault ?? undefined,
      secret: providedSecret ?? undefined,
    }).validate()
    lastKernel = kernel
    StorageRuntime.use(kernel)

    scope.addHook("onStart", async () => {
      await kernel.logEvent("StorageStarted", {
        capabilities: config.capabilities,
        adapter: kernel.adapter.name,
        provider: kernel.defaultProvider,
        contractVersion: CONTRACT_VERSION,
      }, {})
    })

    if (typeof (scope as any).use === "function") {
      ;(scope as any).use(async ({context, next}: any) => {
        context.state.storageModule = {
          name: "@raiton/storage",
          capabilities: config.capabilities,
          adapter: kernel.adapter.name,
          provider: kernel.defaultProvider,
        }
        return next()
      })
    }
  }
}

export async function storageHealth(
  kernel: StorageKernel | null = StorageRuntime.current,
): Promise<StorageHealthReport> {
  if (!kernel) {
    return {
      status: "unhealthy",
      mode: "single",
      adapter: "none",
      defaultProvider: "none",
      provider: "none",
      capabilities: [],
      contractVersion: CONTRACT_VERSION,
      migrations: {applied: 0, pending: ["kernel"]},
      counts: {
        buckets: 0,
        objects: 0,
        variants: 0,
        uploads: 0,
        multipart: 0,
        quotas: 0,
        scans: 0,
        lifecycleRules: 0,
      },
      checks: [{
        name: "kernel",
        status: "fail",
        message: "Kernel non configuré",
        remediation: "Montez StoragePlugin ou appelez StorageRuntime.use(kernel).",
      }],
    }
  }
  return kernel.health()
}
