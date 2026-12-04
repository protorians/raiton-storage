# Guide de migration — @raiton/storage

[English](./migration.md) | **Français**

## Politique de versionnement

- Le paquet suit SemVer. Les versions `0.x` peuvent encore ajuster le contrat d'adaptateur.
- `CONFIG_VERSION` versionne `raiton-storage.config.json`. Un fichier de configuration avec une version inconnue est refusé avant le démarrage.
- `CONTRACT_VERSION` versionne la surface publique CQRS/HTTP/événements. Une rupture impose une version majeure, une note de migration et un snapshot de contrats mis à jour.
- Les changements d'adaptateur, de payload d'événement, de route et de configuration sont rupturants lorsqu'un hôte existant échouerait ou changerait de comportement.

## Passer à 0.1.0

Il s'agit de la première implémentation du socle. Il n'y a pas de données d'exécution à migrer depuis une version précédente.

1. Installez le paquet :

   ```bash
   bun add @raiton/storage@^0.1.0
   ```

2. Initialisez ou relisez la configuration :

   ```bash
   bunx raiton-storage storage init --preset local
   bunx raiton-storage storage doctor --json
   ```

3. Générez le plan de persistance si vous utilisez une base :

   ```bash
   bunx raiton-storage storage generate --orm prisma --dialect postgres
   ```

4. Implémentez le `StorageAdapter` généré avec votre ORM. Les octets restent chez les fournisseurs ; l'adaptateur ne stocke que les métadonnées.

5. Montez `StoragePlugin` dans l'application Raiton, ou appelez `StorageRuntime.use(kernel)` dans les tests et scripts.

6. Configurez un secret de signature stable et les identifiants des fournisseurs en production :

   ```bash
   RAITON_STORAGE_PRESIGN_SECRET=...
   RAITON_STORAGE_S3_ACCESS_KEY=...
   RAITON_STORAGE_S3_SECRET_KEY=...
   ```

## Changements de configuration

- Une capacité inconnue, une dépendance manquante, un adaptateur incomplet, un secret absent ou une valeur hors bornes provoque une erreur au démarrage par conception. Corrigez le champ nommé plutôt que de désactiver la validation.
- Désactiver une capacité retire ses routes, commandes, outils MCP et consommateurs. Les lignes existantes et les octets chez le fournisseur ne sont pas supprimés.
- Les clés de `providers.list` sont des noms logiques utilisés par les buckets. Le `kind` sélectionne l'implémentation (`memory`, `local`, `s3`, `r2`, `gcs`).
- Changer le fournisseur par défaut ne déplace pas les objets existants. Déclarez un nouveau bucket ou lancez un job de copie explicite.
- `persistence.orm` active la recherche de l'adaptateur généré. Régénérez l'adaptateur après un changement d'ORM ou de dialecte.

## Changements du contrat d'adaptateur

L'interface `StorageAdapter` est la frontière de persistance. Lorsqu'elle change :

1. Incrémentez la version majeure du paquet (ou mineure pendant `0.x`).
2. Régénérez l'adaptateur avec `raiton storage generate`.
3. Implémentez les méthodes ajoutées et conservez le filtrage par tenant sur chaque liste et lecture.
4. Exécutez `bun run typecheck` et `bun test tests` dans le projet hôte.
5. Documentez le changement ici et dans `CHANGELOG.md`.

Le squelette généré lève une erreur sur chaque méthode non implémentée : un adaptateur incomplet est donc détecté par `StorageKernel.validate()` avant la première requête lorsque son tableau `capabilities` est incomplet.

## Changements de payload d'événement

Les noms d'événements sont versionnés par `defineEvent`. Ajouter un champ optionnel est rétrocompatible. Supprimer ou renommer un champ, changer un type ou un sens exige une nouvelle version d'événement et une note de migration. Les snapshots de contrats doivent être régénérés.

## Changements de route et de commande

Les chemins HTTP, noms CQRS et noms d'outils MCP sont publics. Un renommage est rupturant. Conservez l'ancien chemin en alias pendant au moins une version mineure et documentez la dépréciation dans `CHANGELOG.md`.

## Changements de jeton présigné

Les payloads portent `version: 1`. Changer la forme du payload ou l'entrée de signature exige une nouvelle version et une fenêtre de support pour les deux versions, car les jetons peuvent survivre à un déploiement.

## Retour arrière

- Retour de configuration : restaurez le `raiton-storage.config.json` précédent. Les champs inconnus sont ignorés ; les valeurs de capacité inconnues sont refusées.
- Retour d'adaptateur : conservez l'implémentation précédente et des migrations additives. Ne supprimez jamais une colonne encore lue par une révision antérieure.
- Retour de fournisseur : les objets écrits par un fournisseur plus récent doivent rester lisibles par l'ancien. Gardez les clés et types de contenu stables.
- Retour de presign : invalidez les jetons en faisant tourner le secret de signature. Les anciens jetons échouent alors avec `STORAGE_PRESIGN_INVALID`.

## Obtenir de l'aide

Lancez `raiton storage doctor --json` et joignez le tableau `checks`, la version du paquet, la version de Raiton et la configuration expurgée à toute issue. N'incluez jamais d'identifiants, de jetons présignés ni d'octets d'objet.
