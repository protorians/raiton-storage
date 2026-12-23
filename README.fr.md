# @raiton/storage — Stockage exécutable pour fichiers et médias

[English](./README.md) | **Français**

> Fournisseurs S3, R2, GCS et local, URLs présignées, upload multipart, variantes d'images, quotas, antivirus et cycle de vie.

**Famille** : Application Services & DX  
**Framework cible** : Raiton `6.23.2-beta.51`

## Objectif

`@raiton/storage` transforme la politique de stockage en contrôles exécutables : un contrat de fournisseur unique pour S3, R2, GCS, local et mémoire, des URLs présignées bornées, des uploads multipart repris, des plans de variantes d'images, des quotas par tenant/utilisateur/bucket, une quarantaine antivirus et des règles de cycle de vie. Il orchestre le runtime Raiton hôte et ne réimplémente ni auth, ni crypto, ni queue, ni ORM.

Le module est consommé par `@raiton/knowledge`, `@raiton/notify`, `@raiton/trust`, `@raiton/studio` et les kits métier uniquement via des paquets npm publiés.

## Capacités

| Capacité | Ce qu'elle apporte | Dépend de | État |
|---|---|---|---|
| `foundation` | Noyau, configuration validée, adaptateur, plugin, diagnostic et cycle de vie. | — | Implémentée |
| `providers` | Fournisseurs S3, R2, GCS, local et mémoire, buckets et objets. | foundation | Implémentée |
| `presigned` | URLs d'upload et de téléchargement signées, bornées et expirables. | providers | Implémentée |
| `multipart` | Initiation, parties, reprise, finalisation idempotente et nettoyage. | providers | Implémentée |
| `images` | Validation, plans redimensionnement/recadrage/format/qualité et suppression EXIF. | providers | Implémentée |
| `quotas` | Quotas par tenant/utilisateur/bucket, usage, métriques et refus explicites. | providers | Implémentée |
| `antivirus` | Scan, quarantaine, reprise et politique de rejet. | providers | Implémentée |
| `lifecycle` | Rétention, archivage, transition de classe et suppression. | providers | Implémentée |

Chaque capacité s'active indépendamment. Une capacité désactivée ne monte ni route, ni table, ni commande, ni outil MCP, ni consommateur. La désactivation ne supprime jamais les données existantes.

## Démarrage rapide

```bash
bun install
bun run typecheck
bun test tests
bun source/bin/index.ts storage init --preset local
bun source/bin/index.ts storage doctor --json
```

```ts
import "reflect-metadata"
import {
  MemoryStorageAdapter,
  StorageRuntime,
  createStorageKernel,
} from "@raiton/storage"

const kernel = createStorageKernel({}, {
  adapter: new MemoryStorageAdapter(),
  // Secret de développement uniquement. Préférez RAITON_STORAGE_PRESIGN_SECRET ou @raiton/vault.
  secret: "development-signing-secret-0123456789",
})
StorageRuntime.use(kernel)

await kernel.buckets.declare({name: "assets", access: "private", tenantId: "t1"})

const object = await kernel.uploads.finalizeUpload({
  bucket: "assets",
  key: "docs/readme.txt",
  body: new TextEncoder().encode("hello storage"),
  contentType: "text/plain",
  tenantId: "t1",
})

const signed = await kernel.presigned.issue({
  bucket: "assets",
  key: "docs/upload.txt",
  operation: "put",
  contentType: "text/plain",
  maxSize: 1024,
  ttlSeconds: 300,
  tenantId: "t1",
})

const health = await kernel.health()
```

## Artifact Bridge

Le Bolt se consomme via l'**Artifact Bridge** Raiton, chemin d'intégration par défaut. Son `package.json` déclare :

```json
"raiton": { "artifacts": "./source/artifacts.ts" }
```

Le bridge découvre et monte `StoragePlugin`, les handlers CQRS, les événements, les contrats HTTP, `StorageMcpServer`, les outils d'agents, les ressources Studio et les descripteurs de jobs. Le code applicatif n'appelle pas `app.register(new StoragePlugin())` et ne câble aucune surface à la main. Le plugin programmatique reste disponible via `@raiton/storage/plugin` pour les intégrations hors bridge.

