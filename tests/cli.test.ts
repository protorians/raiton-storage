import "reflect-metadata"
import {afterEach, describe, expect, it} from "bun:test"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import {StorageCliService} from "../source/cli/service.ts"
import {CONFIG_FILE} from "../source/config.ts"
import {clean} from "./helpers.ts"

const directories: string[] = []

function workdir(): string {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), "raiton-storage-cli-"))
  directories.push(directory)
  return directory
}

afterEach(() => {
  clean()
  for (const directory of directories.splice(0)) {
    fs.rmSync(directory, {recursive: true, force: true})
  }
})

describe("storage CLI", () => {
  it("initializes a versioned configuration and the persistence plan", async () => {
    const directory = workdir()
    const service = new StorageCliService(directory)

    const dryRun = await service.init({dryRun: true})
    expect(dryRun.code).toBe(0)
    expect(fs.existsSync(path.join(directory, CONFIG_FILE))).toBe(false)

    const result = await service.init({preset: "local", orm: "generic", dialect: "postgres"})
    expect(result.code).toBe(0)
    expect(fs.existsSync(path.join(directory, CONFIG_FILE))).toBe(true)

    const config = JSON.parse(fs.readFileSync(path.join(directory, CONFIG_FILE), "utf-8"))
    expect(config.configVersion).toBe(1)
    expect(config.capabilities).toContain("presigned")
    expect(fs.existsSync(path.join(directory, "source/database/schema.sql"))).toBe(true)
    expect(fs.existsSync(path.join(directory, "source/database/adapter.ts"))).toBe(true)

    const schema = fs.readFileSync(path.join(directory, "source/database/schema.sql"), "utf-8")
    expect(schema).toContain("storage_objects")
    expect(schema).toContain("storage_scans")
    expect(schema).toContain("storage_lifecycle_rules")
  })

  it("refuses to overwrite without --force", async () => {
    const directory = workdir()
    const service = new StorageCliService(directory)
    expect((await service.init({})).code).toBe(0)
    const second = await service.init({})
    expect(second.code).toBe(2)
    expect(second.message).toContain("STORAGE_CONFIG_INVALID")
    expect((await service.init({force: true})).code).toBe(0)
  })

  it("runs doctor, capabilities and generate with stable output", async () => {
    const directory = workdir()
    const service = new StorageCliService(directory)
    await service.init({})

    const doctor = await service.doctor({json: true})
    expect(doctor.code).toBe(0)
    expect((doctor.data as any).status).not.toBe("unhealthy")

    const capabilities = await service.capabilities({json: true})
    expect(capabilities.code).toBe(0)
    expect((capabilities.data as any[]).length).toBe(8)
    expect((capabilities.data as any[]).find(item => item.id === "antivirus").enabled).toBe(true)

    const generated = await service.generate({orm: "prisma", dialect: "sqlite", dryRun: true})
    expect(generated.code).toBe(0)
    expect((generated.data as any).entities).toContain("StoredObject")
  })

  it("manages buckets, uploads and presigned URLs through JSON commands", async () => {
    const directory = workdir()
    const service = new StorageCliService(directory)
    await service.init({})

    const bucket = await service.bucket({name: "assets", json: true})
    expect(bucket.code).toBe(0)
    expect((bucket.data as any).name).toBe("assets")

    fs.writeFileSync(path.join(directory, "hello.txt"), "hello storage", "utf-8")
    const upload = await service.upload({
      bucket: "assets",
      file: "hello.txt",
      key: "docs/hello.txt",
      contentType: "text/plain",
      json: true,
    })
    expect(upload.code).toBe(0)
    expect((upload.data as any).status).toBe("available")

    const presign = await service.presign({
      bucket: "assets",
      key: "docs/upload.txt",
      operation: "put",
      contentType: "text/plain",
      ttl: 60,
      json: true,
    })
    expect(presign.code).toBe(0)
    expect((presign.data as any).token).toBeDefined()

    const doctor = await service.doctor({json: true})
    expect(doctor.code).toBe(0)
    expect((doctor.data as any).counts.objects).toBe(1)
  })

  it("declares and runs lifecycle rules through the CLI", async () => {
    const directory = workdir()
    const service = new StorageCliService(directory)
    await service.init({})
    await service.bucket({name: "assets", json: true})
    fs.writeFileSync(path.join(directory, "old.txt"), "old", "utf-8")
    await service.upload({bucket: "assets", file: "old.txt", contentType: "text/plain", json: true})

    const rule = await service.lifecycle({
      name: "archive-now",
      bucket: "assets",
      action: "archive",
      after: 0,
      json: true,
    })
    expect(rule.code).toBe(0)

    const run = await service.lifecycle({run: true, dryRun: true, json: true})
    expect(run.code).toBe(0)
    expect((run.data as any).executed).toBe(1)
  })
})
