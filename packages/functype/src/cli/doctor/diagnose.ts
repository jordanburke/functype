/**
 * What `functype doctor` decides, apart from how it finds out (`inspect.ts`): a project's functype
 * versions and resolved lint config in, findings out.
 */

/** Rules that catch a lost error or a silent bug. One of these not at `error` fails the check. */
export const SAFETY_RULES: ReadonlyArray<string> = [
  "no-floating-result",
  "no-floating-io",
  "no-serialize-container",
  "no-uncalled-method",
  "no-array-mutation",
  "no-container-mutation",
]

/** The preset's other `error` rules. One of these not at `error` is a note: a project may choose its own style. */
export const STYLE_RULES: ReadonlyArray<string> = [
  "no-let",
  "no-imperative-loops",
  "prefer-functype-map",
  "prefer-functype-set",
  "prefer-map",
  "prefer-fold",
  "collection-naming",
  "prefer-list",
  "prefer-option",
  "prefer-either",
  "prefer-try",
  "no-get-unsafe",
  "no-getOrThrow-in-render",
  "must-fold-on-component-return",
]

/** `absent`: the config never names the rule, which is also how a plugin too old to have it looks. */
export type Severity = "error" | "warn" | "off" | "absent"

/** Rule name without the `functype/` prefix, to its severity. */
export type Severities = Readonly<Record<string, Severity>>

/** Source files that share one resolved config. */
export type FileGroup = {
  readonly files: ReadonlyArray<string>
  readonly pluginLoaded: boolean
  readonly pluginVersion?: string
  readonly typeInformation: boolean
  readonly rules: Severities
}

/** What a linter will do with each source file, after presets, overrides and nested configs. */
export type LintConfig = { readonly tool: "ESLint" | "Oxlint"; readonly groups: ReadonlyArray<FileGroup> }

/** A linter whose config couldn't be read, and why. */
export type LintFailure = { readonly tool: "ESLint" | "Oxlint"; readonly error: string }

export type Inspection = {
  readonly directory: string
  readonly functypeVersion?: string
  /** functype companions, such as functype-log, that resolve a different functype from the project's. */
  readonly otherCopies: ReadonlyArray<{ readonly usedBy: string; readonly version: string }>
  readonly lint: ReadonlyArray<LintConfig | LintFailure>
  /** The project's agent instructions (AGENTS.md, CLAUDE.md), when none of them names functype's own guide. */
  readonly unlinkedInstructions?: string
}

/** functype's guide for agents, as a project's own instructions should name it. */
export const AGENT_GUIDE = "node_modules/functype/AGENTS.md"

export type Finding = {
  readonly level: "ok" | "note" | "problem"
  readonly message: string
  readonly fix?: string
}

const SETUP_URL = "https://functype.org/eslint"

const severityOf = (rules: Severities, rule: string): Severity =>
  Object.hasOwn(rules, rule) ? (rules[rule] ?? "absent") : "absent"

const names = (rules: ReadonlyArray<string>): string => rules.map((rule) => `functype/${rule}`).join(", ")

const allFiles = (groups: ReadonlyArray<FileGroup>): ReadonlyArray<string> => groups.flatMap(({ files }) => files)

const count = (n: number): string => `${n} source file${n === 1 ? "" : "s"}`

/** Says nothing when it's every file, and otherwise how many, with an example. */
const where = (some: ReadonlyArray<string>, total: number): string =>
  some.length === total ? "" : ` in ${some.length} of ${count(total)}, such as ${some[0]}`

const SEVERITY_TEXT: Readonly<Record<Exclude<Severity, "error">, string>> = {
  warn: "only warn, and agents pass over warnings",
  off: "off",
  absent: "not in the config",
}

/**
 * The functype minor a plugin version mirrors, as `major * 100 + minor`: plugin 2.207.0 is functype 2.7.
 * `undefined` for a plugin from before the versions were tied together.
 */
const mirroredMinor = (pluginVersion: string): number | undefined => {
  const minor = Number(pluginVersion.split(".")[1])
  return minor >= 100 ? minor : undefined
}

const isPluginOlder = (pluginVersion: string, functypeVersion: string): boolean => {
  const [major, minor] = functypeVersion.split(".").map(Number)
  return (mirroredMinor(pluginVersion) ?? 0) < (major ?? 0) * 100 + (minor ?? 0)
}

type Gap = {
  readonly severity: Exclude<Severity, "error">
  readonly rules: ReadonlyArray<string>
  readonly where: string
}

/** Where `rules` aren't errors. Rules with the same severity in the same files share one entry. */
const gaps = (groups: ReadonlyArray<FileGroup>, rules: ReadonlyArray<string>): ReadonlyArray<Gap> => {
  const total = allFiles(groups).length
  return (["off", "warn", "absent"] as const).flatMap((severity) => {
    const found = rules
      .map((rule) => ({
        rule,
        where: where(allFiles(groups.filter((group) => severityOf(group.rules, rule) === severity)), total),
        any: groups.some((group) => severityOf(group.rules, rule) === severity),
      }))
      .filter(({ any }) => any)
    return [...new globalThis.Set(found.map((one) => one.where))].map((place) => ({
      severity,
      rules: found.filter((one) => one.where === place).map(({ rule }) => rule),
      where: place,
    }))
  })
}