## Répartition des responsabilités

| Sujet | Propriétaire |
|---|---|
| Octets des objets et topologie des buckets | Fournisseurs `@raiton/storage` |
| Signature, bornes et expiration des URLs présignées | `@raiton/storage` |
| État multipart, hashes et ordre des parties | `@raiton/storage` |
| Plans de variantes d'images et politique EXIF | `@raiton/storage` (sans dépendance codec) |
| Quotas et dimensions d'usage | `@raiton/storage` |
| Orchestration antivirus et quarantaine | `@raiton/storage` (scanner remplaçable) |
| Règles de cycle de vie et conflits de référence | `@raiton/storage` + hooks des modules |
| Authentification, scopes et résolution du tenant | Raiton auth / application hôte |
| Clés de chiffrement et opérations KMS/HSM | `@raiton/vault` |
| Classification, rétention et preuves DSR | `@raiton/compliance` |
| Files, retries, DLQ et outbox | Files Raiton |
| Base de données et ORM | Application hôte, via l'adaptateur généré |

## Surfaces publiques

- **REST** : contrats schema-first dans `STORAGE_HTTP_CONTRACTS`, délégués aux mêmes handlers CQRS.
- **GraphQL** : métadonnées optionnelles dans `STORAGE_GRAPHQL_FIELDS`.
- **MCP** : `storage.put`, `storage.get`, `storage.list`, `storage.presign`.
- **Agents** : `STORAGE_AGENT_TOOLS` avec scopes, sans coupler le cœur à un LLM.
- **CLI** : `raiton storage init`, `doctor`, `capabilities`, `bucket`, `upload`, `presign`, `lifecycle`, `generate`.
- **Studio** : `STORAGE_STUDIO_RESOURCES` générées depuis les contrats.
- **Jobs** : scan, variantes, cycle de vie, nettoyage multipart et réconciliation des quotas dans `planStorageJobs(config)`.

## APIs

```ts
kernel.buckets.declare({name, provider?, access?, tenantId?})
kernel.buckets.get(name, tenantId?)
kernel.buckets.list({tenantId?})
kernel.buckets.delete(name, tenantId?, {force?})

kernel.uploads.finalizeUpload({bucket, key, body, contentType, tenantId?})
kernel.uploads.getObject({bucket, key, objectId?, download?, tenantId?})
kernel.uploads.listObjects({bucket?, prefix?, status?, tenantId?})
kernel.uploads.deleteObject({bucket?, key?, objectId?, force?, tenantId?})

kernel.presigned.issue({bucket, key, operation, principalId?, contentType?, maxSize?, ttlSeconds?})
kernel.presigned.verify(token, {operation?, tenantId?, principalId?, contentType?, size?})

kernel.multipart.initiate({bucket, key, contentType, size?, ttlSeconds?})
kernel.multipart.uploadPart({uploadId, partNumber, body})
kernel.multipart.complete({uploadId, parts?})
kernel.multipart.abort(uploadId)
kernel.multipart.cleanup()

kernel.images.create({bucket, key?, objectId?, profile})
kernel.images.list({objectId?, bucket?, tenantId?})

kernel.quotas.declare({scope, principalId?, bucket?, maxBytes?, maxObjects?, maxBandwidthBytes?})
kernel.quotas.usage(tenantId?, bucket?)
kernel.quotas.metrics(tenantId?)

kernel.antivirus.scanObject({bucket?, key?, objectId?, tenantId?})
kernel.antivirus.release({objectId?, bucket?, key?, reason?})
kernel.lifecycle.declare({name, bucket, action, afterDays, prefix?, transitionClass?})
kernel.lifecycle.run({dryRun?, ruleId?, tenantId?})
kernel.health()
```

## Fournisseurs et persistance

