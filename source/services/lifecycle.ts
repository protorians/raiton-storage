import {randomUUID} from "node:crypto"
import type {
  DeclareLifecycleRuleInput,
  LifecycleAction,
  LifecycleFilter,
  LifecycleRule,
  LifecycleRuleResult,
  LifecycleRunResult,
  StorageAdapter,
  StorageConfig,
  StorageEventContext,
  StoredObject,
} from "../types.ts"
import {STORAGE_ERRORS, StorageError} from "../errors.ts"
import {StorageAuditService} from "./audit.ts"
import {StorageHookRegistry} from "./hooks.ts"
import {BucketService} from "./providers.ts"
import {assertCapability, assertTenant, requireTenantScope} from "./common.ts"

export interface LifecycleServiceOptions {
  audit: StorageAuditService
  hooks: StorageHookRegistry
  now?: () => number
  emit?: (name: string, payload: Record<string, unknown>, context?: StorageEventContext) => Promise<void>
}

const DAY = 86_400_000

export class LifecycleService {
  private readonly now: () => number
  private readonly emit: NonNullable<LifecycleServiceOptions["emit"]>

  constructor(
    private readonly adapter: StorageAdapter,
    private readonly buckets: BucketService,
    private readonly config: StorageConfig,
    private readonly options: LifecycleServiceOptions,
  ) {
    this.now = options.now ?? (() => Date.now())
    this.emit = options.emit ?? (async () => {})
  }

  async declare(input: DeclareLifecycleRuleInput): Promise<LifecycleRule> {
    assertCapability(this.config, "lifecycle")
    const tenantId = input.tenantId ?? input.actor?.tenantId
    requireTenantScope(this.config, tenantId)
    if (!input.name?.trim()) {
      throw new StorageError(STORAGE_ERRORS.LIFECYCLE_INVALID, {field: "name"})
    }
    const bucket = await this.buckets.get(input.bucket, tenantId)
    const action = input.action ?? this.config.lifecycle.defaultAction
    if (!["retention", "archive", "transition", "delete"].includes(action)) {
      throw new StorageError(STORAGE_ERRORS.LIFECYCLE_INVALID, {field: "action", value: action})
    }
    const afterDays = Number(input.afterDays ?? 30)
    if (!Number.isFinite(afterDays) || afterDays < 0 || afterDays > 36_500) {
      throw new StorageError(STORAGE_ERRORS.LIFECYCLE_INVALID, {field: "afterDays", value: input.afterDays})
    }
    if (action === "transition" && !input.transitionClass?.trim()) {
      throw new StorageError(STORAGE_ERRORS.LIFECYCLE_INVALID, {field: "transitionClass"})
    }
    const existing = await this.adapter.listLifecycleRules({tenantId, bucket: bucket.name})
    if (existing.length >= this.config.lifecycle.maxRules) {
      throw new StorageError(STORAGE_ERRORS.LIFECYCLE_INVALID, {
        field: "rules",
        max: this.config.lifecycle.maxRules,
      })
    }
    const timestamp = new Date(this.now()).toISOString()
    const rule: LifecycleRule = {
      id: randomUUID(),
      tenantId: bucket.tenantId,
      name: input.name.trim(),
      bucket: bucket.name,
      prefix: input.prefix,
      action,
      afterDays,
      transitionClass: input.transitionClass,
      enabled: input.enabled ?? true,
      referenceCheck: input.referenceCheck ?? this.config.lifecycle.requireReferenceCheck,
      metadata: input.metadata,
      createdAt: timestamp,
      updatedAt: timestamp,
    }
    await this.adapter.createLifecycleRule(rule)
    await this.options.audit.record({
      action: "lifecycle.declare",
      outcome: "success",
      resourceType: "lifecycle-rule",
      resourceId: rule.id,
      actor: input.actor ?? {tenantId},
      context: {name: rule.name, bucket: rule.bucket, action, afterDays, prefix: rule.prefix},
    })
    return rule
  }

  async list(filter: LifecycleFilter = {}): Promise<LifecycleRule[]> {
    assertCapability(this.config, "lifecycle")
    requireTenantScope(this.config, filter.tenantId)
    return this.adapter.listLifecycleRules(filter)
  }

  async get(id: string, tenantId?: string): Promise<LifecycleRule> {
    assertCapability(this.config, "lifecycle")
    const rule = await this.adapter.getLifecycleRule(id)
    if (!rule) throw new StorageError(STORAGE_ERRORS.LIFECYCLE_RULE_NOT_FOUND, {ruleId: id})
    assertTenant(rule.tenantId, tenantId)
    return rule
  }

  async due(now = this.now(), filter: LifecycleFilter = {}): Promise<Array<{rule: LifecycleRule; object: StoredObject}>> {
    assertCapability(this.config, "lifecycle")
    const rules = await this.adapter.listLifecycleRules({...filter, enabled: true})
    const due: Array<{rule: LifecycleRule; object: StoredObject}> = []
    for (const rule of rules) {
      const objects = await this.adapter.listObjects({tenantId: rule.tenantId, bucket: rule.bucket, prefix: rule.prefix})
      for (const object of objects) {
        if (object.status === "deleted" || object.status === "pending" || object.status === "quarantined") continue
        if (Date.parse(object.createdAt) + rule.afterDays * DAY > now) continue
        due.push({rule, object})
      }
    }
    return due
  }

