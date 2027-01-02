#!/usr/bin/env node
/**
 * functype CLI - API documentation for LLMs
 *
 * Usage:
 *   npx functype              # Overview of all types
 *   npx functype <Type>       # Detailed type documentation
 *   npx functype interfaces   # Interface reference
 *   npx functype doctor [dir] # Check that the lint rules that catch lost errors are running
 *   npx functype upgrade --from 2.3.0 [dir] # List what changed since, and where to look
 *   npx functype --json       # JSON output (works with any command)
 *   npx functype --full       # Full TypeScript interfaces with JSDoc
 */

import { Match } from "@/conditional"
import { List } from "@/list"
import { Option } from "@/option"

import { diagnose, formatFindings, hasProblem } from "./doctor/diagnose"
import { inspect } from "./doctor/inspect"
import {
  formatInterfaces,
  formatJson,
  formatOverview,
  formatType,
  getAllTypeNames,
  getInterfacesData,
  getOverviewData,
  getType,
} from "./formatters"
import { FULL_INTERFACES } from "./full-interfaces"
import { formatReport, isDirectory, parseVersion, report } from "./upgrade/report"

/** CLI flags parsed from arguments */
interface Flags {
  json: boolean
  full: boolean
  help: boolean
  /** The version after `--from`, for `upgrade`. */
  from: Option<string>
}

/** Parse CLI arguments into flags and filtered args */
const parseArgs = (
  argv: string[],
): {
  flags: Flags
  args: List<string>
} => {
  const allArgs = List(argv.slice(2).flatMap((arg) => (arg.startsWith("--from=") ? ["--from", arg.slice(7)] : [arg])))
  const from = allArgs.indexOf("--from")
  // `--from 2.3.0` takes the next argument, so that one isn't a command or a directory.
  const rawArgs = from === -1 ? allArgs : allArgs.removeAt(from + 1)
  return {
    flags: {
      json: rawArgs.contains("--json"),
      full: rawArgs.contains("--full"),
      help: rawArgs.exists((a) => a === "--help" || a === "-h"),
      from: from === -1 ? Option.none() : allArgs.get(from + 1),
    },
    args: rawArgs.filter((a) => !a.startsWith("--") && a !== "-h"),
  }
}

/** Get full interface definition for a type (case-insensitive) */
const getFullInterface = (typeName: string): Option<string> =>
  Option(FULL_INTERFACES[typeName]).orElse(() =>
    List(Object.entries(FULL_INTERFACES))
      .find(([name]) => name.toLowerCase() === typeName.toLowerCase())
      .map(([, def]) => def),
  )

/** Format all full interfaces for output */
const formatAllFullInterfaces = (): string => {
  const header = List<string>(["FULL INTERFACE DEFINITIONS", "=".repeat(60), ""])

  const lines = List(Object.entries(FULL_INTERFACES)).foldLeft(header)((acc, [name, def]) =>
    acc.concat(List([`// ${name}`, def, "", "-".repeat(60), ""])),
  )

  return lines.toArray().join("\n").trimEnd()
}

/** Print help message */
const printHelp = (): void => {
  console.log(`functype - API documentation for LLMs

USAGE
  npx functype              Show overview of all types
  npx functype <Type>       Show detailed type documentation
  npx functype interfaces   Show interface reference
  npx functype doctor [dir] Check that the lint rules that catch lost errors are running (exits 1 if not)
  npx functype upgrade --from <version> [dir]
                            List what changed since that version, and the lines to look at

OPTIONS
  --full                    Show full TypeScript interface with JSDoc
  --json                    Output as JSON instead of markdown
  --help, -h                Show this help message

EXAMPLES
  npx functype              # Overview of all data structures
  npx functype Option       # Detailed Option documentation
  npx functype either       # Case-insensitive lookup
  npx functype interfaces   # All interface definitions
  npx functype doctor       # Check this project's functype setup
  npx functype doctor packages/api # Check one package of a monorepo
  npx functype upgrade --from 2.3.0 # After an upgrade from 2.3.0: what to check
  npx functype --json       # Overview as JSON
  npx functype Option --json # Option as JSON
  npx functype Option --full # Full TypeScript interface
  npx functype --full       # All full interfaces (large output!)
`)
}

/** Handle unknown type error */
const handleUnknownType = (command: string): void => {
  console.error(`Unknown type: ${command}`)
  console.error("")
  console.error(`Available types: ${getAllTypeNames().join(", ")}`)
  console.error("")
  console.error("Use: npx functype interfaces - for interface reference")
  process.exit(1)
}

/** Output a result to console */
const output = (content: string): void => console.log(content)

/** Handle type lookup command */
const handleTypeLookup = (command: string, flags: Flags): void =>
  Option(getType(command)).fold(
    () => handleUnknownType(command),
    (result) => {
      if (flags.full) {
        getFullInterface(result.name).fold(
          () => output(flags.json ? formatJson({ [result.name]: result.data }) : formatType(result.name, result.data)),
          (fullInterface) =>
            output(flags.json ? formatJson({ [result.name]: { ...result.data, fullInterface } }) : fullInterface),
        )
      } else {
        output(flags.json ? formatJson({ [result.name]: result.data }) : formatType(result.name, result.data))
      }
    },
  )

/** Check a project's functype setup. Exits 1 on a problem, so CI can run it. */
const handleDoctor = (target: string, flags: Flags): void => {
  const inspection = inspect(target)
  const findings = diagnose(inspection)
  const ok = !hasProblem(findings)
  output(
    flags.json
      ? formatJson({ directory: inspection.directory, ok, findings })
      : formatFindings(inspection.directory, findings),
  )
  // Not process.exit, which can cut off output still being written to a pipe.
  if (!ok) process.exitCode = 1
}

/** Lists what an upgrade changed. Exits 0 whatever lines it finds: a line worth a look isn't an error. */
const handleUpgrade = (target: string, flags: Flags): void => {
  const refuse = (message: string): void => {
    console.error(message)
    process.exitCode = 1
  }
  if (!isDirectory(target)) return refuse(`${target} isn't a directory`)
  flags.from.flatMap(parseVersion).fold(
    () => refuse("Name the version you upgraded from, as numbers: npx functype upgrade --from 2.3.0"),
    (from) => {
      const result = report(target, from)
      output(flags.json ? formatJson(result) : formatReport(result))
    },
  )
}

/** The directory after a command, or the current one. */
const targetOf = (args: List<string>): string =>
  args
    .drop(1)
    .headOption()
    .getOrElse(() => ".")

/** Main CLI entry point */
const main = (): void => {
  const { flags, args } = parseArgs(process.argv)

  Match(true)
    .when(
      () => flags.help,
      () => printHelp(),
    )
    .when(
      () => args.isEmpty,
      () =>
        flags.full
          ? output(flags.json ? formatJson(FULL_INTERFACES) : formatAllFullInterfaces())
          : output(flags.json ? formatJson(getOverviewData()) : formatOverview()),
    )
    .when(
      () => args.headOption().contains("interfaces"),
      () => output(flags.json ? formatJson(getInterfacesData()) : formatInterfaces()),
    )
    .when(
      () => args.headOption().contains("doctor"),
      () => handleDoctor(targetOf(args), flags),
    )
    .when(
      () => args.headOption().contains("upgrade"),
      () => handleUpgrade(targetOf(args), flags),
    )
    .default(() =>
      args.headOption().fold(
        () => output(flags.json ? formatJson(getOverviewData()) : formatOverview()),
        (command) => handleTypeLookup(command, flags),
      ),
    )
}

main()
