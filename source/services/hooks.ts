import type {
  ReferenceCheckInput,
  ReferenceCheckResult,
  StorageComplianceHook,
  StorageModuleHooks,
  StorageVaultHook,
} from "../types.ts"

/**
 * Registry of reference checks exposed by instrumented modules.
 *
 * The storage core never scans arbitrary databases: a module declares whether
 * one of its resources references a stored object. Registration is idempotent
 * per module name, which makes hot reload safe.
 */
export class StorageHookRegistry {
  private readonly hooks = new Map<string, StorageModuleHooks>()

  register(hooks: StorageModuleHooks): () => void {
    const module = String(hooks.module ?? "").trim()
    if (!module) throw new Error("StorageModuleHooks.module is required")
    this.hooks.set(module, hooks)
    return () => {
      if (this.hooks.get(module) === hooks) this.hooks.delete(module)
    }
  }

  unregister(module: string): boolean {
    return this.hooks.delete(module)
  }

  get(module: string): StorageModuleHooks | null {
    return this.hooks.get(module) ?? null
  }

  list(): StorageModuleHooks[] {
    return [...this.hooks.values()]
  }

  has(module: string): boolean {
    return this.hooks.has(module)
  }

  clear(): void {
    this.hooks.clear()
  }

  async checkReferences(input: ReferenceCheckInput): Promise<{references: number; modules: string[]; reasons: string[]}> {
    let references = 0
    const modules: string[] = []
    const reasons: string[] = []
    for (const hook of this.hooks.values()) {
      if (!hook.references) continue
      const result: ReferenceCheckResult = await hook.references(input)
      if (!result.referenced) continue
      references += Math.max(1, result.count ?? 1)
      modules.push(result.module ?? hook.module)
      if (result.reason) reasons.push(result.reason)
    }
    return {references, modules, reasons}
  }

  async notifyClassification(input: {object: ReferenceCheckInput["object"]; tenantId?: string; actorId?: string}): Promise<string[]> {
    const targets: string[] = []
    for (const hook of this.hooks.values()) {
      if (!hook.classify) continue
      await hook.classify(input)
      targets.push(hook.module)
    }
    return targets
  }

  async notifyEvidence(entry: Parameters<NonNullable<StorageModuleHooks["evidence"]>>[0]): Promise<void> {
    for (const hook of this.hooks.values()) {
      if (hook.evidence) await hook.evidence(entry)
    }
  }
}

export interface StorageIntegrationHooks {
  vault?: StorageVaultHook
  compliance?: StorageComplianceHook
}
