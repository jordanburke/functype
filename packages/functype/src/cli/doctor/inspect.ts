/**
 * Reads what `functype doctor` needs from a project. It asks the project's own ESLint or Oxlint for the
 * resolved config (`--print-config`), since presets make the config file alone say little. That loads the
 * project's config, as linting it does. Nothing is written.
 */
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve } from "node:path"

import { Try } from "@/try"

import type { Inspection, LintConfig, LintFailure, Override, Severities, Severity } from "./diagnose"

type Json = Readonly<Record<string, unknown>>

const OXLINT_CONFIGS = [".oxlintrc.json", ".oxlintrc.jsonc", "oxlint.config.ts", "oxlint.config.mts"]
const ESLINT_CONFIGS = ["js", "mjs", "cjs", "ts", "mts", "cts"].map((ext) => `eslint.config.${ext}`)
const PREFIX = "functype/"
const TIMEOUT_MS = 120_000
/** How many source files to try before giving up on finding one ESLint doesn't ignore. */
const ESLINT_TRIES = 5

const isJson = (value: unknown): value is Json => typeof value === "object" && value !== null && !Array.isArray(value)
const asJson = (value: unknown): Json => (isJson(value) ? value : {})
const asArray = (value: unknown): ReadonlyArray<unknown> => (Array.isArray(value) ? value : [])
const asString = (value: unknown): string | undefined => (typeof value === "string" ? value : undefined)

const readJson = (file: string): Json =>
  Try(() => asJson(JSON.parse(readFileSync(file, "utf8")))).fold(
    () => ({}),
    (json) => json,
  )

const ancestors = (directory: string): ReadonlyArray<string> => {
  const parent = dirname(directory)
  return parent === directory ? [directory] : [directory, ...ancestors(parent)]
}

/**
 * The installed package `name` as code in `from` would load it. Walks `node_modules` by hand, because
 * `require.resolve` refuses a package.json that `exports` leaves out, which functype's does.
 */
const findPackage = (name: string, from: string): string | undefined => {
  const found = ancestors(from)
    .map((directory) => join(directory, "node_modules", name))
    .find((candidate) => existsSync(join(candidate, "package.json")))
  return found === undefined ? undefined : realpathSync(found)
}

const versionIn = (packageDirectory: string | undefined): string | undefined =>
  packageDirectory === undefined ? undefined : asString(readJson(join(packageDirectory, "package.json")).version)

/** The project's own linter, or the one ts-builds brings, which pnpm keeps out of the project's reach. */
const findLinter = (name: string, directory: string): string | undefined => {
  const direct = findPackage(name, directory)
  if (direct !== undefined) return direct
  const tsBuilds = findPackage("ts-builds", directory)
  return tsBuilds === undefined ? undefined : findPackage(name, tsBuilds)
}

/** Runs a linter through Node, not its `.bin` shim, which Windows can't spawn without a shell. */
const runLinter = (name: string, directory: string, cwd: string, args: ReadonlyArray<string>): Try<string> =>
  Try(() => {
    const home = findLinter(name, directory)
    if (home === undefined) throw new Error(`${name} isn't installed`)
    const { bin } = readJson(join(home, "package.json"))
    const script = asString(bin) ?? asString(asJson(bin)[name])
    if (script === undefined) throw new Error(`${name} has no command to run`)
    const run = spawnSync(process.execPath, [join(home, script), ...args], {
      cwd,
      encoding: "utf8",
      timeout: TIMEOUT_MS,
      maxBuffer: 64 * 1024 * 1024,
    })
    if (run.error !== undefined) throw run.error
    if (run.status !== 0) {
      const lines = `${run.stderr}\n${run.stdout}`.split("\n").map((line) => line.trim())
      throw new Error(
        lines
          .filter((line) => line !== "")
          .slice(0, 3)
          .join(" ") || `${name} exited with ${run.status}`,
      )
    }
    return run.stdout
  })

