import "reflect-metadata"
import {
  MemoryStorageAdapter,
  StorageRuntime,
  createStorageKernel,
} from "@raiton/storage"

const kernel = createStorageKernel({}, {
  adapter: new MemoryStorageAdapter(),
  // Development-only secret. In production, set RAITON_STORAGE_PRESIGN_SECRET
  // or pass a secret owned by @raiton/vault.
  secret: "development-signing-secret-0123456789",
})
StorageRuntime.use(kernel)

await kernel.buckets.declare({name: "assets", access: "private", tenantId: "demo"})

const object = await kernel.uploads.finalizeUpload({
  bucket: "assets",
  key: "hello.txt",
  body: new TextEncoder().encode("hello storage"),
  contentType: "text/plain",
  tenantId: "demo",
})

const signed = await kernel.presigned.issue({
  bucket: "assets",
  key: "next.txt",
  operation: "put",
  contentType: "text/plain",
  maxSize: 1024,
  ttlSeconds: 300,
  tenantId: "demo",
})

console.log({objectId: object.id, status: object.status, presigned: signed.url})
