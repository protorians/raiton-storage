import {randomUUID} from "node:crypto"
import type {
  CreateVariantInput,
  ImageFormat,
  ImageMetadata,
  ImageVariantProfile,
  StorageAdapter,
  StorageConfig,
  StorageEventContext,
  StoredObject,
  Variant,
  VariantFilter,
  VariantPlan,
} from "../types.ts"
import {STORAGE_ERRORS, StorageError} from "../errors.ts"
import {StorageAuditService} from "./audit.ts"
import {BucketService, sha256} from "./providers.ts"
import {assertCapability, assertTenant, requireTenantScope} from "./common.ts"

export interface ImageServiceOptions {
  audit: StorageAuditService
  now?: () => number
  emit?: (name: string, payload: Record<string, unknown>, context?: StorageEventContext) => Promise<void>
}

const MAGIC: Array<{format: ImageFormat; bytes: number[]; offset?: number}> = [
  {format: "png", bytes: [0x89, 0x50, 0x4e, 0x47]},
  {format: "jpeg", bytes: [0xff, 0xd8, 0xff]},
  {format: "gif", bytes: [0x47, 0x49, 0x46, 0x38]},
  {format: "webp", bytes: [0x57, 0x45, 0x42, 0x50], offset: 8},
]

export function detectImageFormat(body: Uint8Array): ImageFormat | null {
  for (const signature of MAGIC) {
    const offset = signature.offset ?? 0
    if (body.byteLength < offset + signature.bytes.length) continue
    if (signature.bytes.every((value, index) => body[offset + index] === value)) return signature.format
  }
  return null
}

export function formatFromContentType(contentType: string): ImageFormat | null {
  const subtype = contentType.toLowerCase().split("/")[1]?.split(";")[0]?.trim()
  if (!subtype) return null
  if (subtype === "jpg") return "jpeg"
  if (subtype === "svg+xml") return null
  return (["jpeg", "png", "webp", "avif", "gif"] as string[]).includes(subtype)
    ? subtype as ImageFormat
    : null
}

export class ImageService {
  private readonly now: () => number
  private readonly emit: NonNullable<ImageServiceOptions["emit"]>

  constructor(
    private readonly adapter: StorageAdapter,
    private readonly buckets: BucketService,
    private readonly config: StorageConfig,
    private readonly options: ImageServiceOptions,
  ) {
    this.now = options.now ?? (() => Date.now())
    this.emit = options.emit ?? (async () => {})
  }

  validate(input: ImageMetadata): {valid: boolean; metadata: ImageMetadata; reason?: string} {
    if (!input.contentType.toLowerCase().startsWith("image/")) {
      return {valid: false, metadata: input, reason: "Le contenu n'est pas une image."}
    }
    const format = input.format ?? formatFromContentType(input.contentType)
    if (!format) return {valid: false, metadata: input, reason: "Format d'image inconnu."}
    if (!this.config.images.enabledFormats.includes(format)) {
      return {valid: false, metadata: {...input, format}, reason: `Format ${format} désactivé.`}
    }
    if (input.size <= 0) return {valid: false, metadata: input, reason: "Image vide."}
    if (input.width !== undefined && (input.width < 1 || input.width > this.config.images.maxDimension)) {
      return {valid: false, metadata: {...input, format}, reason: "Largeur hors bornes."}
    }
    if (input.height !== undefined && (input.height < 1 || input.height > this.config.images.maxDimension)) {
      return {valid: false, metadata: {...input, format}, reason: "Hauteur hors bornes."}
    }
    return {valid: true, metadata: {...input, format}}
  }

  plan(key: string, metadata: ImageMetadata, profile: ImageVariantProfile): VariantPlan {
    const targetWidth = Math.max(1, Math.round(profile.width))
    const targetHeight = Math.max(1, Math.round(profile.height ?? profile.width))
    const fit = profile.fit ?? "inside"
    const sourceWidth = metadata.width && metadata.width > 0 ? metadata.width : targetWidth
    const sourceHeight = metadata.height && metadata.height > 0 ? metadata.height : targetHeight
    let width = targetWidth
    let height = targetHeight
    if (fit !== "cover") {
      const scale = Math.min(targetWidth / sourceWidth, targetHeight / sourceHeight)
      width = Math.max(1, Math.round(sourceWidth * scale))
      height = Math.max(1, Math.round(sourceHeight * scale))
    }
    const format = profile.format ?? "webp"
    const quality = profile.quality ?? this.config.images.defaultQuality
    return {
      name: profile.name,
      key: `${key}.${profile.name}.${width}x${height}.${format}`,
      width,
      height,
      fit,
      format,
      quality,
      stripExif: profile.stripExif ?? this.config.images.stripExif,
    }
  }

