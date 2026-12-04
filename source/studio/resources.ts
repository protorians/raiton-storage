/**
 * Studio resources generated from the public storage contracts.
 *
 * Studio consumes this metadata instead of owning a second admin UI or a second
 * source of truth. Every action delegates to the same CQRS handler as REST, MCP
 * and the CLI.
 */
export interface StorageStudioResource {
  name: string
  label: string
  contract: string
  list?: string
  detail?: string
  actions: string[]
  sensitive?: boolean
}

export const STORAGE_STUDIO_RESOURCES: readonly StorageStudioResource[] = [
  {
    name: "buckets",
    label: "Buckets",
    contract: "storage.bucket.list",
    actions: ["storage.bucket.declare"],
  },
  {
    name: "objects",
    label: "Objets",
    contract: "storage.object.list",
    detail: "storage.object.get",
    actions: ["storage.upload.complete", "storage.object.delete"],
    sensitive: true,
  },
  {
    name: "uploads",
    label: "Uploads",
    contract: "storage.presign",
    actions: ["storage.presign", "storage.multipart.initiate", "storage.multipart.complete", "storage.multipart.abort"],
  },
  {
    name: "variants",
    label: "Variantes",
    contract: "storage.variant.list",
    actions: ["storage.variant"],
  },
  {
    name: "quotas",
    label: "Quotas",
    contract: "storage.quota.metrics",
    actions: ["storage.quota.declare"],
  },
  {
    name: "scans",
    label: "Antivirus",
    contract: "storage.scan.list",
    actions: ["storage.scan", "storage.object.release"],
    sensitive: true,
  },
  {
    name: "lifecycle",
    label: "Cycle de vie",
    contract: "storage.lifecycle.list",
    actions: ["storage.lifecycle.declare", "storage.lifecycle.run"],
  },
  {
    name: "health",
    label: "Diagnostic",
    contract: "storage.health",
    actions: [],
  },
]
