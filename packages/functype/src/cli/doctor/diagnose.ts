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

/** A part of an Oxlint config that sets its own severities for some files. */
export type Override = { readonly files: ReadonlyArray<string>; readonly rules: Severities }

/** What a linter says it will do, after presets and `extends`. */
export type LintConfig = {
  readonly tool: "ESLint" | "Oxlint"
  /** The config file, or for ESLint the source file whose config this is. */
  readonly source: string
  readonly pluginLoaded: boolean
  readonly pluginVersion?: string
  readonly typeInformation: boolean
  readonly rules: Severities
  readonly overrides: ReadonlyArray<Override>
}

/** A linter whose config couldn't be read, and why. */
export type LintFailure = { readonly tool: "ESLint" | "Oxlint"; readonly error: string }

export type Inspection = {
  readonly directory: string
  readonly functypeVersion?: string
  /** functype companions, such as functype-log, that resolve a different functype from the project's. */
  readonly otherCopies: ReadonlyArray<{ readonly usedBy: string; readonly version: string }>
  readonly lint: ReadonlyArray<LintConfig | LintFailure>
}

export type Finding = {
  readonly level: "ok" | "note" | "problem"
  readonly message: string
  readonly fix?: string
}

const SETUP_URL = "https://functype.org/eslint"

/** A glob that only names tests, whose rules the plugin's own `tests` preset relaxes too. */
const isTestGlob = (glob: string): boolean => /(^|[/*._{,])(tests?|specs?|__tests__|e2e)([/*._},]|$)/i.test(glob)

const severityOf = (rules: Severities, rule: string): Severity =>
  Object.hasOwn(rules, rule) ? (rules[rule] ?? "absent") : "absent"

const names = (rules: ReadonlyArray<string>): string => rules.map((rule) => `functype/${rule}`).join(", ")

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

const safetyFindings = (config: LintConfig, outdated: boolean): ReadonlyArray<Finding> => {
  const notAtError = (["off", "warn", "absent"] as const).flatMap((severity): ReadonlyArray<Finding> => {
    const rules = SAFETY_RULES.filter((rule) => severityOf(config.rules, rule) === severity)
    if (rules.length === 0) return []
    const fix = `Set ${rules.length === 1 ? "it" : "each"} to "error" in the ${config.tool} config.`
    return [
      {
        level: "problem",
        message: `Safety rules ${SEVERITY_TEXT[severity]}: ${names(rules)}`,
        fix: severity === "absent" && outdated ? `Update eslint-plugin-functype first. ${fix}` : fix,
      },
    ]
  })
  const relaxed = config.overrides.flatMap(({ files, rules }): ReadonlyArray<Finding> => {
    const lowered = SAFETY_RULES.filter(
      (rule) => severityOf(config.rules, rule) === "error" && ["off", "warn"].includes(severityOf(rules, rule)),
    )
    return lowered.length === 0 || files.every(isTestGlob)
      ? []
      : [{ level: "note", message: `Safety rules relaxed for ${files.join(", ")}: ${names(lowered)}` }]
  })
  return notAtError.length === 0
    ? [{ level: "ok", message: `All ${SAFETY_RULES.length} safety rules are errors` }, ...relaxed]
    : [...notAtError, ...relaxed]
}

const typeFindings = (config: LintConfig): ReadonlyArray<Finding> =>
  config.typeInformation
    ? [{ level: "ok", message: "The safety rules get type information" }]
    : [
        {
          level: "problem",
          message: "No type information, so the safety rules report nothing even when they're on",
          fix:
            config.tool === "Oxlint"
              ? 'Load the plugin from "eslint-plugin-functype/oxlint" in jsPlugins. It needs TypeScript 7.1 or later.'
              : "Use typescript-eslint's parser with parserOptions: { projectService: true }.",
        },
      ]

const styleFindings = (config: LintConfig): ReadonlyArray<Finding> =>
  (["warn", "off", "absent"] as const).flatMap((severity): ReadonlyArray<Finding> => {
    const rules = STYLE_RULES.filter((rule) => severityOf(config.rules, rule) === severity)
    return rules.length === 0
      ? []
      : [{ level: "note", message: `Other recommended rules ${SEVERITY_TEXT[severity]}: ${names(rules)}` }]
  })

const lintFindings = (lint: LintConfig | LintFailure, functypeVersion: string | undefined): ReadonlyArray<Finding> => {
  if ("error" in lint) {
    return [
      {
        level: "problem",
        message: `Couldn't read the ${lint.tool} config, so its rules are unchecked: ${lint.error}`,
        fix: `Get ${lint.tool} running here, then run this again.`,
      },
    ]
  }
  if (!lint.pluginLoaded) {
    return [
      {
        level: "problem",
        message: `${lint.tool} doesn't load eslint-plugin-functype (${lint.source})`,
        fix: `Add the plugin and its recommended rules: ${SETUP_URL}`,
      },
    ]
  }
  const { pluginVersion } = lint
  const outdated =
    pluginVersion !== undefined && functypeVersion !== undefined && isPluginOlder(pluginVersion, functypeVersion)
  return [
    {
      level: "ok",
      message: `${lint.tool} loads eslint-plugin-functype${pluginVersion === undefined ? "" : ` ${pluginVersion}`} (${lint.source})`,
    },
    ...(outdated
      ? [
          {
            level: "note" as const,
            message: `eslint-plugin-functype ${pluginVersion} was made for an older functype than ${functypeVersion}`,
            fix: "Update eslint-plugin-functype, or the package that brings it in.",
          },
        ]
      : []),
    ...safetyFindings(lint, outdated),
    ...typeFindings(lint),
    ...styleFindings(lint),
  ]
}

export const diagnose = (inspection: Inspection): ReadonlyArray<Finding> => {
  const { functypeVersion, otherCopies, lint } = inspection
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
