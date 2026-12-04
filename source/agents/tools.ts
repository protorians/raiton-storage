import {defineTool} from "raiton/framework"
import {StorageRuntime} from "../kernel.ts"
import type {PresignOperation} from "../types.ts"

function kernel() {
  return StorageRuntime.require()
}

function bytes(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, "base64"))
}

/**
 * Agent tools exposed when @raiton/agents or @raiton/ai is active.
 *
 * They are thin adapters over the same handlers as REST/CLI and never delegate
 * an authorization or quota decision to a model.
 */
export const storagePutTool = defineTool({
  name: "storage.put",
  description: "Crée un upload ou une URL présignée bornée pour un objet.",
  scopes: ["storage:write"],
  inputSchema: {
    type: "object",
    required: ["bucket", "key"],
    properties: {
      bucket: {type: "string"},
      key: {type: "string"},
      contentType: {type: "string"},
      body: {type: "string"},
      presign: {type: "boolean"},
      tenantId: {type: "string"},
    },
  },
  async execute(input) {
    const runtime = kernel()
    if (input.presign || !input.body) {
      return runtime.presigned.issue({
        bucket: String(input.bucket),
        key: String(input.key),
        operation: "put",
        contentType: input.contentType as string | undefined,
        tenantId: input.tenantId as string | undefined,
      })
    }
    return runtime.uploads.finalizeUpload({
      bucket: String(input.bucket),
      key: String(input.key),
      body: bytes(String(input.body)),
      contentType: (input.contentType as string | undefined) ?? "application/octet-stream",
      tenantId: input.tenantId as string | undefined,
      actor: {actorId: "agent", tenantId: input.tenantId as string | undefined},
    })
  },
})

export const storageGetTool = defineTool({
  name: "storage.get",
  description: "Obtient un objet autorisé et son contenu base64.",
  scopes: ["storage:read"],
  inputSchema: {
    type: "object",
    properties: {
      bucket: {type: "string"},
      key: {type: "string"},
      objectId: {type: "string"},
      tenantId: {type: "string"},
    },
  },
  async execute(input) {
    const result = await kernel().uploads.getObject({
      bucket: (input.bucket as string | undefined) ?? "",
      key: input.key as string | undefined,
      objectId: input.objectId as string | undefined,
      tenantId: input.tenantId as string | undefined,
      download: true,
      actor: {actorId: "agent", tenantId: input.tenantId as string | undefined},
    })
    return {
      object: result.object,
      body: result.body ? Buffer.from(result.body).toString("base64") : undefined,
    }
  },
})

export const storageListTool = defineTool({
  name: "storage.list",
  description: "Liste les objets d'un bucket autorisé.",
  scopes: ["storage:read"],
  inputSchema: {
    type: "object",
    properties: {
      bucket: {type: "string"},
      prefix: {type: "string"},
      tenantId: {type: "string"},
      limit: {type: "number"},
    },
  },
  async execute(input) {
    return kernel().uploads.listObjects({
      bucket: input.bucket as string | undefined,
      prefix: input.prefix as string | undefined,
      tenantId: input.tenantId as string | undefined,
      limit: input.limit as number | undefined,
    })
  },
})

export const storagePresignTool = defineTool({
  name: "storage.presign",
  description: "Génère une URL bornée en opération, taille, type et durée.",
  scopes: ["storage:presign"],
  inputSchema: {
    type: "object",
    required: ["bucket", "key"],
    properties: {
      bucket: {type: "string"},
      key: {type: "string"},
      operation: {type: "string", enum: ["put", "get"]},
      contentType: {type: "string"},
      maxSize: {type: "number"},
      ttlSeconds: {type: "number"},
      principalId: {type: "string"},
      tenantId: {type: "string"},
    },
  },
  async execute(input) {
    return kernel().presigned.issue({
      bucket: String(input.bucket),
      key: String(input.key),
      operation: (input.operation as PresignOperation | undefined) ?? "put",
      contentType: input.contentType as string | undefined,
      maxSize: input.maxSize as number | undefined,
      ttlSeconds: input.ttlSeconds as number | undefined,
      principalId: input.principalId as string | undefined,
      tenantId: input.tenantId as string | undefined,
    })
  },
})

export const STORAGE_AGENT_TOOLS = [
  storagePutTool,
  storageGetTool,
  storageListTool,
  storagePresignTool,
] as const
