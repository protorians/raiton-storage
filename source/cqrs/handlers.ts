import {CommandHandler, QueryHandler} from "raiton/cqrs"
import {Hookable} from "raiton/framework"
import {StorageRuntime} from "../kernel.ts"
import type {
  BucketAccess,
  ImageVariantProfile,
  LifecycleAction,
  ObjectClassification,
  ObjectStatus,
  PresignOperation,
  QuotaScope,
  ScanStatus,
  StorageActor,
  VariantStatus,
} from "../types.ts"
import * as C from "./contracts.ts"

function kernel() {
  return StorageRuntime.require()
}

function actorOf(payload: Record<string, any>): StorageActor {
  return {
    actorId: payload.actorId,
    tenantId: payload.tenantId,
    correlationId: payload.correlationId,
  }
}

function bytes(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, "base64"))
}

// Buckets --------------------------------------------------------------------

@Hookable()
@CommandHandler(C.DeclareBucketCommand)
export class DeclareBucketHandler {
  async handle(message: any) {
    return kernel().buckets.declare({
      name: message.payload.name,
      provider: message.payload.provider,
      region: message.payload.region,
      access: message.payload.access as BucketAccess | undefined,
      versioning: message.payload.versioning,
      metadata: message.payload.metadata,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@QueryHandler(C.ListBucketsQuery)
export class ListBucketsHandler {
  async handle(message: any) {
    return kernel().buckets.list({
      provider: message.payload.provider,
      access: message.payload.access as BucketAccess | undefined,
      tenantId: message.payload.tenantId,
    })
  }
}

// Objects --------------------------------------------------------------------

@Hookable()
@QueryHandler(C.GetObjectQuery)
export class GetObjectHandler {
  async handle(message: any) {
    return kernel().uploads.getObject({
      bucket: message.payload.bucket,
      key: message.payload.key,
      objectId: message.payload.objectId,
      download: message.payload.download,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@QueryHandler(C.ListObjectsQuery)
export class ListObjectsHandler {
  async handle(message: any) {
    return kernel().uploads.listObjects({
      bucket: message.payload.bucket,
      prefix: message.payload.prefix,
      status: message.payload.status as ObjectStatus | undefined,
      contentType: message.payload.contentType,
      limit: message.payload.limit,
      tenantId: message.payload.tenantId,
    })
  }
}

@Hookable()
@CommandHandler(C.DeleteObjectCommand)
export class DeleteObjectHandler {
  async handle(message: any) {
    return kernel().uploads.deleteObject({
      objectId: message.payload.objectId,
      bucket: message.payload.bucket,
      key: message.payload.key,
      force: message.payload.force,
      reason: message.payload.reason,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@CommandHandler(C.ReleaseObjectCommand)
export class ReleaseObjectHandler {
  async handle(message: any) {
    return kernel().antivirus.release({
      objectId: message.payload.objectId,
      bucket: message.payload.bucket,
      key: message.payload.key,
      reason: message.payload.reason,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

// Presigned ------------------------------------------------------------------

@Hookable()
@CommandHandler(C.PresignCommand)
export class PresignHandler {
  async handle(message: any) {
    return kernel().presigned.issue({
      bucket: message.payload.bucket,
      key: message.payload.key,
      operation: message.payload.operation as PresignOperation | undefined,
      principalId: message.payload.principalId,
      contentType: message.payload.contentType,
      maxSize: message.payload.maxSize,
      ttlSeconds: message.payload.ttlSeconds,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@QueryHandler(C.VerifyPresignQuery)
export class VerifyPresignHandler {
  async handle(message: any) {
    return kernel().presigned.verify(message.payload.token, {
      operation: message.payload.operation as PresignOperation | undefined,
      principalId: message.payload.principalId,
      contentType: message.payload.contentType,
      size: message.payload.size,
      tenantId: message.payload.tenantId,
    })
  }
}

// Uploads --------------------------------------------------------------------

@Hookable()
@CommandHandler(C.CompleteUploadCommand)
export class CompleteUploadHandler {
  async handle(message: any) {
    return kernel().uploads.finalizeUpload({
      bucket: message.payload.bucket,
      key: message.payload.key,
      body: bytes(message.payload.body),
      contentType: message.payload.contentType,
      classification: message.payload.classification as ObjectClassification | undefined,
      metadata: message.payload.metadata,
      originalName: message.payload.originalName,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

// Multipart ------------------------------------------------------------------

@Hookable()
@CommandHandler(C.InitiateMultipartCommand)
export class InitiateMultipartHandler {
  async handle(message: any) {
    return kernel().multipart.initiate({
      bucket: message.payload.bucket,
      key: message.payload.key,
      contentType: message.payload.contentType,
      size: message.payload.size,
      principalId: message.payload.principalId,
      ttlSeconds: message.payload.ttlSeconds,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@CommandHandler(C.UploadPartCommand)
export class UploadPartHandler {
  async handle(message: any) {
    return kernel().multipart.uploadPart({
      uploadId: message.payload.uploadId,
      partNumber: message.payload.partNumber,
      body: bytes(message.payload.body),
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@CommandHandler(C.CompleteMultipartCommand)
export class CompleteMultipartHandler {
  async handle(message: any) {
    return kernel().multipart.complete({
      uploadId: message.payload.uploadId,
      parts: message.payload.parts,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@CommandHandler(C.AbortMultipartCommand)
export class AbortMultipartHandler {
  async handle(message: any) {
    return kernel().multipart.abort(
      message.payload.uploadId,
      message.payload.tenantId,
      actorOf(message.payload),
    )
  }
}

// Variants -------------------------------------------------------------------

@Hookable()
@CommandHandler(C.CreateVariantCommand)
export class CreateVariantHandler {
  async handle(message: any) {
    return kernel().images.create({
      bucket: message.payload.bucket,
      key: message.payload.key,
      objectId: message.payload.objectId,
      profile: message.payload.profile as string | ImageVariantProfile,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@QueryHandler(C.ListVariantsQuery)
export class ListVariantsHandler {
  async handle(message: any) {
    return kernel().images.list({
      objectId: message.payload.objectId,
      bucket: message.payload.bucket,
      status: message.payload.status as VariantStatus | undefined,
      tenantId: message.payload.tenantId,
    })
  }
}

// Quotas ---------------------------------------------------------------------

@Hookable()
@CommandHandler(C.DeclareQuotaCommand)
export class DeclareQuotaHandler {
  async handle(message: any) {
    return kernel().quotas.declare({
      scope: message.payload.scope as QuotaScope | undefined,
      principalId: message.payload.principalId,
      bucket: message.payload.bucket,
      maxBytes: message.payload.maxBytes,
      maxObjects: message.payload.maxObjects,
      maxBandwidthBytes: message.payload.maxBandwidthBytes,
      enforce: message.payload.enforce,
      metadata: message.payload.metadata,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@QueryHandler(C.QuotaMetricsQuery)
export class QuotaMetricsHandler {
  async handle(message: any) {
    return kernel().quotas.metrics(message.payload.tenantId)
  }
}

// Antivirus ------------------------------------------------------------------

@Hookable()
@CommandHandler(C.ScanCommand)
export class ScanHandler {
  async handle(message: any) {
    return kernel().antivirus.scanObject({
      objectId: message.payload.objectId,
      bucket: message.payload.bucket,
      key: message.payload.key,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@QueryHandler(C.ListScansQuery)
export class ListScansHandler {
  async handle(message: any) {
    return kernel().antivirus.list({
      objectId: message.payload.objectId,
      bucket: message.payload.bucket,
      status: message.payload.status as ScanStatus | undefined,
      tenantId: message.payload.tenantId,
    })
  }
}

// Lifecycle ------------------------------------------------------------------

@Hookable()
@CommandHandler(C.DeclareLifecycleCommand)
export class DeclareLifecycleHandler {
  async handle(message: any) {
    return kernel().lifecycle.declare({
      name: message.payload.name,
      bucket: message.payload.bucket,
      prefix: message.payload.prefix,
      action: message.payload.action as LifecycleAction | undefined,
      afterDays: message.payload.afterDays,
      transitionClass: message.payload.transitionClass,
      enabled: message.payload.enabled,
      referenceCheck: message.payload.referenceCheck,
      metadata: message.payload.metadata,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@CommandHandler(C.RunLifecycleCommand)
export class RunLifecycleHandler {
  async handle(message: any) {
    return kernel().lifecycle.run({
      ruleId: message.payload.ruleId,
      dryRun: message.payload.dryRun,
      tenantId: message.payload.tenantId,
      actor: actorOf(message.payload),
    })
  }
}

@Hookable()
@QueryHandler(C.ListLifecycleQuery)
export class ListLifecycleHandler {
  async handle(message: any) {
    return kernel().lifecycle.list({
      bucket: message.payload.bucket,
      enabled: message.payload.enabled,
      tenantId: message.payload.tenantId,
    })
  }
}

// Health ---------------------------------------------------------------------

@Hookable()
@QueryHandler(C.StorageHealthQuery)
export class StorageHealthHandler {
  async handle() {
    return kernel().health()
  }
}