/** ESLint prints `2` or `[2, options]`, and Oxlint `"deny"` or `["deny", options]`. */
const toSeverity = (setting: unknown): Severity => {
  const level: unknown = Array.isArray(setting) ? setting[0] : setting
  if (level === 2 || level === "error" || level === "deny") return "error"
  if (level === 1 || level === "warn") return "warn"
  return "off"
}

const functypeRules = (rules: unknown): Severities =>
  Object.fromEntries(
    Object.entries(asJson(rules))
      .filter(([name]) => name.startsWith(PREFIX))
      .map(([name, setting]) => [name.slice(PREFIX.length), toSeverity(setting)]),
  )

/** A glob for all of a project's TypeScript, such as `**\/*.ts` or `src/**`: its override decides the real severities. */
const coversAllTypeScript = (glob: string): boolean =>
  /^(\.\/)?(src\/)?(\*\*|(\*\*\/)?\*(\.([cm]?tsx?|\{[cmjtsx,]*ts[cmjtsx,]*\}))?)$/.test(glob)

/** What `oxlint --print-config` says about functype. `configDirectory` is where a relative plugin path starts. */
export const readOxlintConfig = (printed: unknown, source: string, configDirectory: string): LintConfig => {
  const config = asJson(printed)
  const overrides = asArray(config.overrides).map((entry) => {
    const { files, rules, jsPlugins } = asJson(entry)
    return { files: asArray(files).map(String), rules: functypeRules(rules), jsPlugins: asArray(jsPlugins) }
  })
  const broad = overrides.filter(({ files }) => files.some(coversAllTypeScript))
  const specifier = [...asArray(config.jsPlugins), ...broad.flatMap(({ jsPlugins }) => jsPlugins)]
    .map((plugin) => asString(plugin) ?? asString(asJson(plugin).specifier))
    .find((candidate) => candidate?.includes("eslint-plugin-functype") === true)
  const isPath = specifier !== undefined && (isAbsolute(specifier) || specifier.startsWith("."))
  const pluginHome =
    specifier === undefined
      ? undefined
      : isPath
        ? ancestors(dirname(resolve(configDirectory, specifier))).find((directory) =>
            existsSync(join(directory, "package.json")),
          )
        : findPackage("eslint-plugin-functype", configDirectory)
  const pluginVersion = versionIn(pluginHome)
  return {
    tool: "Oxlint",
    source,
    pluginLoaded: specifier !== undefined,
    ...(pluginVersion === undefined ? {} : { pluginVersion }),
    // Only this entry asks TypeScript for types. Oxlint gives a JS plugin none.
    typeInformation: specifier !== undefined && /[\\/]oxlint(\.js)?$/.test(specifier),
    // Later overrides win, as in Oxlint.
    rules: Object.assign({}, functypeRules(config.rules), ...broad.map(({ rules }) => rules)) as Severities,
    overrides: overrides
      .filter((override) => !broad.includes(override))
      .map(({ files, rules }): Override => ({ files, rules })),
  }
}

/** What `eslint --print-config <file>` says about functype. It has applied every override for that file. */
export const readEslintConfig = (printed: unknown, source: string): LintConfig => {
  const config = asJson(printed)
  // "functype:eslint-plugin-functype@2.207.0", or "functype" when the plugin gives no name.
  const plugin = asArray(config.plugins)
    .map(String)
    .find((entry) => entry === "functype" || entry.startsWith("functype:"))
  const pluginVersion = plugin === undefined ? undefined : /@(\d[^@]*)$/.exec(plugin)?.[1]
  const { projectService, project } = asJson(asJson(config.languageOptions).parserOptions)
  const isOn = (option: unknown): boolean => option !== undefined && option !== null && option !== false
  return {
    tool: "ESLint",
    source,
    pluginLoaded: plugin !== undefined,
    ...(pluginVersion === undefined ? {} : { pluginVersion }),
    typeInformation: isOn(projectService) || isOn(project),
    rules: functypeRules(config.rules),
    overrides: [],
  }
}

/** The directory of the nearest config with one of these names, and its name. */
const nearestConfig = (directory: string, configNames: ReadonlyArray<string>): string | undefined =>
  ancestors(directory)
    .flatMap((candidate) => configNames.map((name) => join(candidate, name)))
    .find((file) => existsSync(file))