  async run(options: {now?: number; dryRun?: boolean; tenantId?: string; actor?: StorageEventContext; ruleId?: string} = {}): Promise<LifecycleRunResult> {
    assertCapability(this.config, "lifecycle")
    requireTenantScope(this.config, options.tenantId)
    const now = options.now ?? this.now()
    const dryRun = options.dryRun ?? this.config.lifecycle.dryRun
    const rules = options.ruleId
      ? [await this.get(options.ruleId, options.tenantId)]
      : await this.adapter.listLifecycleRules({
          tenantId: options.tenantId,
          enabled: true,
        })
    const results: LifecycleRuleResult[] = []
    for (const rule of rules) {
      if (!rule.enabled) continue
      const result: LifecycleRuleResult = {
        ruleId: rule.id,
        bucket: rule.bucket,
        action: rule.action,
        evaluated: 0,
        executed: 0,
        skipped: 0,
        conflicts: 0,
        objects: [],
        dryRun,
      }
      const objects = await this.adapter.listObjects({tenantId: rule.tenantId, bucket: rule.bucket, prefix: rule.prefix})
      for (const object of objects) {
        if (object.status === "deleted" || object.status === "pending" || object.status === "quarantined") continue
        if (Date.parse(object.createdAt) + rule.afterDays * DAY > now) continue
        result.evaluated += 1
        if (rule.referenceCheck) {
          const references = await this.options.hooks.checkReferences({
            object,
            rule,
            tenantId: object.tenantId,
            actorId: options.actor?.actorId,
          })
          if (references.references > 0) {
            result.conflicts += 1
            result.skipped += 1
            await this.options.audit.record({
              action: "lifecycle.skip",
              outcome: "denied",
              resourceType: "object",
              resourceId: object.id,
              actor: options.actor ?? {tenantId: object.tenantId},
              context: {ruleId: rule.id, action: rule.action, references: references.references, modules: references.modules},
            })
            continue
          }
        }
        if (!dryRun) {
          await this.apply(rule, object, now, options.actor)
        }
        result.executed += 1
        result.objects.push(object.id)
        if (rule.action === "delete") {
          object.status = "deleted"
          object.deletedAt = new Date(now).toISOString()
        }
        await this.options.audit.record({
          action: "lifecycle.run",
          outcome: "success",
          resourceType: "object",
          resourceId: object.id,
          actor: options.actor ?? {tenantId: object.tenantId},
          context: {ruleId: rule.id, action: rule.action, key: object.key, dryRun},
        })
        await this.emit("StorageLifecycleExecuted", {
          ruleId: rule.id,
          bucket: rule.bucket,
          action: rule.action,
          objectId: object.id,
          key: object.key,
          status: dryRun ? "planned" : "executed",
          dryRun,
        }, options.actor ?? {tenantId: object.tenantId})
      }
      results.push(result)
    }
    return {
      rules: rules.length,
      evaluated: results.reduce((sum, item) => sum + item.evaluated, 0),
      executed: results.reduce((sum, item) => sum + item.executed, 0),
      skipped: results.reduce((sum, item) => sum + item.skipped, 0),
      conflicts: results.reduce((sum, item) => sum + item.conflicts, 0),
      results,
    }
  }

  async apply(
    rule: LifecycleRule,
    object: StoredObject,
    now: number,
    actor?: StorageEventContext,
  ): Promise<StoredObject> {
    const timestamp = new Date(now).toISOString()
    if (rule.action === "delete") {
      const variants = await this.adapter.listVariants({objectId: object.id, tenantId: object.tenantId})
      for (const variant of variants) await this.adapter.deleteVariant(variant.id)
      await this.buckets.deleteBytes(object)
      object.status = "deleted"
      object.deletedAt = timestamp
      object.updatedAt = timestamp
      await this.adapter.updateObject(object)
      await this.options.audit.record({
        action: "object.delete",
        outcome: "success",
        resourceType: "object",
        resourceId: object.id,
        actor: actor ?? {tenantId: object.tenantId},
        context: {bucket: object.bucket, key: object.key, variants: variants.length, lifecycleRuleId: rule.id},
      })
      await this.emit("StorageObjectDeleted", {
        objectId: object.id,
        bucket: object.bucket,
        key: object.key,
        variants: variants.length,
        reason: `lifecycle:${rule.id}`,
      }, actor ?? {tenantId: object.tenantId})
      return object
    }
    if (rule.action === "archive") {
      object.status = "archived"
    } else if (rule.action === "transition") {
      object.storageClass = rule.transitionClass ?? "STANDARD_IA"
    } else {
      object.retentionUntil = new Date(Date.parse(object.createdAt) + rule.afterDays * DAY).toISOString()
      object.metadata = {...object.metadata, retainedBy: rule.id}
    }
    object.updatedAt = timestamp
    await this.adapter.updateObject(object)
    return object
  }
}