const safetyFindings = (config: LintConfig, outdated: boolean): ReadonlyArray<Finding> => {
  const found = gaps(config.groups, SAFETY_RULES)
  if (found.length === 0) {
    const files = allFiles(config.groups)
    const scope = `${count(files.length)} checked${files.every((file) => file.startsWith("src/")) ? " in src" : ""}`
    return [{ level: "ok", message: `All ${SAFETY_RULES.length} safety rules are errors (${scope})` }]
  }
  return found.map(({ severity, rules, where: place }) => {
    const fix = `Set ${rules.length === 1 ? "it" : "each"} to "error" for those files in the ${config.tool} config.`
    return {
      level: "problem",
      message: `Safety rules ${SEVERITY_TEXT[severity]}${place}: ${names(rules)}`,
      fix: severity === "absent" && outdated ? `Update eslint-plugin-functype first. ${fix}` : fix,
    }
  })
}

const typeFindings = ({ tool, groups }: LintConfig): ReadonlyArray<Finding> => {
  const without = allFiles(groups.filter(({ typeInformation }) => !typeInformation))
  return without.length === 0
    ? [{ level: "ok", message: "Type information is set up, which the safety rules need" }]
    : [
        {
          level: "problem",
          message: `No type information${where(without, allFiles(groups).length)}, so the safety rules report nothing there even when they're on`,
          fix:
            tool === "Oxlint"
              ? 'Load the plugin from "eslint-plugin-functype/oxlint" in jsPlugins. It needs TypeScript 7.1 or later.'
              : "Use typescript-eslint's parser with parserOptions: { projectService: true }.",
        },
      ]
}

const styleFindings = ({ groups }: LintConfig): ReadonlyArray<Finding> =>
  gaps(groups, STYLE_RULES).map(({ severity, rules, where: place }) => ({
    level: "note",
    message: `Other recommended rules ${SEVERITY_TEXT[severity]}${place}: ${names(rules)}`,
  }))

const lintFindings = (lint: LintConfig | LintFailure, functypeVersion: string): ReadonlyArray<Finding> => {
  if ("error" in lint) {
    return [
      {
        level: "problem",
        message: `Couldn't read the ${lint.tool} config, so its rules are unchecked: ${lint.error}`,
        fix: `Get ${lint.tool} running here, then run this again.`,
      },
    ]
  }
  const { tool, groups } = lint
  const total = allFiles(groups).length
  const unloaded = allFiles(groups.filter(({ pluginLoaded }) => !pluginLoaded))
  const loaded: LintConfig = { tool, groups: groups.filter(({ pluginLoaded }) => pluginLoaded) }
  const missing: ReadonlyArray<Finding> =
    total > 0 && unloaded.length === 0
      ? []
      : [
          {
            level: "problem",
            message:
              total === 0
                ? `${tool} lints no TypeScript source file here`
                : `${tool} doesn't load eslint-plugin-functype${where(unloaded, total)}`,
            fix: `Add the plugin and its recommended rules: ${SETUP_URL}`,
          },
        ]
  if (loaded.groups.length === 0) return missing
  const pluginVersion = loaded.groups.map((group) => group.pluginVersion).find((version) => version !== undefined)
  const outdated = pluginVersion !== undefined && isPluginOlder(pluginVersion, functypeVersion)
  return [
    ...missing,
    { level: "ok", message: [tool, "loads eslint-plugin-functype", pluginVersion].filter(Boolean).join(" ") },
    ...(outdated
      ? [
          {
            level: "note" as const,
            message: `eslint-plugin-functype ${pluginVersion} was made for an older functype than ${functypeVersion}`,
            fix: "Update eslint-plugin-functype, or the package that brings it in.",
          },
        ]
      : []),
    ...safetyFindings(loaded, outdated),
    ...typeFindings(loaded),
    ...styleFindings(loaded),
  ]
}

export const diagnose = (inspection: Inspection): ReadonlyArray<Finding> => {
  const { functypeVersion, otherCopies, lint, unlinkedInstructions } = inspection
  if (functypeVersion === undefined) {
    return [
      {
        level: "problem",
        message: `functype isn't installed in ${inspection.directory}`,
        fix: "Install it, or in a monorepo name the package that uses it: npx functype doctor packages/api",
      },
    ]
  }
  return [
    { level: "ok", message: `functype ${functypeVersion}` },
    ...otherCopies.map(({ usedBy, version }): Finding => ({
      level: "note",
      message: `${usedBy} uses its own functype ${version}, so its types may not match yours`,
      fix: "Update both to versions that share one functype.",
    })),
    ...(lint.length === 0
      ? [
          {
            level: "problem" as const,
            message: "No ESLint or Oxlint config found, so no functype rule runs",
            fix: `Set up the plugin: ${SETUP_URL}`,
          },
        ]
      : lint.flatMap((one) => lintFindings(one, functypeVersion))),
    ...(unlinkedInstructions === undefined
      ? []
      : [
          {
            level: "note" as const,
            message: `${unlinkedInstructions} doesn't point agents at functype's guide`,
            fix: `Add a line to it: "Before writing functype code, read ${AGENT_GUIDE}."`,
          },
        ]),
  ]
}

export const hasProblem = (findings: ReadonlyArray<Finding>): boolean =>
  findings.some(({ level }) => level === "problem")

const MARK: Readonly<Record<Finding["level"], string>> = { ok: "ok     ", note: "note   ", problem: "PROBLEM" }

export const formatFindings = (directory: string, findings: ReadonlyArray<Finding>): string => {
  const problems = findings.filter(({ level }) => level === "problem").length
  const lines = findings.flatMap(({ level, message, fix }) => [
    `${MARK[level]}  ${message}`,
    ...(fix === undefined ? [] : [`         Fix: ${fix}`]),
  ])
  const summary = problems === 0 ? "No problems found." : `${problems} problem${problems === 1 ? "" : "s"} found.`
  return [`functype doctor: ${directory}`, "", ...lines, "", summary].join("\n")
}