const SKIPPED_DIRECTORIES = ["node_modules", "dist", "lib", "build", "coverage", "test", "tests", "__tests__"]

/** TypeScript source files under `directory`, leaving out tests and declarations, whose rules differ. */
const sourceFiles = (directory: string): ReadonlyArray<string> => {
  const entries = Try(() => readdirSync(directory, { withFileTypes: true })).fold(
    () => [],
    (found) => found,
  )
  const files = entries
    .filter(
      (entry) => entry.isFile() && /\.tsx?$/.test(entry.name) && !/\.(d|test|spec|config)\.tsx?$/.test(entry.name),
    )
    .map((entry) => join(directory, entry.name))
  const nested = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith(".") && !SKIPPED_DIRECTORIES.includes(e.name))
    .flatMap((entry) => sourceFiles(join(directory, entry.name)))
  return [...files, ...nested]
}

const failure = (tool: LintFailure["tool"], error: string): LintFailure => ({ tool, error })

const inspectOxlint = (directory: string, configFile: string): LintConfig | LintFailure => {
  const cwd = dirname(configFile)
  return runLinter("oxlint", directory, cwd, ["-c", configFile, "--print-config"])
    .flatMap((printed) => Try(() => JSON.parse(printed) as unknown))
    .fold<LintConfig | LintFailure>(
      (error) => failure("Oxlint", error.message),
      (printed) => readOxlintConfig(printed, relative(directory, configFile), cwd),
    )
}

const inspectEslint = (directory: string): LintConfig | LintFailure => {
  const inSrc = sourceFiles(join(directory, "src"))
  const candidates = (inSrc.length > 0 ? inSrc : sourceFiles(directory)).slice(0, ESLINT_TRIES)
  const tryNext = (files: ReadonlyArray<string>): LintConfig | LintFailure => {
    const [file, ...rest] = files
    if (file === undefined) return failure("ESLint", "found no TypeScript source file that it lints")
    return runLinter("eslint", directory, directory, ["--print-config", file]).fold<LintConfig | LintFailure>(
      (error) => failure("ESLint", error.message),
      (printed) =>
        // What ESLint prints for a file its config ignores.
        printed.trim() === "undefined"
          ? tryNext(rest)
          : Try(() => JSON.parse(printed) as unknown).fold<LintConfig | LintFailure>(
              (error) => failure("ESLint", error.message),
              (config) => readEslintConfig(config, `as it applies to ${relative(directory, file)}`),
            ),
    )
  }
  return tryNext(candidates)
}

/** Each linter with a config here. The nearer config wins; a project moving between the two has both side by side. */
const inspectLint = (directory: string): ReadonlyArray<LintConfig | LintFailure> => {
  const oxlint = nearestConfig(directory, OXLINT_CONFIGS)
  const eslint = nearestConfig(directory, ESLINT_CONFIGS)
  const depth = (file: string | undefined): number => (file === undefined ? -1 : dirname(file).length)
  return [
    ...(oxlint !== undefined && depth(oxlint) >= depth(eslint) ? [inspectOxlint(directory, oxlint)] : []),
    ...(eslint !== undefined && depth(eslint) >= depth(oxlint) ? [inspectEslint(directory)] : []),
  ]
}

export const inspect = (target: string): Inspection => {
  const directory = resolve(target)
  const functypeVersion = versionIn(findPackage("functype", directory))
  if (functypeVersion === undefined) return { directory, otherCopies: [], lint: [] }
  const { dependencies, devDependencies } = readJson(join(directory, "package.json"))
  const otherCopies = Object.keys({ ...asJson(dependencies), ...asJson(devDependencies) })
    .filter((name) => name.startsWith("functype-"))
    .flatMap((usedBy) => {
      const home = findPackage(usedBy, directory)
      const version = home === undefined ? undefined : versionIn(findPackage("functype", home))
      return version === undefined || version === functypeVersion ? [] : [{ usedBy, version }]
    })
  return { directory, functypeVersion, otherCopies, lint: inspectLint(directory) }
}
