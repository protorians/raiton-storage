import type {CapabilityId, StorageConfig, StorageEventContext} from "../types.ts"
import {STORAGE_ERRORS, StorageError} from "../errors.ts"

export function assertCapability(config: StorageConfig, capability: CapabilityId): void {
  if (!config.capabilities.includes(capability)) {
    throw new StorageError(STORAGE_ERRORS.CAPABILITY_DISABLED, {capability})
  }
}

export function requireTenantScope(config: StorageConfig, tenantId: string | undefined): void {
  if (config.mode === "multi" && !tenantId?.trim()) {
    throw new StorageError(STORAGE_ERRORS.TENANT_REQUIRED, {
      hint: "Le mode multi-tenant exige un tenant explicite.",
    })
  }
}

/** Fail closed: a record from another tenant is indistinguishable from a missing one. */
export function assertTenant(recordTenant: string | undefined, requested: string | undefined): void {
  if (recordTenant !== undefined && requested !== undefined && recordTenant !== requested) {
    throw new StorageError(STORAGE_ERRORS.TENANT_FORBIDDEN, {resource: "storage"})
  }
  if (recordTenant !== undefined && requested === undefined) {
    throw new StorageError(STORAGE_ERRORS.TENANT_REQUIRED, {resource: "storage"})
  }
}

export function contextOf(actor?: StorageEventContext & {tenantId?: string}): StorageEventContext {
  return {
    tenantId: actor?.tenantId,
    actorId: actor?.actorId,
    correlationId: actor?.correlationId,
  }
}

export function nowIso(now: () => number): string {
  return new Date(now()).toISOString()
}
