import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import fs from "node:fs"
import path from "node:path"
import {CommandBus, QueryBus} from "raiton/core"
import * as storage from "../source/index.ts"
import {
  CompleteUploadCommand,
  DeclareBucketCommand,
  DeleteObjectCommand,
  GetObjectQuery,
  ListObjectsQuery,
  PresignCommand,
  StorageHealthQuery,
} from "../source/cqrs/contracts.ts"
import "../source/cqrs/handlers.ts"
import {clean, makeKernel, text} from "./helpers.ts"

afterEach(() => clean())

describe("storage public surface", () => {
  it("exports contracts, adapter, services, decorators and persistence", () => {
    expect(storage.StorageKernel).toBeDefined()
    expect(storage.StorageRuntime).toBeDefined()
    expect(storage.MemoryStorageAdapter).toBeDefined()
    expect(storage.StoragePlugin).toBeDefined()
    expect(storage.MemoryStorageProvider).toBeDefined()
    expect(storage.LocalStorageProvider).toBeDefined()
    expect(storage.S3CompatibleStorageProvider).toBeDefined()
    expect(storage.ProviderRegistry).toBeDefined()
    expect(storage.PresignedService).toBeDefined()
    expect(storage.MultipartService).toBeDefined()
    expect(storage.ImageService).toBeDefined()
    expect(storage.QuotaService).toBeDefined()
    expect(storage.AntivirusService).toBeDefined()
    expect(storage.LifecycleService).toBeDefined()
    expect(storage.UploadService).toBeDefined()
    expect(storage.BucketBound).toBeDefined()
    expect(storage.Retained).toBeDefined()
    expect(storage.SensitiveObject).toBeDefined()
    expect(storage.STORAGE_ERRORS.BUCKET_NOT_FOUND.code).toBe("STORAGE_BUCKET_NOT_FOUND")
    expect(storage.CANONICAL_ENTITIES.length).toBe(9)
    expect(Object.values(storage.STORAGE_HTTP_CONTRACTS).every(contract => contract.scopes.length > 0)).toBe(true)
    expect(storage.STORAGE_AGENT_TOOLS.map(tool => tool.name)).toEqual([
      "storage.put",
      "storage.get",
      "storage.list",
      "storage.presign",
    ])
  })

  it("collects decorator metadata without transforming values", () => {
    class Attachment {
      @storage.BucketBound({bucket: "media"})
      key!: string

      @storage.Retained({days: 30, action: "delete"})
      logs!: string

      @storage.SensitiveObject({classification: "sensitive"})
      identity!: string

      name!: string
    }
    const fields = storage.bucketBoundFields(Attachment)
    expect(Object.keys(fields)).toEqual(["key"])
    expect(fields.key.bucket).toBe("media")
    expect(storage.retainedObjectFields(Attachment).logs.days).toBe(30)
    expect(storage.sensitiveObjectFields(Attachment).identity.classification).toBe("sensitive")
    expect(storage.sensitiveObject(Attachment, "identity")?.stripMetadata).toBe(true)
    expect(storage.hasSensitiveObjects(Attachment)).toBe(true)
  })

  it("runs the same handlers through the Raiton CQRS buses", async () => {
    makeKernel()

    const bucket: any = await CommandBus.current.execute(DeclareBucketCommand, {name: "assets"})
    expect(bucket.name).toBe("assets")

    const presigned: any = await CommandBus.current.execute(PresignCommand, {
      bucket: "assets",
      key: "docs/a.txt",
      contentType: "text/plain",
      maxSize: 1000,
    })
    expect(presigned.token).toBeDefined()

    const object: any = await CommandBus.current.execute(CompleteUploadCommand, {
      bucket: "assets",
      key: "docs/a.txt",
      contentType: "text/plain",
      body: Buffer.from(text("hello")).toString("base64"),
    })
    expect(object.status).toBe("available")

    const objects: any = await QueryBus.current.execute(ListObjectsQuery, {bucket: "assets"})
    expect(objects.length).toBe(1)

    const fetched: any = await QueryBus.current.execute(GetObjectQuery, {bucket: "assets", key: "docs/a.txt"})
    expect(fetched.object.id).toBe(object.id)

    const health: any = await QueryBus.current.execute(StorageHealthQuery, {})
    expect(health.status).not.toBe("unhealthy")

    const deleted: any = await CommandBus.current.execute(DeleteObjectCommand, {objectId: object.id})
    expect(deleted.deleted).toBe(true)
  })

  it("matches the versioned contract snapshot", () => {
    const snapshotPath = path.join(import.meta.dir, "__snapshots__", "contracts.snapshot.json")
    const expected = JSON.parse(fs.readFileSync(snapshotPath, "utf-8"))
    const http = Object.fromEntries(
      Object.entries(storage.STORAGE_HTTP_CONTRACTS).map(([key, value]) => [
        key,
        {method: value.method, path: value.path},
      ]),
    )
    const cqrs = Object.values(storage)
      .filter((value: any) =>
        value
        && typeof value === "object"
        && typeof value.name === "string"
        && (value.kind === "command" || value.kind === "query"))
      .map((value: any) => ({name: value.name, kind: value.kind, version: value.version}))
      .sort((left: any, right: any) => left.name.localeCompare(right.name))
    const events = Object.values(storage.STORAGE_EVENTS)
      .map((value: any) => ({name: value.name, version: value.version}))
      .sort((left: any, right: any) => left.name.localeCompare(right.name))
    const agents = storage.STORAGE_AGENT_TOOLS.map(tool => ({name: tool.name, scopes: tool.scopes}))
    const studio = storage.STORAGE_STUDIO_RESOURCES.map(resource => resource.name)
    expect({http, cqrs, events, agents, studio}).toEqual(expected)
  })
})
