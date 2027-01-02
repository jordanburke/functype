/**
 * Reads what `functype doctor` needs from a project. Presets, overrides and nested configs make the config
 * file alone say little, so it asks the project's own ESLint or Oxlint, and works out the result for every
 * source file. That loads the project's config, as linting it does. Nothing is written.
 */
import { spawnSync } from "node:child_process"
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs"
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path"
import { pathToFileURL } from "node:url"

import { Try } from "@/try"

import type { FileGroup, Inspection, LintConfig, LintFailure, Severities, Severity } from "./diagnose"
import { appliesTo, isIgnored } from "./globs"

type Json = Readonly<Record<string, unknown>>

const OXLINT_CONFIGS = [".oxlintrc.json", ".oxlintrc.jsonc", "oxlint.config.ts", "oxlint.config.mts"]
const ESLINT_CONFIGS = ["js", "mjs", "cjs", "ts", "mts", "cts"].map((ext) => `eslint.config.${ext}`)
const PLUGIN = "eslint-plugin-functype"
const TIMEOUT_MS = 120_000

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
 * Where the package `name` is installed, as code in `from` would load it. Walks `node_modules` by hand, because
 * `require.resolve` refuses a package.json that `exports` leaves out, which functype's does.
 */
const locatePackage = (name: string, from: string): string | undefined =>
  ancestors(from)
    .map((directory) => join(directory, "node_modules", name))
    .find((candidate) => existsSync(join(candidate, "package.json")))

