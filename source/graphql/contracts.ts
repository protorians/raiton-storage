/**
 * Optional GraphQL surface metadata.
 *
 * Fields resolve through the same CQRS handlers and guards as REST and MCP; the
 * module never reimplements filtering, tenant resolution or masking here.
 */
export interface StorageGraphqlField {
  field: string
  type: string
  contract: string
  args: string[]
  sensitive?: boolean
}

export const STORAGE_GRAPHQL_FIELDS: readonly StorageGraphqlField[] = [
  {field: "buckets", type: "BucketPage", contract: "storage.bucket.list", args: ["provider", "access"]},
  {field: "object", type: "StoredObject", contract: "storage.object.get", args: ["objectId", "bucket", "key"]},
  {field: "objects", type: "StoredObjectPage", contract: "storage.object.list", args: ["bucket", "prefix", "status"]},
  {field: "variants", type: "VariantPage", contract: "storage.variant.list", args: ["objectId", "bucket", "status"]},
  {field: "quotaUsage", type: "QuotaMetrics", contract: "storage.quota.metrics", args: []},
  {field: "scans", type: "ScanPage", contract: "storage.scan.list", args: ["objectId", "status"], sensitive: true},
  {field: "lifecycleRules", type: "LifecycleRulePage", contract: "storage.lifecycle.list", args: ["bucket", "enabled"]},
  {field: "health", type: "StorageHealth", contract: "storage.health", args: []},
]
