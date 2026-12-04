import "reflect-metadata"
import {MemoryStorageAdapter} from "../source/adapters/memory.ts"
import {StorageKernel, StorageRuntime, createStorageKernel} from "../source/kernel.ts"
import {
  IMPLEMENTED_CAPABILITIES,
  type AntivirusScanner,
  type StorageAdapter,
  type StorageConfigInput,
  type StorageVaultHook,
} from "../source/types.ts"
import type {ProviderRegistry} from "../source/services/providers.ts"

export const TEST_SECRET = "raiton-storage-test-secret-0123456789"

export class TestClock {
  current: number

  constructor(start = Date.parse("2026-01-01T00:00:00.000Z")) {
    this.current = start
  }

  now = (): number => this.current

  advance(ms: number): number {
    this.current += ms
    return this.current
  }
}

export function config(input: StorageConfigInput = {}): StorageConfigInput {
  return {
    mode: "single",
    capabilities: [...IMPLEMENTED_CAPABILITIES],
    ...input,
  }
}

export interface KernelHarness {
  kernel: StorageKernel
  adapter: StorageAdapter
  clock: TestClock
}

export function makeKernel(
  input: StorageConfigInput = {},
  options: {
    adapter?: StorageAdapter
    clock?: TestClock
    secret?: string
    scanner?: AntivirusScanner
    providers?: ProviderRegistry
    vault?: StorageVaultHook
    emit?: (name: string, payload: Record<string, unknown>, context?: any) => Promise<void>
  } = {},
): KernelHarness {
  const adapter = options.adapter ?? new MemoryStorageAdapter()
  const clock = options.clock ?? new TestClock()
  const kernel = createStorageKernel(config(input), {
    adapter,
    secret: options.secret ?? TEST_SECRET,
    scanner: options.scanner,
    providers: options.providers,
    vault: options.vault,
    now: clock.now,
    emit: options.emit,
  })
  StorageRuntime.use(kernel)
  return {kernel, adapter, clock}
}

export function clean(): void {
  StorageRuntime.reset()
}

export function base64(value: string | Uint8Array): string {
  return Buffer.from(value).toString("base64")
}

export function text(value = "hello storage"): Uint8Array {
  return new TextEncoder().encode(value)
}

export const EICAR = "X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*"

export function pngBytes(payload = "fake-png"): Uint8Array {
  const magic = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const rest = new TextEncoder().encode(payload)
  const body = new Uint8Array(magic.byteLength + rest.byteLength)
  body.set(magic)
  body.set(rest, magic.byteLength)
  return body
}
