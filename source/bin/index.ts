#!/usr/bin/env node
import "reflect-metadata"
import {Command} from "commander"
import {RaitonCommands, RaitonConfig} from "raiton/core"
import StorageCommand from "../commands/definitions.ts"

const cli = new Command().name("raiton-storage").version("0.1.0-beta.3")

try {
  await RaitonConfig.sync(process.cwd())
} catch {
  // The standalone binary remains usable outside a Raiton project; commands
  // report a clear prerequisite error instead of crashing.
}

const appdir = new URL("../..", import.meta.url).pathname
const harvester = new RaitonCommands(cli, appdir, process.cwd())
await harvester.harvest()
const storageCommand = cli.commands.find(command => command.name() === "storage")
if (!storageCommand || !storageCommand.commands.some(command => command.name() === "init")) {
  const command = new StorageCommand(cli, process.cwd(), appdir)
  command.register()
}
cli.parse(process.argv)
