import "reflect-metadata"
import type {LifecycleAction, ObjectClassification} from "./types.ts"

export interface BucketBoundOptions {
  bucket: string
  key?: string
}

export interface BucketBoundFieldMetadata extends BucketBoundOptions {
  property: string
}

const BUCKET_METADATA = Symbol.for("@raiton/storage:bucket-fields")

/** Mark a field as the storage key bound to a bucket. Metadata only. */
export function BucketBound(options: BucketBoundOptions): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    if (typeof propertyKey !== "string") return
    const fields = bucketBoundFields(target.constructor)
    fields[propertyKey] = {...options, property: propertyKey}
    Reflect.defineMetadata(BUCKET_METADATA, fields, target.constructor)
  }
}

export function bucketBoundFields(target: Function): Record<string, BucketBoundFieldMetadata> {
  return {...(Reflect.getMetadata(BUCKET_METADATA, target) ?? {})}
}

export interface RetainedObjectOptions {
  rule?: string
  days: number
  action?: LifecycleAction
}

export interface RetainedObjectFieldMetadata extends RetainedObjectOptions {
  property: string
}

const RETAINED_METADATA = Symbol.for("@raiton/storage:retained-fields")

/** Declare lifecycle semantics consumed by generated adapters and jobs. */
export function Retained(options: RetainedObjectOptions): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    if (typeof propertyKey !== "string") return
    const fields = retainedObjectFields(target.constructor)
    fields[propertyKey] = {...options, property: propertyKey}
    Reflect.defineMetadata(RETAINED_METADATA, fields, target.constructor)
  }
}

export function retainedObjectFields(target: Function): Record<string, RetainedObjectFieldMetadata> {
  return {...(Reflect.getMetadata(RETAINED_METADATA, target) ?? {})}
}

export interface SensitiveObjectOptions {
  classification: ObjectClassification
  encrypted?: boolean
  stripMetadata?: boolean
}

export interface SensitiveObjectFieldMetadata extends SensitiveObjectOptions {
  property: string
}

const SENSITIVE_METADATA = Symbol.for("@raiton/storage:sensitive-fields")

/** Mark an object key as sensitive so classification and EXIF policies apply. */
export function SensitiveObject(options: SensitiveObjectOptions): PropertyDecorator {
  return (target: object, propertyKey: string | symbol) => {
    if (typeof propertyKey !== "string") return
    const fields = sensitiveObjectFields(target.constructor)
    fields[propertyKey] = {
      encrypted: true,
      stripMetadata: true,
      ...options,
      property: propertyKey,
    }
    Reflect.defineMetadata(SENSITIVE_METADATA, fields, target.constructor)
  }
}

export function sensitiveObjectFields(target: Function): Record<string, SensitiveObjectFieldMetadata> {
  return {...(Reflect.getMetadata(SENSITIVE_METADATA, target) ?? {})}
}

export function hasSensitiveObjects(target: Function): boolean {
  return Object.keys(sensitiveObjectFields(target)).length > 0
}

export function sensitiveObject(target: Function, property: string): SensitiveObjectFieldMetadata | null {
  return sensitiveObjectFields(target)[property] ?? null
}