/** Like {@link locatePackage}, with links followed, as pnpm links each package into `node_modules`. */
const findPackage = (name: string, from: string): string | undefined => {
  const found = locatePackage(name, from)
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

/** Runs Node on a linter, not its `.bin` shim, which Windows can't spawn without a shell. Returns what it prints. */
const runNode = (args: ReadonlyArray<string>, cwd: string, input = ""): unknown => {
  const run = spawnSync(process.execPath, [...args], {
    cwd,
    input,
    encoding: "utf8",
    timeout: TIMEOUT_MS,
    maxBuffer: 64 * 1024 * 1024,
  })
  if (run.error !== undefined) throw run.error
  if (run.status !== 0) {
    const lines = `${run.stderr}\n${run.stdout}`
      .split("\n")
      .map((line) => line.trim())
      .filter((line) => line !== "")
    // Past the source line and stack that Node prints around an uncaught error. Oxlint's reason is a line or two in.
    const reason = lines.find((line) => /^\w*Error\b.*: /.test(line)) ?? lines.slice(0, 3).join(" ")
    throw new Error(reason === "" ? `it exited with ${run.status}` : reason)
  }
  return JSON.parse(run.stdout) as unknown
}

/** ESLint prints `2` or `[2, options]`, and Oxlint `"deny"` or `["deny", options]`. */
const toSeverity = (setting: unknown): Severity => {
  const level: unknown = Array.isArray(setting) ? setting[0] : setting
  if (level === 2 || level === "error" || level === "deny") return "error"
  if (level === 1 || level === "warn") return "warn"
  return "off"
}

/** The functype rules in a config, where the project may have named the plugin something other than `functype`. */
const functypeRules = (rules: unknown, namespace: string): Severities =>
  Object.fromEntries(
    Object.entries(asJson(rules))
      .filter(([name]) => name.startsWith(`${namespace}/`))
      .map(([name, setting]) => [name.slice(namespace.length + 1), toSeverity(setting)]),
  )

/** Files with equal configs, together. */
const groupFiles = (
  each: ReadonlyArray<{ readonly file: string; readonly config: Omit<FileGroup, "files"> }>,
): ReadonlyArray<FileGroup> => {
  const keyed = each.map(({ file, config }) => ({ file, config, key: JSON.stringify(config) }))
  return [...new globalThis.Set(keyed.map(({ key }) => key))].flatMap((key) => {
    const same = keyed.filter((one) => one.key === key)
    return same.slice(0, 1).map(({ config }) => ({ ...config, files: same.map(({ file }) => file) }))
  })
}

const oxlintPlugin = (jsPlugins: ReadonlyArray<unknown>): { specifier: string; namespace: string } | undefined =>
  jsPlugins
    .map((plugin) => ({
      specifier: asString(plugin) ?? asString(asJson(plugin).specifier) ?? "",
      namespace: asString(asJson(plugin).name) ?? "functype",
    }))
    .find(({ specifier }) => specifier.includes(PLUGIN))

const oxlintPluginVersion = (specifier: string, configDirectory: string): string | undefined => {
  const isPath = isAbsolute(specifier) || specifier.startsWith(".")
  return versionIn(
    isPath
      ? ancestors(dirname(resolve(configDirectory, specifier))).find((d) => existsSync(join(d, "package.json")))
      : findPackage(PLUGIN, configDirectory),
  )
}

/**
 * What `oxlint --print-config` says about one file, whose path is relative to the config's directory with `/`
 * between its parts. `undefined` when the config ignores the file.
 */
export const readOxlintConfig = (
  printed: unknown,
  file: string,
  configDirectory: string,
): Omit<FileGroup, "files"> | undefined => {
  const config = asJson(printed)
  if (isIgnored(asArray(config.ignorePatterns).map(String), file)) return undefined
  // Later overrides win, as in Oxlint.
  const layers = [
    config,
    ...asArray(config.overrides)
      .map(asJson)
      .filter(
        ({ files, excludeFiles }) =>
          appliesTo(asArray(files).map(String), file) && !appliesTo(asArray(excludeFiles).map(String), file),
      ),
  ]
  const plugin = oxlintPlugin(layers.flatMap(({ jsPlugins }) => asArray(jsPlugins)))
  if (plugin === undefined) return { pluginLoaded: false, typeInformation: false, rules: {} }
  const pluginVersion = oxlintPluginVersion(plugin.specifier, configDirectory)
  return {
    pluginLoaded: true,
    ...(pluginVersion === undefined ? {} : { pluginVersion }),
    // Only this entry asks TypeScript for types. Oxlint gives a JS plugin none.
    typeInformation: /[\\/]oxlint(\.js)?$/.test(plugin.specifier),
    rules: Object.assign({}, ...layers.map(({ rules }) => functypeRules(rules, plugin.namespace))) as Severities,
  }
}

/** What ESLint's resolved config for a file says about functype. */
export const readEslintConfig = (resolved: unknown): Omit<FileGroup, "files"> => {
  const config = asJson(resolved)
  // "functype:eslint-plugin-functype@2.207.0", or only the project's name for a plugin that doesn't give its own.
  const plugin = asArray(config.plugins)
    .map(String)
    .find((entry) => entry === "functype" || entry.includes(`:${PLUGIN}`))
  if (plugin === undefined) return { pluginLoaded: false, typeInformation: false, rules: {} }
  const pluginVersion = /@(\d[^@]*)$/.exec(plugin)?.[1]
  const { projectService, project } = asJson(asJson(config.languageOptions).parserOptions)
  const isOn = (option: unknown): boolean => option !== undefined && option !== null && option !== false
  return {
    pluginLoaded: true,
    ...(pluginVersion === undefined ? {} : { pluginVersion }),
    typeInformation: isOn(projectService) || isOn(project),
    rules: functypeRules(config.rules, plugin.split(":")[0] ?? "functype"),
  }
}

/** The nearest file with one of these names, looking up from `directory`. */
const nearestConfig = (directory: string, configNames: ReadonlyArray<string>): string | undefined =>
  ancestors(directory)
    .flatMap((candidate) => configNames.map((name) => join(candidate, name)))
    .find((file) => existsSync(file))

const TEST_DIRECTORIES = ["test", "tests", "__tests__"]
/** Build output at a package's top level. Under `src` these names hold source. */
const OUTPUT_DIRECTORIES = ["dist", "lib", "build", "coverage"]

const readDirectory = (directory: string) =>
  Try(() => readdirSync(directory, { withFileTypes: true })).fold(
    () => [],
    (found) => found,
  )

/**
 * TypeScript source files under `directory`. Leaves out tests, config files and declarations, whose rules differ,
 * and packages nested inside this one, which are checked on their own.
 */
const filesUnder = (directory: string, skipped: ReadonlyArray<string> = []): ReadonlyArray<string> =>
  readDirectory(directory).flatMap((entry) => {
    const path = join(directory, entry.name)
    if (entry.isFile()) {
      const isSource = /\.([cm]ts|tsx?)$/.test(entry.name) && !/\.(d|test|spec|config)\.[cm]?tsx?$/.test(entry.name)
      return isSource ? [path] : []
    }
    const isSkipped =
      !entry.isDirectory() ||
      entry.name.startsWith(".") ||
      entry.name === "node_modules" ||
      TEST_DIRECTORIES.includes(entry.name) ||
      skipped.includes(entry.name) ||
      existsSync(join(path, "package.json"))
    return isSkipped ? [] : filesUnder(path)
  })

/** `src` when it has source files, else the whole package. */
const sourceFiles = (directory: string): ReadonlyArray<string> => {
  const inSrc = filesUnder(join(directory, "src"))
  return inSrc.length > 0 ? inSrc : filesUnder(directory, OUTPUT_DIRECTORIES)
}

const slashed = (path: string): string => path.split(sep).join("/")

const attempt = (tool: LintFailure["tool"], read: () => ReadonlyArray<FileGroup>): LintConfig | LintFailure =>
  Try(read).fold<LintConfig | LintFailure>(
    (error) => ({ tool, error: error.message }),
    (groups) => ({ tool, groups }),
  )

const linterHome = (name: string, directory: string): string => {
  const home = findLinter(name, directory)
  if (home === undefined) throw new Error(`${name} isn't installed`)
  return home
}

/** Oxlint gives each file the nearest config above it, whole: a nested config doesn't add to its parent's. */
const inspectOxlint = (directory: string, files: ReadonlyArray<string>): LintConfig | LintFailure =>
  attempt("Oxlint", () => {
    const home = linterHome("oxlint", directory)
    const { bin } = readJson(join(home, "package.json"))
    const script = join(home, asString(bin) ?? asString(asJson(bin).oxlint) ?? "bin/oxlint")
    const placed = files.map((file) => ({ file, configFile: nearestConfig(dirname(file), OXLINT_CONFIGS) ?? "" }))
    const printed = Object.fromEntries(
      [...new globalThis.Set(placed.map(({ configFile }) => configFile))].map((configFile) => {
        const configDirectory = dirname(configFile)
        const beside = OXLINT_CONFIGS.filter((name) => existsSync(join(configDirectory, name)))
        if (beside.length > 1) throw new Error(`Oxlint allows one config per directory, found ${beside.join(", ")}`)
        return [configFile, runNode([script, "-c", configFile, "--print-config"], configDirectory)]
      }),
    )
    return groupFiles(
      placed.flatMap(({ file, configFile }) => {
        const configDirectory = dirname(configFile)
        const config = readOxlintConfig(printed[configFile], slashed(relative(configDirectory, file)), configDirectory)
        return config === undefined ? [] : [{ file: slashed(relative(directory, file)), config }]
      }),
    )
  })

/**
 * Asks ESLint for every file's config in one process, where `--print-config` takes one file. A config serializes
 * as `--print-config` prints it. ESLint reuses the object for files with the same config, so each is sent once.
 */
const ESLINT_SCRIPT = `
import { readFileSync } from "node:fs"
const { api, cwd, files } = JSON.parse(readFileSync(0, "utf8"))
// A config may print, and only the answer may reach stdout.
const write = process.stdout.write.bind(process.stdout)
process.stdout.write = () => true
const loaded = await import(api)
const ESLint = loaded.ESLint ?? loaded.default.ESLint
const eslint = new ESLint({ cwd })
const configs = []
const seen = new Map()
const placed = []
for (const file of files) {
  if (await eslint.isPathIgnored(file)) continue
  const config = await eslint.calculateConfigForFile(file)
  if (config === undefined) continue
  if (!seen.has(config)) {
    seen.set(config, configs.length)
    const { plugins, rules, languageOptions } = JSON.parse(JSON.stringify(config))
    configs.push({ plugins, rules, languageOptions: { parserOptions: languageOptions?.parserOptions } })
  }
  placed.push([file, seen.get(config)])
}
write(JSON.stringify({ configs, placed }))
`

const inspectEslint = (directory: string, files: ReadonlyArray<string>): LintConfig | LintFailure =>
  attempt("ESLint", () => {
    const home = linterHome("eslint", directory)
    const main = asString(readJson(join(home, "package.json")).main) ?? "lib/api.js"
    const input = JSON.stringify({ api: pathToFileURL(join(home, main)).href, cwd: directory, files })
    const { configs, placed } = asJson(runNode(["--input-type=module", "-e", ESLINT_SCRIPT], directory, input))
    const read = asArray(configs).map(readEslintConfig)
    return groupFiles(
      asArray(placed).flatMap((entry) => {
        const [file, index] = asArray(entry)
        const config = read[Number(index)]
        return config === undefined ? [] : [{ file: slashed(relative(directory, String(file))), config }]
      }),
    )
  })

/** Each linter with a config here. The nearer config wins; a project moving between the two has both side by side. */
const inspectLint = (directory: string): ReadonlyArray<LintConfig | LintFailure> => {
  const oxlint = nearestConfig(directory, OXLINT_CONFIGS)
  const eslint = nearestConfig(directory, ESLINT_CONFIGS)
  const files = sourceFiles(directory)
  const depth = (file: string | undefined): number => (file === undefined ? -1 : dirname(file).length)
  return [
    ...(oxlint !== undefined && depth(oxlint) >= depth(eslint) ? [inspectOxlint(directory, files)] : []),
    ...(eslint !== undefined && depth(eslint) >= depth(oxlint) ? [inspectEslint(directory, files)] : []),
  ]
}

const INSTRUCTIONS = ["AGENTS.md", "CLAUDE.md", ".claude/CLAUDE.md"]

/** From `directory` up to the repository's root, where an agent looks for instructions. */
const withinRepository = (directory: string): ReadonlyArray<string> => {
  const all = ancestors(directory)
  const root = all.findIndex((one) => existsSync(join(one, ".git")))
  return root === -1 ? [directory] : all.slice(0, root + 1)
}

/** The nearest instructions file, unless one of them already names the guide or this functype ships none. */
const findUnlinkedInstructions = (directory: string): Inspection["unlinkedInstructions"] => {
  const functype = locatePackage("functype", directory)
  if (functype === undefined || !existsSync(join(functype, "AGENTS.md"))) return undefined
  const files = withinRepository(directory)
    .flatMap((one) => INSTRUCTIONS.map((name) => join(one, name)))
    .filter((file) => existsSync(file))
  const linked = files.some((file) =>
    Try(() => readFileSync(file, "utf8").includes("functype/AGENTS.md")).getOrElse(() => false),
  )
  const nearest = files[0]
  if (linked || nearest === undefined) return undefined
  // An agent reads a path from the project the file is about, which for .claude/CLAUDE.md is the folder above.
  const project = dirname(nearest.replace(/([\\/])\.claude[\\/]CLAUDE\.md$/, "$1CLAUDE.md"))
  return {
    file: slashed(relative(directory, nearest)),
    guide: slashed(relative(project, join(functype, "AGENTS.md"))),
  }
}

export const inspect = (target: string): Inspection => {
  const directory = resolve(target)
  // functype's own package can check itself.
  const isFunctype = readJson(join(directory, "package.json")).name === "functype"
  const functype = isFunctype ? directory : findPackage("functype", directory)
  const functypeVersion = versionIn(functype)
  if (functypeVersion === undefined) return { directory, otherCopies: [], lint: [] }
  const { dependencies, devDependencies } = readJson(join(directory, "package.json"))
  const otherCopies = Object.keys({ ...asJson(dependencies), ...asJson(devDependencies) })
    .filter((name) => name.startsWith("functype-"))
    .flatMap((usedBy) => {
      const home = findPackage(usedBy, directory)
      const version = home === undefined ? undefined : versionIn(findPackage("functype", home))
      return version === undefined || version === functypeVersion ? [] : [{ usedBy, version }]
    })
  const unlinkedInstructions = isFunctype ? undefined : findUnlinkedInstructions(directory)
  return {
    directory,
    functypeVersion,
    otherCopies,
    lint: inspectLint(directory),
    ...(unlinkedInstructions === undefined ? {} : { unlinkedInstructions }),
  }
}
