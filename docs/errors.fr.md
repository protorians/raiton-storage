# Catalogue d'erreurs — @raiton/storage

[English](./errors.md) | **Français**

Chaque erreur publique porte un `code` stable, un `status` HTTP, un message français par défaut, un `docsUrl` et des `details` optionnels. Les codes ne dépendent jamais de l'existence d'un enregistrement ou d'un tenant : ils sont sûrs à exposer à un client.

```ts
import {STORAGE_ERRORS, StorageError} from "@raiton/storage"

throw new StorageError(STORAGE_ERRORS.QUOTA_EXCEEDED, {dimension: "bytes", used, limit})
```

| Code | HTTP | Signification |
|---|---|---|
| `STORAGE_CONFIG_INVALID` | 500 | La configuration de stockage est invalide ou incomplète. |
| `STORAGE_CONTRACT_INCOMPATIBLE` | 500 | La version de configuration ou de contrat est incompatible. |
| `STORAGE_CAPABILITY_UNKNOWN` | 500 | La capacité demandée est inconnue. |
| `STORAGE_CAPABILITY_DEPENDENCY` | 500 | Une dépendance de capacité est manquante. |
| `STORAGE_CAPABILITY_NOT_IMPLEMENTED` | 501 | La capacité n'est pas implémentée dans cette révision. |
| `STORAGE_CAPABILITY_DISABLED` | 403 | La capacité est désactivée dans la configuration. |
| `STORAGE_SECRET_MISSING` | 500 | Un secret d'environnement requis est absent. |
| `STORAGE_ADAPTER_MISSING` | 500 | Aucun adaptateur de persistance n'est configuré. |
| `STORAGE_ADAPTER_INCOMPLETE` | 500 | L'adaptateur ne supporte pas une capacité activée. |
| `STORAGE_TENANT_REQUIRED` | 403 | Un tenant est requis par le mode courant. |
| `STORAGE_TENANT_FORBIDDEN` | 403 | L'accès inter-tenant est refusé. |
| `STORAGE_PERMISSION_DENIED` | 403 | L'opération n'est pas permise par la politique d'accès. |
| `STORAGE_PROVIDER_UNKNOWN` | 500 | Le nom du fournisseur n'est pas enregistré. |
| `STORAGE_PROVIDER_UNAVAILABLE` | 503 | Le fournisseur est injoignable. |
| `STORAGE_PROVIDER_FAILED` | 502 | Le fournisseur a retourné une erreur. |
| `STORAGE_BUCKET_NOT_FOUND` | 404 | Le bucket n'existe pas pour ce tenant. |
| `STORAGE_BUCKET_INVALID` | 422 | Le nom ou la définition du bucket est invalide. |
| `STORAGE_BUCKET_EXISTS` | 409 | Un bucket de ce nom existe déjà pour le tenant. |
| `STORAGE_BUCKET_NOT_EMPTY` | 409 | Le bucket contient encore des objets vivants. |
| `STORAGE_OBJECT_NOT_FOUND` | 404 | L'objet n'existe pas pour ce tenant. |
| `STORAGE_OBJECT_NOT_AVAILABLE` | 409 | L'objet est en attente, archivé dans un état incompatible ou non libéré. |
| `STORAGE_OBJECT_QUARANTINED` | 423 | L'objet est en quarantaine et ne peut pas être téléchargé. |
| `STORAGE_OBJECT_DELETED` | 410 | L'objet a été supprimé. |
| `STORAGE_OBJECT_TOO_LARGE` | 413 | Le contenu dépasse la limite d'upload configurée. |
| `STORAGE_OBJECT_KEY_INVALID` | 422 | La clé est vide, trop longue ou contient un segment de traversée. |
| `STORAGE_CONTENT_TYPE_MISMATCH` | 422 | Le type MIME déclaré ne correspond pas au contenu détecté. |
| `STORAGE_CONTENT_TYPE_BLOCKED` | 415 | Le type de contenu ou l'extension est interdit par la politique. |
| `STORAGE_PRESIGN_INVALID` | 401 | Le jeton présigné est malformé, altéré ou inconnu. |
| `STORAGE_PRESIGN_EXPIRED` | 410 | Le jeton présigné a expiré. |
| `STORAGE_PRESIGN_SCOPE_DENIED` | 403 | Le jeton ne couvre pas ce tenant, principal, opération ou type de contenu. |
| `STORAGE_PRESIGN_LIMIT_EXCEEDED` | 413 | La taille demandée dépasse la borne du jeton. |
| `STORAGE_MULTIPART_NOT_FOUND` | 404 | L'upload multipart n'existe pas pour ce tenant. |
| `STORAGE_MULTIPART_INVALID` | 422 | L'opération multipart est invalide pour l'état courant. |
| `STORAGE_MULTIPART_PART_INVALID` | 422 | Un numéro de partie, un hash ou un contenu est invalide. |
| `STORAGE_MULTIPART_PART_TOO_SMALL` | 413 | Une partie est plus petite que le minimum configuré. |
| `STORAGE_MULTIPART_INCOMPLETE` | 409 | Des parties manquent ou ne sont pas contiguës depuis 1. |
| `STORAGE_MULTIPART_EXPIRED` | 410 | L'upload multipart a expiré. |
| `STORAGE_QUOTA_NOT_FOUND` | 404 | Le quota n'existe pas pour ce tenant. |
| `STORAGE_QUOTA_EXCEEDED` | 429 | Une dimension de quota est dépassée ; `details.dimension` l'identifie. |
| `STORAGE_QUOTA_INVALID` | 422 | La définition du quota est invalide. |
| `STORAGE_SCAN_FAILED` | 502 | Le scan antivirus a échoué et la politique fail-closed s'applique. |
| `STORAGE_SCAN_INFECTED` | 422 | Le contenu a été détecté comme malveillant. |
| `STORAGE_VARIANT_INVALID` | 422 | L'image ou le profil de variante est invalide. |
| `STORAGE_VARIANT_NOT_FOUND` | 404 | La variante n'existe pas pour ce tenant. |
| `STORAGE_LIFECYCLE_RULE_NOT_FOUND` | 404 | La règle de cycle de vie n'existe pas pour ce tenant. |
| `STORAGE_LIFECYCLE_INVALID` | 422 | La règle de cycle de vie est invalide. |
| `STORAGE_REFERENCE_CONFLICT` | 409 | Un autre module référence l'objet ; la suppression a été refusée. |
| `STORAGE_UPLOAD_NOT_FOUND` | 404 | La session d'upload n'existe pas pour ce tenant. |
| `STORAGE_UPLOAD_EXPIRED` | 410 | La session d'upload a expiré. |

## Pistes de remédiation

- `STORAGE_CONFIG_INVALID` : lancez `raiton storage doctor --json` ; le champ fautif est nommé.
- `STORAGE_SECRET_MISSING` : définissez la variable d'environnement indiquée dans `details` ou utilisez le fournisseur memory/local en développement.
- `STORAGE_ADAPTER_INCOMPLETE` : régénérez l'adaptateur avec `raiton storage generate` et implémentez les méthodes manquantes.
- `STORAGE_QUOTA_EXCEEDED` : lisez `details.dimension` (`bytes`, `objects`, `bandwidth`), puis augmentez le quota ou supprimez des objets.
- `STORAGE_REFERENCE_CONFLICT` : supprimez les références amont, ou forcez la suppression avec un motif explicite et une trace d'audit.
- `STORAGE_SCAN_INFECTED` : gardez l'objet en quarantaine ; ne le libérez qu'après une revue documentée de faux positif.
