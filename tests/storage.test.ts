import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {STORAGE_ERRORS, StorageError} from "../source/errors.ts"
import {LocalStorageProvider} from "../source/services/providers.ts"
import {EICAR, clean, makeKernel, pngBytes, text} from "./helpers.ts"

const directories: string[] = []

afterEach(() => {
  clean()
  for (const directory of directories.splice(0)) {
    fs.rmSync(directory, {recursive: true, force: true})
  }
})

async function bucket(kernel: any, name = "assets", tenantId?: string) {
  return kernel.buckets.declare({name, tenantId})
}

describe("storage security and capabilities", () => {
  it("bounds, signs and expires presigned URLs", async () => {
    const {kernel, clock} = makeKernel()
    await bucket(kernel, "assets", "t1")

    const url = await kernel.presigned.issue({
      bucket: "assets",
      key: "docs/a.txt",
      operation: "put",
      principalId: "u1",
      contentType: "text/plain",
      maxSize: 100,
      ttlSeconds: 60,
      tenantId: "t1",
    })
    expect(url.url).toContain("token=")
    expect(url.maxSize).toBe(100)

    const payload = kernel.presigned.verify(url.token, {
      operation: "put",
      tenantId: "t1",
      principalId: "u1",
      contentType: "text/plain",
      size: 50,
    })
    expect(payload.key).toBe("docs/a.txt")
    expect(payload.bucket).toBe("assets")

    expect(() => kernel.presigned.verify(url.token, {operation: "get", tenantId: "t1"})).toThrow(StorageError)
    expect(() => kernel.presigned.verify(url.token, {operation: "put", tenantId: "t2"})).toThrow(StorageError)
    expect(() => kernel.presigned.verify(url.token, {operation: "put", tenantId: "t1", size: 101})).toThrow(StorageError)

    const [encoded, signature] = url.token.split(".", 2)
    const tampered = `${encoded}.${signature!.slice(0, -1)}${signature!.endsWith("A") ? "B" : "A"}`
    expect(() => kernel.presigned.verify(tampered, {tenantId: "t1"})).toThrow(StorageError)

    clock.advance(61_000)
    try {
      kernel.presigned.verify(url.token, {tenantId: "t1"})
      throw new Error("expected expiry")
    } catch (error) {
      expect((error as StorageError).code).toBe(STORAGE_ERRORS.PRESIGN_EXPIRED.code)
    }
  })

  it("enforces byte, object and bandwidth quotas with explicit dimensions", async () => {
    const {kernel} = makeKernel()
    await bucket(kernel, "assets", "t1")
    await kernel.quotas.declare({
      scope: "tenant",
      tenantId: "t1",
      maxBytes: 1000,
      maxObjects: 1,
      maxBandwidthBytes: 0,
    })

    await kernel.uploads.finalizeUpload({
      bucket: "assets",
      key: "one.txt",
      body: text("first"),
      contentType: "text/plain",
      tenantId: "t1",
    })

    try {
      await kernel.uploads.finalizeUpload({
        bucket: "assets",
        key: "two.txt",
        body: text("second"),
        contentType: "text/plain",
        tenantId: "t1",
      })
      throw new Error("expected quota refusal")
    } catch (error) {
      const normalized = error as StorageError
      expect(normalized.code).toBe(STORAGE_ERRORS.QUOTA_EXCEEDED.code)
      expect(normalized.details.dimension).toBe("objects")
    }

    const usage = await kernel.quotas.usage("t1")
    expect(usage.objects).toBe(1)
    expect(usage.bytes).toBeGreaterThan(0)
  })

  it("enforces bandwidth quotas on downloads", async () => {
    const {kernel} = makeKernel()
    await bucket(kernel, "assets", "t1")
    await kernel.quotas.declare({
      scope: "bucket",
      tenantId: "t1",
      bucket: "assets",
      maxBytes: 0,
      maxObjects: 0,
      maxBandwidthBytes: 4,
    })
    await kernel.uploads.finalizeUpload({
      bucket: "assets",
      key: "large.txt",
      body: text("more than four bytes"),
      contentType: "text/plain",
      tenantId: "t1",
    })
    try {
      await kernel.uploads.getObject({bucket: "assets", key: "large.txt", tenantId: "t1", download: true})
      throw new Error("expected bandwidth refusal")
    } catch (error) {
      const normalized = error as StorageError
      expect(normalized.code).toBe(STORAGE_ERRORS.QUOTA_EXCEEDED.code)
      expect(normalized.details.dimension).toBe("bandwidth")
    }
  })

  it("supports resumable multipart uploads with idempotent completion", async () => {
    const {kernel} = makeKernel({limits: {minPartSizeBytes: 4}})
    await bucket(kernel, "assets", "t1")

    const multipart = await kernel.multipart.initiate({
      bucket: "assets",
      key: "big.bin",
      contentType: "application/octet-stream",
      tenantId: "t1",
    })
    await kernel.multipart.uploadPart({
      uploadId: multipart.id,
      partNumber: 1,
      body: text("aaaa"),
      tenantId: "t1",
    })
    await kernel.multipart.uploadPart({
      uploadId: multipart.id,
      partNumber: 2,
      body: text("bbbb"),
      tenantId: "t1",
    })
    const object = await kernel.multipart.complete({uploadId: multipart.id, tenantId: "t1"})
    expect(object.size).toBe(8)

    const again = await kernel.multipart.complete({uploadId: multipart.id, tenantId: "t1"})
    expect(again.id).toBe(object.id)

    const tooSmall = await kernel.multipart.initiate({
      bucket: "assets",
      key: "small.bin",
      contentType: "application/octet-stream",
      tenantId: "t1",
    })
    try {
      await kernel.multipart.uploadPart({
        uploadId: tooSmall.id,
        partNumber: 1,
        body: text("x"),
        tenantId: "t1",
      })
      throw new Error("expected part refusal")
    } catch (error) {
      expect((error as StorageError).code).toBe(STORAGE_ERRORS.MULTIPART_PART_TOO_SMALL.code)
    }

    const expiring = await kernel.multipart.initiate({
      bucket: "assets",
      key: "expired.bin",
      contentType: "application/octet-stream",
      ttlSeconds: 60,
      tenantId: "t1",
    })
    expect(expiring.status).toBe("initiated")
  })

  it("cleans up expired multipart uploads", async () => {
    const {kernel, clock} = makeKernel()
    await bucket(kernel, "assets", "t1")
    await kernel.multipart.initiate({
      bucket: "assets",
      key: "expired.bin",
      contentType: "application/octet-stream",
      ttlSeconds: 60,
      tenantId: "t1",
    })
    clock.advance(61_000)
    const cleanup = await kernel.multipart.cleanup()
    expect(cleanup.expired).toBe(1)
    expect(cleanup.uploads[0]?.status).toBe("expired")
  })

  it("plans deterministic image variants and strips EXIF metadata", async () => {
    const {kernel} = makeKernel({
      images: {
        variants: [
          {name: "thumb", width: 100, height: 50, fit: "cover", format: "webp", quality: 70},
          {name: "large", width: 200, fit: "inside", format: "png"},
        ],
      },
    })
    await bucket(kernel, "media", "t1")
    const object = await kernel.uploads.finalizeUpload({
      bucket: "media",
      key: "photo.png",
      body: pngBytes(),
      contentType: "image/png",
      tenantId: "t1",
    })
    const variants = await kernel.images.list({objectId: object.id, tenantId: "t1"})
    expect(variants.length).toBe(2)
    expect(variants.map(variant => variant.key)).toEqual([
      "photo.png.thumb.100x50.webp",
      "photo.png.large.200x200.png",
    ])
    expect(variants.every(variant => variant.stripExif)).toBe(true)
    expect(variants.every(variant => variant.metadata?.exif === "stripped")).toBe(true)

    const one = await kernel.images.create({
      bucket: "media",
      objectId: object.id,
      profile: "thumb",
      tenantId: "t1",
    })
    expect(one.key).toBe("photo.png.thumb.100x50.webp")
  })

  it("quarantines infected uploads and releases them explicitly", async () => {
    const {kernel} = makeKernel()
    await bucket(kernel, "assets", "t1")

    try {
      await kernel.uploads.finalizeUpload({
        bucket: "assets",
        key: "eicar.txt",
        body: text(EICAR),
        contentType: "text/plain",
        tenantId: "t1",
      })
      throw new Error("expected infected refusal")
    } catch (error) {
      expect((error as StorageError).code).toBe(STORAGE_ERRORS.SCAN_INFECTED.code)
    }

    const objects = await kernel.uploads.listObjects({tenantId: "t1"})
    expect(objects[0]?.status).toBe("quarantined")
    const scans = await kernel.antivirus.list({tenantId: "t1"})
    expect(scans[0]?.status).toBe("infected")

    const released = await kernel.antivirus.release({
      objectId: objects[0]!.id,
      tenantId: "t1",
      actor: {actorId: "admin", tenantId: "t1"},
      reason: "false-positive",
    })
    expect(released.status).toBe("available")
  })

  it("rejects blocked content types before storing bytes", async () => {
    const {kernel} = makeKernel({antivirus: {blockedTypes: [".exe"]}})
    await bucket(kernel, "assets", "t1")
    try {
      await kernel.uploads.finalizeUpload({
        bucket: "assets",
        key: "malware.exe",
        body: text("not really an exe"),
        contentType: "text/plain",
        tenantId: "t1",
      })
      throw new Error("expected blocked refusal")
    } catch (error) {
      expect((error as StorageError).code).toBe(STORAGE_ERRORS.CONTENT_TYPE_BLOCKED.code)
    }
    expect(await kernel.uploads.listObjects({tenantId: "t1"})).toEqual([])
  })

  it("rejects a declared MIME type that does not match the payload", async () => {
    const {kernel} = makeKernel()
    await bucket(kernel, "assets", "t1")
    try {
      await kernel.uploads.finalizeUpload({
        bucket: "assets",
        key: "fake.png",
        body: text("plain text"),
        contentType: "image/png",
        tenantId: "t1",
      })
      throw new Error("expected mismatch")
    } catch (error) {
      expect((error as StorageError).code).toBe(STORAGE_ERRORS.CONTENT_TYPE_MISMATCH.code)
    }
  })

  it("applies lifecycle rules with dry-run and reference conflicts", async () => {
    const {kernel} = makeKernel()
    await bucket(kernel, "assets", "t1")
    const object = await kernel.uploads.finalizeUpload({
      bucket: "assets",
      key: "archive.txt",
      body: text("archive me"),
      contentType: "text/plain",
      tenantId: "t1",
    })
    await kernel.lifecycle.declare({
      name: "archive-now",
      bucket: "assets",
      action: "archive",
      afterDays: 0,
      tenantId: "t1",
    })

    const dry = await kernel.lifecycle.run({dryRun: true, tenantId: "t1"})
    expect(dry.executed).toBe(1)
    expect((await kernel.uploads.getObject({objectId: object.id, tenantId: "t1"})).object.status).toBe("available")

    const applied = await kernel.lifecycle.run({tenantId: "t1"})
    expect(applied.executed).toBe(1)
    expect((await kernel.uploads.getObject({objectId: object.id, tenantId: "t1"})).object.status).toBe("archived")
  })

  it("blocks deletion when another module references the object", async () => {
    const {kernel} = await makeKernel()
    await bucket(kernel, "assets", "t1")
    const object = await kernel.uploads.finalizeUpload({
      bucket: "assets",
      key: "avatar.png",
      body: pngBytes(),
      contentType: "image/png",
      tenantId: "t1",
    })
    const unregister = kernel.hooks.register({
      module: "crm",
      references: () => ({referenced: true, count: 1, reason: "customer avatar"}),
    })

    try {
      await kernel.uploads.deleteObject({objectId: object.id, tenantId: "t1"})
      throw new Error("expected reference conflict")
    } catch (error) {
      expect((error as StorageError).code).toBe(STORAGE_ERRORS.REFERENCE_CONFLICT.code)
    }

    await kernel.lifecycle.declare({
      name: "delete-now",
      bucket: "assets",
      action: "delete",
      afterDays: 0,
      tenantId: "t1",
    })
    const run = await kernel.lifecycle.run({tenantId: "t1"})
    expect(run.conflicts).toBe(1)
    expect(run.executed).toBe(0)

    unregister()
    const forced = await kernel.uploads.deleteObject({objectId: object.id, tenantId: "t1", force: true})
    expect(forced.deleted).toBe(true)
    expect(forced.variants).toBeGreaterThan(0)
  })

  it("isolates tenants on buckets, objects and presigned tokens", async () => {
    const {kernel} = makeKernel({mode: "multi"})
    await bucket(kernel, "assets", "t1")
    await kernel.uploads.finalizeUpload({
      bucket: "assets",
      key: "secret.txt",
      body: text("tenant one"),
      contentType: "text/plain",
      tenantId: "t1",
    })

    expect(await kernel.uploads.listObjects({tenantId: "t2"})).toEqual([])
    try {
      await kernel.buckets.get("assets", "t2")
      throw new Error("expected isolation")
    } catch (error) {
      expect((error as StorageError).code).toBe(STORAGE_ERRORS.BUCKET_NOT_FOUND.code)
    }

    const url = await kernel.presigned.issue({bucket: "assets", key: "secret.txt", tenantId: "t1"})
    try {
      kernel.presigned.verify(url.token, {tenantId: "t2"})
      throw new Error("expected token isolation")
    } catch (error) {
      expect((error as StorageError).code).toBe(STORAGE_ERRORS.PRESIGN_SCOPE_DENIED.code)
    }
  })

  it("does not apply disabled capabilities", async () => {
    const {kernel} = makeKernel({capabilities: ["foundation", "providers"]})
    await bucket(kernel, "assets", "t1")
    const object = await kernel.uploads.finalizeUpload({
      bucket: "assets",
      key: "eicar.txt",
      body: text(EICAR),
      contentType: "text/plain",
      tenantId: "t1",
    })
    expect(object.status).toBe("available")
    expect(await kernel.antivirus.list().catch((error: StorageError) => error.code)).toBe(STORAGE_ERRORS.CAPABILITY_DISABLED.code)
    await expect(kernel.presigned.issue({bucket: "assets", key: "a.txt", tenantId: "t1"})).rejects.toThrow(StorageError)
    await expect(kernel.lifecycle.list()).rejects.toThrow(StorageError)
  })

  it("stores bytes on the local filesystem with traversal protection", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-storage-local-"))
    directories.push(root)
    const provider = new LocalStorageProvider("local", root)
    const input = {tenantId: "t1", bucket: "assets", key: "docs/a.txt", contentType: "text/plain"}
    const stored = await provider.put({...input, body: text("local")})
    expect(stored.size).toBe(5)
    expect((await provider.head(input))?.size).toBe(5)
    const loaded = await provider.get(input)
    expect(Buffer.from(loaded.body).toString("utf-8")).toBe("local")
    expect(await provider.delete(input)).toBe(true)
    expect(await provider.head(input)).toBeNull()
    await expect(provider.put({
      tenantId: "t1",
      bucket: "assets",
      key: "../escape.txt",
      contentType: "text/plain",
      body: text("nope"),
    })).rejects.toThrow(StorageError)
  })
})
