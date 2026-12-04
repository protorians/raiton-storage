/**
 * Stable public error catalogue.
 *
 * Codes never vary with the existence of a record or a tenant, and are safe to
 * expose to an API client. The HTTP status is aligned with the Raiton error
 * catalogue and the message is French by default.
 */
export interface StorageErrorDefinition {
  code: string
  status: number
  message: string
  docsUrl?: string
}

const DOCS = "https://github.com/protorians/raiton-storage/blob/main/docs/errors.md"

function define(code: string, status: number, message: string): StorageErrorDefinition {
  return {code, status, message, docsUrl: `${DOCS}#${code.toLowerCase()}`}
}

export const STORAGE_ERRORS = {
  CONFIG_INVALID: define("STORAGE_CONFIG_INVALID", 500, "La configuration de stockage est invalide."),
  CONTRACT_INCOMPATIBLE: define("STORAGE_CONTRACT_INCOMPATIBLE", 500, "Le contrat du module est incompatible avec cette version du runtime."),
  CAPABILITY_UNKNOWN: define("STORAGE_CAPABILITY_UNKNOWN", 500, "La capacité demandée est inconnue."),
  CAPABILITY_DEPENDENCY: define("STORAGE_CAPABILITY_DEPENDENCY", 500, "Une dépendance de capacité est manquante."),
  CAPABILITY_NOT_IMPLEMENTED: define("STORAGE_CAPABILITY_NOT_IMPLEMENTED", 501, "Cette capacité n'est pas encore implémentée."),
  CAPABILITY_DISABLED: define("STORAGE_CAPABILITY_DISABLED", 403, "Cette capacité est désactivée."),
  SECRET_MISSING: define("STORAGE_SECRET_MISSING", 500, "Un secret requis est absent de l'environnement."),
  ADAPTER_MISSING: define("STORAGE_ADAPTER_MISSING", 500, "Aucun adaptateur de persistance n'est configuré."),
  ADAPTER_INCOMPLETE: define("STORAGE_ADAPTER_INCOMPLETE", 500, "L'adaptateur de persistance est incomplet."),
  TENANT_REQUIRED: define("STORAGE_TENANT_REQUIRED", 403, "Un tenant est requis."),
  TENANT_FORBIDDEN: define("STORAGE_TENANT_FORBIDDEN", 403, "Accès refusé."),
  PERMISSION_DENIED: define("STORAGE_PERMISSION_DENIED", 403, "Permission refusée."),
  PROVIDER_UNKNOWN: define("STORAGE_PROVIDER_UNKNOWN", 500, "Le fournisseur de stockage est inconnu."),
  PROVIDER_UNAVAILABLE: define("STORAGE_PROVIDER_UNAVAILABLE", 503, "Le fournisseur de stockage est indisponible."),
  PROVIDER_FAILED: define("STORAGE_PROVIDER_FAILED", 502, "Le fournisseur de stockage a échoué."),
  BUCKET_NOT_FOUND: define("STORAGE_BUCKET_NOT_FOUND", 404, "Bucket introuvable."),
  BUCKET_INVALID: define("STORAGE_BUCKET_INVALID", 422, "Le bucket est invalide."),
  BUCKET_EXISTS: define("STORAGE_BUCKET_EXISTS", 409, "Un bucket de ce nom existe déjà pour ce tenant."),
  BUCKET_NOT_EMPTY: define("STORAGE_BUCKET_NOT_EMPTY", 409, "Le bucket contient encore des objets."),
  OBJECT_NOT_FOUND: define("STORAGE_OBJECT_NOT_FOUND", 404, "Objet introuvable."),
  OBJECT_NOT_AVAILABLE: define("STORAGE_OBJECT_NOT_AVAILABLE", 409, "L'objet n'est pas disponible."),
  OBJECT_QUARANTINED: define("STORAGE_OBJECT_QUARANTINED", 423, "L'objet est en quarantaine."),
  OBJECT_DELETED: define("STORAGE_OBJECT_DELETED", 410, "Cet objet a été supprimé."),
  OBJECT_TOO_LARGE: define("STORAGE_OBJECT_TOO_LARGE", 413, "L'objet dépasse la taille maximale autorisée."),
  OBJECT_KEY_INVALID: define("STORAGE_OBJECT_KEY_INVALID", 422, "La clé de l'objet est invalide."),
  CONTENT_TYPE_MISMATCH: define("STORAGE_CONTENT_TYPE_MISMATCH", 422, "Le type MIME déclaré ne correspond pas au contenu détecté."),
  CONTENT_TYPE_BLOCKED: define("STORAGE_CONTENT_TYPE_BLOCKED", 415, "Ce type de contenu est interdit."),
  PRESIGN_INVALID: define("STORAGE_PRESIGN_INVALID", 401, "Le jeton présigné est invalide."),
  PRESIGN_EXPIRED: define("STORAGE_PRESIGN_EXPIRED", 410, "Le jeton présigné a expiré."),
  PRESIGN_SCOPE_DENIED: define("STORAGE_PRESIGN_SCOPE_DENIED", 403, "Le jeton présigné ne couvre pas cette opération."),
  PRESIGN_LIMIT_EXCEEDED: define("STORAGE_PRESIGN_LIMIT_EXCEEDED", 413, "La taille demandée dépasse la limite du jeton présigné."),
  MULTIPART_NOT_FOUND: define("STORAGE_MULTIPART_NOT_FOUND", 404, "Upload multipart introuvable."),
  MULTIPART_INVALID: define("STORAGE_MULTIPART_INVALID", 422, "L'upload multipart est invalide."),
  MULTIPART_PART_INVALID: define("STORAGE_MULTIPART_PART_INVALID", 422, "La partie multipart est invalide."),
  MULTIPART_PART_TOO_SMALL: define("STORAGE_MULTIPART_PART_TOO_SMALL", 413, "La partie multipart est trop petite."),
  MULTIPART_INCOMPLETE: define("STORAGE_MULTIPART_INCOMPLETE", 409, "L'upload multipart est incomplet."),
  MULTIPART_EXPIRED: define("STORAGE_MULTIPART_EXPIRED", 410, "L'upload multipart a expiré."),
  QUOTA_NOT_FOUND: define("STORAGE_QUOTA_NOT_FOUND", 404, "Quota introuvable."),
  QUOTA_EXCEEDED: define("STORAGE_QUOTA_EXCEEDED", 429, "Le quota de stockage est dépassé."),
  QUOTA_INVALID: define("STORAGE_QUOTA_INVALID", 422, "Le quota est invalide."),
  SCAN_FAILED: define("STORAGE_SCAN_FAILED", 502, "Le scan antivirus a échoué."),
  SCAN_INFECTED: define("STORAGE_SCAN_INFECTED", 422, "Le fichier a été détecté comme malveillant."),
  VARIANT_INVALID: define("STORAGE_VARIANT_INVALID", 422, "La variante d'image est invalide."),
  VARIANT_NOT_FOUND: define("STORAGE_VARIANT_NOT_FOUND", 404, "Variante introuvable."),
  LIFECYCLE_RULE_NOT_FOUND: define("STORAGE_LIFECYCLE_RULE_NOT_FOUND", 404, "Règle de cycle de vie introuvable."),
  LIFECYCLE_INVALID: define("STORAGE_LIFECYCLE_INVALID", 422, "La règle de cycle de vie est invalide."),
  REFERENCE_CONFLICT: define("STORAGE_REFERENCE_CONFLICT", 409, "L'objet est référencé par un autre module."),
  UPLOAD_NOT_FOUND: define("STORAGE_UPLOAD_NOT_FOUND", 404, "Upload introuvable."),
  UPLOAD_EXPIRED: define("STORAGE_UPLOAD_EXPIRED", 410, "L'upload a expiré."),
} as const

export type StorageErrorCode = (typeof STORAGE_ERRORS)[keyof typeof STORAGE_ERRORS]["code"]

export interface StorageErrorDetails {
  [key: string]: unknown
}

export class StorageError extends Error {
  readonly code: string
  readonly status: number
  readonly details: StorageErrorDetails
  readonly docsUrl?: string

  constructor(definition: StorageErrorDefinition, details: StorageErrorDetails = {}) {
    const hint = details.hint ? ` ${String(details.hint)}` : ""
    super(`${definition.message}${hint}`)
    this.name = "StorageError"
    this.code = definition.code
    this.status = definition.status
    this.details = details
    this.docsUrl = definition.docsUrl
  }

  toJSON(): Record<string, unknown> {
    return {
      name: this.name,
      code: this.code,
      status: this.status,
      message: this.message,
      details: this.details,
      docsUrl: this.docsUrl,
    }
  }
}

export function isStorageError(error: unknown): error is StorageError {
  return error instanceof StorageError
}

export function toStorageError(error: unknown): StorageError {
  if (isStorageError(error)) return error
  const message = error instanceof Error ? error.message : String(error)
  return new StorageError(STORAGE_ERRORS.CONFIG_INVALID, {message})
}
