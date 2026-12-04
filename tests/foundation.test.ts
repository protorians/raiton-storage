import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import {
  CAPABILITIES,
  CAPABILITY_DEFINITIONS,
  IMPLEMENTED_CAPABILITIES,
  MemoryStorageAdapter,
} from "../source/index.ts"
import {DEFAULT_STORAGE_CONFIG, resolveStorageConfig} from "../source/config.ts"
import {STORAGE_ERRORS, StorageError} from "../source/errors.ts"
import {createStorageKernel} from "../source/kernel.ts"
import {clean, config, makeKernel} from "./helpers.ts"

afterEach(() => clean())

describe("storage foundation", () => {
  it("resolves safe defaults and all implemented capabilities", () => {
    const resolved = resolveStorageConfig({})
    expect(resolved.mode).toBe("single")
    expect(resolved.capabilities).toEqual([...IMPLEMENTED_CAPABILITIES])
    expect(resolved.providers.default).toBe("memory")
    expect(resolved.providers.list.memory.kind).toBe("memory")
    expect(resolved.presign.requireSecret).toBe(false)
    expect(resolved.presign.ttlSeconds).toBe(900)
    expect(resolved.limits.maxUploadBytes).toBe(104_857_600)
    expect(resolved.quotas.enforce).toBe(true)
    expect(resolved.antivirus.engine).toBe("deterministic")
    expect(resolved.lifecycle.defaultAction).toBe("archive")
    expect(DEFAULT_STORAGE_CONFIG.persistence.dialect).toBe("postgres")
    expect(CAPABILITIES.length).toBe(8)
  })

  it("normalizes codes and aliases and pulls dependencies in", () => {
    const resolved = resolveStorageConfig({capabilities: ["003", "images"]})
    expect(resolved.capabilities).toEqual([
      "foundation",
      "providers",
      "presigned",
      "images",
    ])
  })

  it("rejects unknown capabilities and invalid dependencies", () => {
    expect(() => resolveStorageConfig({capabilities: ["nope"]})).toThrow(StorageError)
    try {
      resolveStorageConfig({capabilities: ["nope"]})
    } catch (error) {
      expect((error as StorageError).code).toBe(STORAGE_ERRORS.CAPABILITY_UNKNOWN.code)
    }
  })

  it("validates ranges, providers and credentials configuration", () => {
    expect(() => resolveStorageConfig({limits: {maxUploadBytes: 0}})).toThrow(StorageError)
    expect(() => resolveStorageConfig({presign: {ttlSeconds: 0}})).toThrow(StorageError)
    expect(() => resolveStorageConfig({presign: {maxTtlSeconds: 10, ttlSeconds: 20}})).toThrow(StorageError)
    expect(() => resolveStorageConfig({quotas: {defaultMaxBytes: -1}})).toThrow(StorageError)
    expect(() => resolveStorageConfig({persistence: {dialect: "oracle" as any}})).toThrow(StorageError)
    expect(() => resolveStorageConfig({providers: {default: "missing"}})).toThrow(StorageError)
    expect(() => resolveStorageConfig({
      providers: {default: "remote", list: {remote: {kind: "s3", bucket: "media"}}},
    })).not.toThrow()
  })

  it("validates declared buckets and resolves their provider", () => {
    const resolved = resolveStorageConfig({
      buckets: [{name: "assets"}, {name: "media", access: "signed"}],
    })
    expect(resolved.buckets.length).toBe(2)
    expect(resolved.buckets[0]?.provider).toBe("memory")
    expect(resolved.buckets[1]?.access).toBe("signed")
    expect(() => resolveStorageConfig({buckets: [{name: "Bad Name"}]})).toThrow(StorageError)
    expect(() => resolveStorageConfig({buckets: [{name: "assets", provider: "missing"}]})).toThrow(StorageError)
    expect(() => resolveStorageConfig({buckets: [{name: "assets"}, {name: "assets"}]})).toThrow(StorageError)
  })

  it("refuses an incomplete adapter before the first request", () => {
    const adapter = new MemoryStorageAdapter()
    ;(adapter as any).capabilities = ["foundation", "providers"]
    expect(() => createStorageKernel(config(), {
      adapter,
      secret: "0123456789abcdef",
    })).toThrow(StorageError)
  })

  it("refuses an ephemeral presign secret in required mode", () => {
    expect(() => createStorageKernel(config({
      presign: {requireSecret: true, secretEnv: "RAITON_STORAGE_TEST_MISSING_SECRET"},
    }), {
      adapter: new MemoryStorageAdapter(),
    })).toThrow(StorageError)
  })

  it("refuses a remote provider without credentials", () => {
    expect(() => createStorageKernel(config({
      providers: {
        default: "remote",
        list: {
          remote: {
            kind: "s3",
            bucket: "media",
            accessKeyEnv: "RAITON_STORAGE_TEST_MISSING_ACCESS",
            secretKeyEnv: "RAITON_STORAGE_TEST_MISSING_SECRET",
          },
        },
      },
    }), {
      adapter: new MemoryStorageAdapter(),
      secret: "0123456789abcdef",
    })).toThrow(StorageError)
  })

  it("reports a healthy diagnostic", async () => {
    const {kernel} = makeKernel()
    const health = await kernel.health()
    expect(health.status).toBe("healthy")
    expect(health.adapter).toBe("memory")
    expect(health.defaultProvider).toBe("memory")
    expect(health.provider).toBe("memory")
    expect(health.capabilities).toEqual([...IMPLEMENTED_CAPABILITIES])
    expect(health.counts.buckets).toBe(0)
    expect(health.checks.every(check => check.status !== "fail")).toBe(true)
  })

  it("emits started events through the runtime", async () => {
    const {kernel} = makeKernel()
    const events: string[] = []
    kernel.on("StorageStarted", (_name, payload) => {
      events.push(String(payload.eventId))
    })
    await kernel.logEvent("StorageStarted", {capabilities: config().capabilities})
    expect(events.length).toBe(1)
  })

  it("declares routes, commands, MCP tools and events per capability", () => {
    for (const definition of CAPABILITY_DEFINITIONS) {
      expect(definition.routes.length).toBeGreaterThan(0)
      expect(definition.commands.length).toBeGreaterThan(0)
      expect(Array.isArray(definition.mcpTools)).toBe(true)
      expect(definition.events.length).toBeGreaterThan(0)
    }
    expect(CAPABILITY_DEFINITIONS.find(item => item.id === "presigned")?.mcpTools).toContain("storage.presign")
  })

  it("supports multi-tenant configuration", () => {
    const resolved = resolveStorageConfig({mode: "multi"})
    expect(resolved.mode).toBe("multi")
  })
})
