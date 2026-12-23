import {RaitonCommand} from "raiton/core"
import type {Command} from "commander"
import {StorageCliService, type CliResult} from "../cli/service.ts"

function emit(result: CliResult, options: Record<string, any> = {}): void {
  if (result.data !== undefined) {
    if (options.json || options.ci) {
      const payload = Array.isArray(result.data)
        ? {code: result.code, data: result.data}
        : {code: result.code, ...((result.data && typeof result.data === "object") ? result.data as object : {result: result.data})}
      process.stdout.write(JSON.stringify(payload) + "\n")
    } else if (result.message) {
      process.stdout.write(`${result.message}\n`)
    } else if (typeof result.data === "string") {
      process.stdout.write(`${result.data}\n`)
    } else {
      process.stdout.write(JSON.stringify(result.data, null, 2) + "\n")
    }
  } else if (result.message) {
    if (options.json || options.ci) process.stdout.write(JSON.stringify({code: result.code, message: result.message}) + "\n")
    else process.stdout.write(`${result.message}\n`)
  }
  process.exitCode = result.code
}

export abstract class StorageDomainCommand extends RaitonCommand {
  protected readonly service: StorageCliService

  constructor(cli: Command, workdir: string, appdir = "") {
    super(cli, workdir, appdir)
    this.service = new StorageCliService(workdir)
  }

  protected get storageParent(): Command {
    const existing = this.cli.commands.find(command => command.name() === "storage")
    if (existing) return existing
    return this.cli
      .command("storage")
      .description("Stockage de fichiers et médias (@raiton/storage)")
  }

  protected define(parent: Command, name: string, description: string, configure: (command: Command) => void): Command {
    const existing = parent.commands.find(command => command.name() === name)
    if (existing) {
      if ((existing as any).__raitonStorageCommand) return existing
      const index = parent.commands.indexOf(existing)
      if (index >= 0) (parent.commands as Command[]).splice(index, 1)
    }
    const command = parent.command(name).description(description)
    ;(command as any).__raitonStorageCommand = true
    configure(command)
    return command
  }

  protected options(command: any): Record<string, any> {
    if (command && typeof command.opts === "function") return command.opts()
    return command && typeof command === "object" ? command : {}
  }

  protected async done(result: CliResult | Promise<CliResult>, options: Record<string, any> = {}): Promise<void> {
    emit(await result, options)
  }
}

export default class StorageCommand extends StorageDomainCommand {
  readonly name = "storage"
  readonly description = "Stockage de fichiers et médias (@raiton/storage)"
  readonly version = "0.1.0-beta.3"

  register(): void {
    const storage = this.storageParent

    this.define(storage, "init", "Initialise @raiton/storage dans une application Raiton", command => {
      command
        .option("--preset <preset>", "local, team, regulated", "local")
        .option("--capabilities <liste>", "Capacités séparées par des virgules")
        .option("--mode <mode>", "single, multi", "single")
        .option("--adapter <nom>", "Adaptateur (memory)")
        .option("--provider <nom>", "Fournisseur par défaut (memory, local, s3, r2, gcs)")
        .option("--bucket <nom>", "Bucket distant du fournisseur")
        .option("--buckets <liste>", "Buckets logiques séparés par des virgules")
        .option("--access <access>", "private, public, signed")
        .option("--root <dir>", "Racine du fournisseur local")
        .option("--region <region>", "Région du fournisseur")
        .option("--orm <orm>", "prisma, drizzle, typeorm, kysely, sequelize, generic")
        .option("--dialect <dialect>", "postgres, mysql, sqlite", "postgres")
        .option("--directory <dir>", "Répertoire de persistance", "source/database")
        .option("--dry-run", "Aucune écriture")
        .option("--yes", "Mode non interactif")
        .option("--force", "Remplace la configuration existante")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.init(this.options(cmd)), this.options(cmd)))
    })

    this.define(storage, "doctor", "Diagnostique la configuration, l'adaptateur, les quotas et le scanner", command => {
      command.option("--json", "Sortie JSON").option("--ci", "Sortie CI")
        .action((cmd: Command) => this.done(this.service.doctor(this.options(cmd)), this.options(cmd)))
    })

    this.define(storage, "capabilities", "Liste les capacités et leur disponibilité", command => {
      command.option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.capabilities(this.options(cmd)), this.options(cmd)))
    })

    this.define(storage, "bucket", "Crée, liste ou supprime un bucket", command => {
      command
        .option("--name <nom>", "Nom du bucket")
        .option("--delete [nom]", "Supprime un bucket")
        .option("--provider <nom>", "Fournisseur")
        .option("--region <region>", "Région")
        .option("--access <access>", "private, public, signed")
        .option("--versioning", "Active le versioning")
        .option("--force", "Supprime un bucket non vide")
        .option("--tenant <id>", "Tenant")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.bucket(this.options(cmd)), this.options(cmd)))
    })

    this.define(storage, "upload", "Uploade un fichier en mode local", command => {
      command
        .option("--bucket <nom>", "Bucket cible")
        .option("--key <clé>", "Clé de l'objet")
        .option("--file <fichier>", "Fichier à uploader")
        .option("--content-type <type>", "Type MIME déclaré")
        .option("--classification <niveau>", "public, internal, pii, sensitive, secret")
        .option("--tenant <id>", "Tenant")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.upload(this.options(cmd)), this.options(cmd)))
    })

    this.define(storage, "presign", "Génère une URL d'upload ou de téléchargement bornée", command => {
      command
        .option("--bucket <nom>", "Bucket cible")
        .option("--key <clé>", "Clé de l'objet")
        .option("--operation <op>", "put ou get", "put")
        .option("--content-type <type>", "Type MIME borné")
        .option("--max-size <octets>", "Taille maximale")
        .option("--ttl <secondes>", "Durée de validité")
        .option("--principal <id>", "Principal borné")
        .option("--tenant <id>", "Tenant")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.presign(this.options(cmd)), this.options(cmd)))
    })

    this.define(storage, "lifecycle", "Déclare, liste ou applique les règles de cycle de vie", command => {
      command
        .option("--name <nom>", "Nom de la règle")
        .option("--bucket <nom>", "Bucket")
        .option("--prefix <préfixe>", "Préfixe de clé")
        .option("--action <action>", "retention, archive, transition, delete", "archive")
        .option("--after <jours>", "Âge minimal en jours", "30")
        .option("--transition-class <classe>", "Classe de stockage cible")
        .option("--run", "Applique les règles")
        .option("--rule <id>", "Règle à appliquer")
        .option("--dry-run", "Simulation sans écriture")
        .option("--tenant <id>", "Tenant")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.lifecycle(this.options(cmd)), this.options(cmd)))
    })

    this.define(storage, "generate", "Génère le schéma SQL et le squelette d'adaptateur", command => {
      command
        .option("--orm <orm>", "prisma, drizzle, typeorm, kysely, sequelize, generic", "generic")
        .option("--dialect <dialect>", "postgres, mysql, sqlite", "postgres")
        .option("--out <dir>", "Répertoire de sortie", "source/database")
        .option("--prefix <prefix>", "Préfixe des tables", "")
        .option("--dry-run", "Aucune écriture")
        .option("--json", "Sortie JSON")
        .action((cmd: Command) => this.done(this.service.generate(this.options(cmd)), this.options(cmd)))
    })

    storage.action((cmd: Command) => this.done(this.service.doctor(this.options(cmd)), this.options(cmd)))
  }
}
