import {Hookable, McpArg, McpServer, McpTool} from "raiton/framework"
import {StorageRuntime} from "../kernel.ts"
import type {PresignOperation} from "../types.ts"

function kernel() {
  return StorageRuntime.require()
}

function bytes(value: string): Uint8Array {
  return new Uint8Array(Buffer.from(value, "base64"))
}

/**
 * MCP surface of @raiton/storage.
 *
 * Tools declare scopes and audit annotations. They delegate to the same CQRS
 * handlers as HTTP, CLI and Studio: authorization, tenant resolution and
 * rate limiting are not reimplemented here.
 */
@Hookable()
@McpServer({
  name: "storage",
  version: "0.1.0-beta.3",
  path: "/__raiton/mcp/storage",
  description: "Stockage exécutable : fournisseurs, objets, presigned, multipart, images, quotas, antivirus et cycle de vie.",
  exposeDestructive: true,
  rateLimitPerMinute: 60,
})
export class StorageMcpServer {
  @McpTool({
    name: "storage.put",
    description: "Crée un upload ou une URL présignée bornée pour un objet.",
    scopes: ["storage:write"],
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false},
  })
  async put(
    @McpArg({name: "bucket", description: "Bucket cible"}) bucket: string,
    @McpArg({name: "key", description: "Clé de l'objet"}) key: string,
    @McpArg({name: "contentType", description: "Type MIME", required: false}) contentType?: string,
    @McpArg({name: "body", description: "Contenu base64 (omis pour présigner)", required: false}) body?: string,
    @McpArg({name: "tenantId", description: "Tenant", required: false}) tenantId?: string,
    @McpArg({name: "presign", description: "Forcer une URL présignée", required: false}) presign?: boolean,
  ) {
    const runtime = kernel()
    if (presign || !body) {
      return runtime.presigned.issue({
        bucket,
        key,
        operation: "put",
        contentType,
        tenantId,
      })
    }
    return runtime.uploads.finalizeUpload({
      bucket,
      key,
      body: bytes(body),
      contentType: contentType ?? "application/octet-stream",
      tenantId,
      actor: {actorId: "mcp", tenantId},
    })
  }

  @McpTool({
    name: "storage.get",
    description: "Obtient un objet autorisé et son contenu base64.",
    scopes: ["storage:read"],
    annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true},
  })
  async get(
    @McpArg({name: "bucket", description: "Bucket", required: false}) bucket?: string,
    @McpArg({name: "key", description: "Clé", required: false}) key?: string,
    @McpArg({name: "objectId", description: "Identifiant de l'objet", required: false}) objectId?: string,
    @McpArg({name: "tenantId", description: "Tenant", required: false}) tenantId?: string,
  ) {
    const result = await kernel().uploads.getObject({
      bucket: bucket ?? "",
      key,
      objectId,
      tenantId,
      download: true,
      actor: {actorId: "mcp", tenantId},
    })
    return {
      object: result.object,
      body: result.body ? Buffer.from(result.body).toString("base64") : undefined,
    }
  }

  @McpTool({
    name: "storage.list",
    description: "Liste les objets d'un bucket autorisé.",
    scopes: ["storage:read"],
    annotations: {readOnlyHint: true, destructiveHint: false, idempotentHint: true},
  })
  async list(
    @McpArg({name: "bucket", description: "Bucket", required: false}) bucket?: string,
    @McpArg({name: "prefix", description: "Préfixe de clé", required: false}) prefix?: string,
    @McpArg({name: "tenantId", description: "Tenant", required: false}) tenantId?: string,
    @McpArg({name: "limit", description: "Nombre maximal", required: false}) limit?: number,
  ) {
    return kernel().uploads.listObjects({bucket, prefix, tenantId, limit})
  }

  @McpTool({
    name: "storage.presign",
    description: "Génère une URL bornée en opération, taille, type et durée.",
    scopes: ["storage:presign"],
    annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false},
  })
  async presign(
    @McpArg({name: "bucket", description: "Bucket cible"}) bucket: string,
    @McpArg({name: "key", description: "Clé de l'objet"}) key: string,
    @McpArg({name: "operation", description: "put ou get", required: false}) operation?: string,
    @McpArg({name: "contentType", description: "Type MIME borné", required: false}) contentType?: string,
    @McpArg({name: "maxSize", description: "Taille maximale en octets", required: false}) maxSize?: number,
    @McpArg({name: "ttlSeconds", description: "Durée de validité", required: false}) ttlSeconds?: number,
    @McpArg({name: "principalId", description: "Principal borné", required: false}) principalId?: string,
    @McpArg({name: "tenantId", description: "Tenant", required: false}) tenantId?: string,
  ) {
    return kernel().presigned.issue({
      bucket,
      key,
      operation: (operation ?? "put") as PresignOperation,
      contentType,
      maxSize,
      ttlSeconds,
      principalId,
      tenantId,
    })
  }
}