  plans(key: string, metadata: ImageMetadata, profiles: ImageVariantProfile[] = this.config.images.variants): VariantPlan[] {
    return profiles.slice(0, this.config.limits.maxVariants).map(profile => this.plan(key, metadata, profile))
  }

  /** Create deterministic variant metadata for an image object. */
  async createForObject(object: StoredObject, profiles: ImageVariantProfile[] = this.config.images.variants): Promise<Variant[]> {
    if (!this.config.capabilities.includes("images")) return []
    const format = formatFromContentType(object.contentType)
    if (!format) return []
    const metadata: ImageMetadata = {contentType: object.contentType, size: object.size, format}
    const validation = this.validate(metadata)
    if (!validation.valid) {
      throw new StorageError(STORAGE_ERRORS.VARIANT_INVALID, {message: validation.reason})
    }
    const variants: Variant[] = []
    for (const plan of this.plans(object.key, metadata, profiles)) {
      const existing = (await this.adapter.listVariants({objectId: object.id, tenantId: object.tenantId}))
        .find(variant => variant.key === plan.key)
      if (existing) {
        variants.push(existing)
        continue
      }
      const timestamp = new Date(this.now()).toISOString()
      const variant: Variant = {
        id: randomUUID(),
        tenantId: object.tenantId,
        objectId: object.id,
        bucket: object.bucket,
        key: plan.key,
        sourceKey: object.key,
        name: plan.name,
        width: plan.width,
        height: plan.height,
        fit: plan.fit,
        format: plan.format,
        quality: plan.quality,
        contentType: `image/${plan.format}`,
        size: 0,
        hash: sha256(`${object.hash}:${plan.key}`),
        status: "planned",
        stripExif: plan.stripExif,
        metadata: {
          source: object.id,
          transform: {width: plan.width, height: plan.height, fit: plan.fit, format: plan.format, quality: plan.quality},
          exif: plan.stripExif ? "stripped" : "preserved",
        },
        createdAt: timestamp,
        updatedAt: timestamp,
      }
      await this.adapter.createVariant(variant)
      await this.options.audit.record({
        action: "variant.create",
        outcome: "success",
        resourceType: "variant",
        resourceId: variant.id,
        actor: {tenantId: object.tenantId},
        context: {objectId: object.id, key: variant.key, format: variant.format, stripExif: variant.stripExif},
      })
      await this.emit("StorageVariantCreated", {
        variantId: variant.id,
        objectId: object.id,
        bucket: object.bucket,
        key: variant.key,
        format: variant.format,
        width: variant.width,
        height: variant.height,
      }, {tenantId: object.tenantId})
      variants.push(variant)
    }
    return variants
  }

  async create(input: CreateVariantInput): Promise<Variant> {
    assertCapability(this.config, "images")
    const object = await this.buckets.resolveObject({
      bucket: input.bucket,
      key: input.key,
      objectId: input.objectId,
      tenantId: input.tenantId,
    })
    assertTenant(object.tenantId, input.tenantId)
    if (object.status !== "available" && object.status !== "archived") {
      throw new StorageError(STORAGE_ERRORS.OBJECT_NOT_AVAILABLE, {objectId: object.id})
    }
    const profile = typeof input.profile === "string"
      ? this.config.images.variants.find(item => item.name === input.profile)
      : input.profile
    if (!profile) throw new StorageError(STORAGE_ERRORS.VARIANT_INVALID, {profile: input.profile})
    const variants = await this.createForObject(object, [profile])
    if (variants.length === 0) throw new StorageError(STORAGE_ERRORS.VARIANT_INVALID, {objectId: object.id})
    return variants[0]
  }

  async list(filter: VariantFilter = {}): Promise<Variant[]> {
    assertCapability(this.config, "images")
    requireTenantScope(this.config, filter.tenantId)
    return this.adapter.listVariants(filter)
  }

  async get(id: string, tenantId?: string): Promise<Variant> {
    assertCapability(this.config, "images")
    const variant = await this.adapter.getVariant(id)
    if (!variant) throw new StorageError(STORAGE_ERRORS.VARIANT_NOT_FOUND, {variantId: id})
    assertTenant(variant.tenantId, tenantId)
    return variant
  }
}
