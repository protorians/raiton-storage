# Guide de sécurité — @raiton/storage

[English](./security.md) | **Français**

## Modèle de menace

`@raiton/storage` considère que l'application hôte possède l'authentification, l'autorisation et la résolution du tenant. Le module applique la politique de stockage et doit échouer en mode fermé lorsqu'il ne peut pas prouver une décision.

Actifs protégés : octets des objets, métadonnées, topologie des buckets, jetons présignés, identifiants, verdicts de scan, compteurs de quotas et entrées d'audit.

Menaces principales : lectures inter-tenant, altération ou rejeu de jetons, uploads non bornés, fichiers malveillants, traversée de chemin dans le fournisseur local, épuisement de quotas, suppression accidentelle d'objets référencés et fuite de secrets dans les logs ou snapshots.

## Isolation des tenants

- Chaque entité porte un `tenantId` optionnel. En mode `multi`, les services exigent un tenant explicite avant toute liste.
- Les recherches combinent le nom du bucket et le tenant. Un bucket ou objet d'un autre tenant est signalé comme introuvable ; le refus ne révèle jamais son existence.
- Les payloads présignés incluent le tenant lorsque le bucket est rattaché à un tenant. La vérification exige une correspondance exacte.
- Les implémentations d'adaptateur doivent filtrer par tenant sur chaque liste et chaque lecture. Ne comptez pas sur l'appelant pour filtrer après chargement.

## URLs présignées

- Les jetons sont signés HMAC-SHA256 sur un payload JSON compact.
- Le payload lie version, opération (`put`/`get`), bucket, clé, tenant, principal, type de contenu, taille maximale, expiration et nonce aléatoire.
- La vérification compare la signature en temps constant et rejette les jetons malformés, expirés ou hors périmètre avec des erreurs stables et opaques.
- Les secrets de signature viennent de `RAITON_STORAGE_PRESIGN_SECRET` (ou du nom d'environnement configuré) ou d'un secret explicite fourni par l'hôte. Sans secret, le noyau génère un secret éphémère ; activez `presign.requireSecret` en production pour refuser ce mode.
- Ne placez jamais un secret dans une URL. Le jeton est le payload signé, pas un identifiant.

## Politique d'upload et antivirus

- Les uploads sont vérifiés contre `limits.maxUploadBytes` avant toute écriture.
- Le type MIME déclaré est comparé à la détection par octets magiques lorsque `limits.requireMimeMatch` est vrai. Une incohérence est refusée.
- Lorsque la capacité antivirus est active, `skipScan` est refusé. L'objet est persisté `pending`, scanné, puis marqué `available` uniquement sur verdict `clean`.
- Un contenu infecté ou interdit devient `quarantined` ; les téléchargements sont refusés avec `STORAGE_OBJECT_QUARANTINED`. La libération est explicite, auditée et exige le scope `storage:admin` sur les surfaces exposées.
- Le scanner déterministe sert aux tests et au développement local. Fournissez un vrai `AntivirusScanner` en production et gardez `antivirus.failClosed` activé.

## Quotas

- Les quotas portent sur les octets, le nombre d'objets et la bande passante, par tenant, utilisateur ou bucket.
- Les uploads et téléchargements appellent la vérification avant de toucher aux octets. Le refus inclut `details.dimension`.
- Les quotas par défaut sont prudents (1 Gio, 100 000 objets). Mettez une dimension à `0` pour la rendre illimitée.
- L'usage de bande passante est enregistré lorsqu'un téléchargement réussit.

## Fournisseur local

- La racine configurée est résolue en chemin absolu.
- Les clés sont découpées en segments ; les segments vides, `.` et `..` sont rejetés avant tout appel au système de fichiers.
- La cible résolue doit rester sous la racine. Toute tentative d'évasion échoue avec `STORAGE_OBJECT_KEY_INVALID`.
- Les répertoires de tenant et de bucket isolent les contenus sur disque. Les fournisseurs mémoire, local et S3-compatible préfixent les clés distantes par le tenant, afin que deux tenants ne partagent jamais un chemin.

## Secrets et observabilité

- Les identifiants sont lus dans des variables d'environnement nommées par la configuration. Ils ne sont jamais stockés dans les enregistrements, événements ou snapshots.
- Les contextes d'audit masquent les clés ressemblant à des secrets (token, password, secret, key, credential, signature).
- Les événements portent un identifiant, un horodatage UTC, un tenant, un acteur et un corrélateur. Ils ne portent jamais d'octets ni de jeton présigné.
- Les snapshots de contrats ne contiennent que des noms, chemins, scopes et versions.

## Hooks Vault et conformité

- `StorageVaultHook` peut chiffrer les octets avant l'écriture chez le fournisseur et déchiffrer à la lecture lorsqu'un objet est classifié `sensitive`/`secret` ou marqué chiffré.
- `StorageComplianceHook` peut classifier un objet et fournir une durée de rétention ; le résultat est persisté en métadonnées et `retentionUntil`.
- `StorageModuleHooks.references()` permet aux autres modules de déclarer qu'ils référencent un objet. La suppression et le cycle de vie vérifient les références avant d'agir.

## Checklist opérationnelle

- [ ] `presign.requireSecret` est activé et le secret provient d'un gestionnaire de secrets.
- [ ] Les identifiants des fournisseurs distants sont injectés depuis l'environnement ou Vault.
- [ ] Le mode multi-tenant est activé lorsque plusieurs tenants partagent le déploiement.
- [ ] Un scanner antivirus de production est configuré en fail-closed.
- [ ] Les quotas sont déclarés par tenant et surveillés.
- [ ] Les jobs de cycle de vie tournent avec un jeu de règles revu et un dry-run préalable.
- [ ] La rétention et l'accès aux audits sont gouvernés par `@raiton/compliance`.
