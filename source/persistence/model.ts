/**
 * Canonical persistence model of @raiton/storage.
 *
 * The core never imports an ORM. Generated adapters map these entities to the
 * host project's database through the StorageAdapter contract. Object bytes are
 * never stored here: providers own the payload.
 */

export type ColumnType = "uuid" | "text" | "integer" | "bigint" | "real" | "json" | "timestamp" | "boolean"

export interface ColumnDefinition {
  name: string
  type: ColumnType
  nullable?: boolean
  primary?: boolean
  indexed?: boolean
  unique?: boolean
}

export interface EntityDefinition {
  entity: string
  table: string
  description: string
  columns: ColumnDefinition[]
  indexes?: string[][]
}

const base: ColumnDefinition[] = [
  {name: "id", type: "uuid", primary: true},
  {name: "created_at", type: "timestamp"},
  {name: "updated_at", type: "timestamp"},
]

export const CANONICAL_ENTITIES: EntityDefinition[] = [
  {
    entity: "Bucket",
    table: "storage_buckets",
    description: "Conteneur logique, fournisseur, région et politique d'accès.",
    columns: [
      ...base,
      {name: "name", type: "text", indexed: true},
      {name: "provider", type: "text", indexed: true},
      {name: "region", type: "text", nullable: true},
      {name: "access", type: "text"},
      {name: "versioning", type: "boolean"},
      {name: "tenant_id", type: "text", nullable: true, indexed: true},
      {name: "metadata", type: "json", nullable: true},
    ],
    indexes: [["tenant_id", "name"]],
  },
  {
    entity: "StoredObject",
    table: "storage_objects",
    description: "Métadonnées d'un fichier stocké : clé, type, taille, hash et statut.",
    columns: [
      ...base,
      {name: "bucket", type: "text", indexed: true},
      {name: "key", type: "text", indexed: true},
      {name: "provider", type: "text"},
      {name: "content_type", type: "text", indexed: true},
      {name: "size", type: "bigint"},
      {name: "hash", type: "text", indexed: true},
      {name: "etag", type: "text", nullable: true},
      {name: "status", type: "text", indexed: true},
      {name: "classification", type: "text", nullable: true},
      {name: "metadata", type: "json", nullable: true},
      {name: "created_by", type: "text", nullable: true, indexed: true},
      {name: "original_name", type: "text", nullable: true},
      {name: "retention_until", type: "timestamp", nullable: true, indexed: true},
      {name: "storage_class", type: "text", nullable: true},
      {name: "deleted_at", type: "timestamp", nullable: true},
      {name: "tenant_id", type: "text", nullable: true, indexed: true},
    ],
    indexes: [["tenant_id", "bucket", "key"], ["tenant_id", "status"]],
  },
  {
    entity: "Variant",
    table: "storage_variants",
    description: "Variante d'image planifiée ou générée avec transformation et EXIF.",
    columns: [
      ...base,
      {name: "object_id", type: "uuid", indexed: true},
      {name: "bucket", type: "text", indexed: true},
      {name: "key", type: "text", indexed: true},
      {name: "source_key", type: "text"},
      {name: "name", type: "text"},
      {name: "width", type: "integer"},
      {name: "height", type: "integer"},
      {name: "fit", type: "text"},
      {name: "format", type: "text"},
      {name: "quality", type: "integer"},
      {name: "content_type", type: "text"},
      {name: "size", type: "bigint"},
      {name: "hash", type: "text"},
      {name: "status", type: "text", indexed: true},
      {name: "strip_exif", type: "boolean"},
      {name: "metadata", type: "json", nullable: true},
      {name: "tenant_id", type: "text", nullable: true, indexed: true},
    ],
    indexes: [["object_id", "name"], ["tenant_id", "status"]],
  },
  {
    entity: "Upload",
    table: "storage_uploads",
    description: "Session d'upload présigné : principal, opération, bornes et expiration.",
    columns: [
      ...base,
      {name: "bucket", type: "text", indexed: true},
      {name: "key", type: "text", indexed: true},
      {name: "principal_id", type: "text", nullable: true, indexed: true},
      {name: "operation", type: "text", indexed: true},
      {name: "content_type", type: "text", nullable: true},
      {name: "max_size", type: "bigint", nullable: true},
      {name: "expires_at", type: "timestamp", indexed: true},
      {name: "status", type: "text", indexed: true},
      {name: "completed_at", type: "timestamp", nullable: true},
      {name: "metadata", type: "json", nullable: true},
      {name: "tenant_id", type: "text", nullable: true, indexed: true},
    ],
  },
  {
    entity: "MultipartUpload",
    table: "storage_multipart",
    description: "Upload multipart, parties, reprise, expiration et finalisation.",
    columns: [
      ...base,
      {name: "bucket", type: "text", indexed: true},
      {name: "key", type: "text", indexed: true},
      {name: "content_type", type: "text"},
      {name: "principal_id", type: "text", nullable: true},
      {name: "status", type: "text", indexed: true},
      {name: "parts", type: "json"},
      {name: "size", type: "bigint", nullable: true},
      {name: "expires_at", type: "timestamp", indexed: true},
      {name: "completed_at", type: "timestamp", nullable: true},
      {name: "object_id", type: "uuid", nullable: true, indexed: true},
      {name: "metadata", type: "json", nullable: true},
      {name: "tenant_id", type: "text", nullable: true, indexed: true},
    ],
    indexes: [["status", "expires_at"]],
  },
  {
    entity: "Quota",
    table: "storage_quotas",
    description: "Quota par tenant, utilisateur ou bucket avec dimensions et politique.",
    columns: [
      ...base,
      {name: "scope", type: "text", indexed: true},
      {name: "principal_id", type: "text", nullable: true, indexed: true},
      {name: "bucket", type: "text", nullable: true, indexed: true},
      {name: "max_bytes", type: "bigint"},
      {name: "max_objects", type: "bigint"},
      {name: "max_bandwidth_bytes", type: "bigint"},
      {name: "enforce", type: "boolean"},
      {name: "metadata", type: "json", nullable: true},
      {name: "tenant_id", type: "text", nullable: true, indexed: true},
    ],
    indexes: [["tenant_id", "scope", "bucket"]],
  },
  {
    entity: "ScanResult",
    table: "storage_scans",
    description: "Résultat antivirus, moteur, signature, statut et action appliquée.",
    columns: [
      {name: "id", type: "uuid", primary: true},
      {name: "scanned_at", type: "timestamp", indexed: true},
      {name: "object_id", type: "uuid", nullable: true, indexed: true},
      {name: "bucket", type: "text", nullable: true, indexed: true},
      {name: "key", type: "text", nullable: true},
      {name: "engine", type: "text"},
      {name: "engine_version", type: "text"},
      {name: "status", type: "text", indexed: true},
      {name: "signature", type: "text", nullable: true},
      {name: "action", type: "text"},
      {name: "metadata", type: "json", nullable: true},
      {name: "tenant_id", type: "text", nullable: true, indexed: true},
    ],
    indexes: [["status", "scanned_at"]],
  },
  {
    entity: "LifecycleRule",
    table: "storage_lifecycle_rules",
    description: "Règle de rétention, archivage, transition ou suppression par préfixe.",
    columns: [
      ...base,
      {name: "name", type: "text", indexed: true},
      {name: "bucket", type: "text", indexed: true},
      {name: "prefix", type: "text", nullable: true},
      {name: "action", type: "text", indexed: true},
      {name: "after_days", type: "integer"},
      {name: "transition_class", type: "text", nullable: true},
      {name: "enabled", type: "boolean", indexed: true},
      {name: "reference_check", type: "boolean"},
      {name: "metadata", type: "json", nullable: true},
      {name: "tenant_id", type: "text", nullable: true, indexed: true},
    ],
  },
  {
    entity: "StorageAuditEntry",
    table: "storage_audit",
    description: "Trace d'action, décision, acteur, tenant et corrélation.",
    columns: [
      {name: "id", type: "uuid", primary: true},
      {name: "occurred_at", type: "timestamp", indexed: true},
      {name: "action", type: "text", indexed: true},
      {name: "outcome", type: "text", indexed: true},
      {name: "resource_type", type: "text"},
      {name: "resource_id", type: "text", indexed: true},
      {name: "tenant_id", type: "text", nullable: true, indexed: true},
      {name: "actor_id", type: "text", nullable: true, indexed: true},
      {name: "correlation_id", type: "text", nullable: true, indexed: true},
      {name: "context", type: "json", nullable: true},
    ],
    indexes: [["tenant_id", "occurred_at"]],
  },
]