- `StorageProvider` est le contrat au niveau des octets (`put`, `get`, `head`, `delete`).
- `MemoryStorageProvider` est déterministe pour les tests et les évaluations d'agents.
- `LocalStorageProvider` écrit sous une racine configurée et rejette la traversée de chemin avant toute écriture.
- `S3CompatibleStorageProvider` implémente la signature AWS SigV4 pour S3, Cloudflare R2 et l'endpoint d'interopérabilité XML de GCS, sans SDK externe.
- `StorageAdapter` est ORM-agnostique et ne stocke que les métadonnées. Générez le SQL et un squelette d'adaptateur avec `raiton storage generate --orm prisma --dialect postgres`.
- `buckets` dans la configuration est une liste de contrôle au démarrage : chaque bucket déclaré est validé et `doctor` avertit lorsqu'il n'a pas encore été déclaré à l'exécution.

Les variantes d'images sont des plans déterministes (dimensions cibles, format, qualité, politique EXIF). Le module n'a volontairement aucune dépendance codec image ; un worker hôte peut matérialiser les variantes planifiées.

## Invariants de sécurité

- Les jetons présignés sont signés HMAC-SHA256 et bornés par tenant, principal, opération, type de contenu, taille et TTL. Un jeton altéré, expiré ou hors périmètre échoue avec une erreur stable et opaque.
- Les filtres de tenant échouent en mode fermé. Un accès croisé retourne le même refus qu'une ressource absente.
- Un objet ne devient `available` qu'après un scan propre. Un upload infecté ou interdit est mis en quarantaine et audité.
- Aucun secret n'est journalisé, persisté ou inclus dans les snapshots de contrats. Les contextes d'audit masquent les clés ressemblant à des secrets.
- Le fournisseur local rejette `..`, les segments vides et les échappements absolus avant de toucher au système de fichiers.
- Les quotas sont vérifiés avant l'upload et avant le téléchargement, avec la dimension dépassée dans les détails de l'erreur.

## Documentation

- [Catalogue d'erreurs](./docs/errors.md) · [Français](./docs/errors.fr.md)
- [Sécurité](./docs/security.md) · [Français](./docs/security.fr.md)
- [Migration](./docs/migration.md) · [Français](./docs/migration.fr.md)
- [Guide agents](./AGENTS.md) · [llms.txt](./llms.txt)
- [Changelog](./CHANGELOG.md)

## Tests

```bash
bun test tests
```

La suite couvre les défauts du socle, la configuration fail-closed, les adaptateurs incomplets, les bornes et l'altération des URLs présignées, les quotas, l'ordre et l'idempotence multipart, les plans de variantes d'images, la quarantaine antivirus, le dry-run et les conflits de référence du cycle de vie, l'isolation multi-tenant, le fournisseur local, les bus CQRS, la CLI et un snapshot versionné des contrats.

## Déploiement

- `alpha` : prototypes précoces, dist-tag npm `alpha`.
- `beta` : branche de travail et de validation, dist-tag npm `beta`.
- `main` : stable, dist-tag npm `latest`.

Le workflow de publication exécute `bun install --frozen-lockfile`, `bun run typecheck`, `bun test tests`, publie avec provenance et crée un tag et une release GitHub pour chaque nouvelle version publiée. Les versions prerelease utilisent le tag `next` lorsque nécessaire.

## Principes

1. Pas de stockage sans tenant ni politique : échec explicite, jamais permissif.
2. Aucun secret embarqué : les identifiants viennent de l'environnement, de `@raiton/vault` ou du signataire fourni par l'hôte.
3. Un handler par action : REST, GraphQL, MCP, CLI et Studio délèguent au même handler CQRS.
4. Le cœur est ORM-agnostique et fournisseur-agnostique ; les fournisseurs local et mémoire gardent le module testable seul.
5. La suppression est explicite et traçable : les références sont vérifiées, les actions de cycle de vie sont auditées et le dry-run est supporté.

## Licence

MIT — voir les métadonnées du dépôt. Le paquet est publié sous `@raiton/storage` sur npmjs.
