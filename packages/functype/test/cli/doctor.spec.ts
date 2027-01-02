import { spawnSync } from "node:child_process"
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { diagnose, formatFindings, hasProblem, SAFETY_RULES, STYLE_RULES } from "@/cli/doctor/diagnose"
import type { Inspection, LintConfig, Severities, Severity } from "@/cli/doctor/diagnose"
import { inspect, readEslintConfig, readOxlintConfig } from "@/cli/doctor/inspect"

const allAt = (severity: Severity): Severities =>
  Object.fromEntries([...SAFETY_RULES, ...STYLE_RULES].map((rule) => [rule, severity]))

const healthy: LintConfig = {
  tool: "Oxlint",
  source: "oxlint.config.ts",
  pluginLoaded: true,
  pluginVersion: "2.207.0",
  typeInformation: true,
  rules: allAt("error"),
  overrides: [],
}
const project = (lint: Inspection["lint"], rest: Partial<Inspection> = {}): Inspection => ({
  directory: "/app",
  functypeVersion: "2.7.0",
  otherCopies: [],
  lint,
  ...rest,
})
const messages = (inspection: Inspection, level: string): ReadonlyArray<string> =>
  diagnose(inspection)
    .filter((finding) => finding.level === level)
    .map(({ message }) => message)

describe("doctor's rule lists", () => {
  it("name exactly the rules the recommended preset sets to error", async () => {
    // A path in a variable, because tsc rejects a static import from outside this package.
    const preset = join(__dirname, "../../../eslint-plugin-functype/src/configs/recommended.ts")
    const { default: recommended } = (await import(preset)) as { default: Record<string, unknown> }
    const errors = Object.entries(recommended)
      .filter(([, setting]) => (Array.isArray(setting) ? (setting as ReadonlyArray<unknown>)[0] : setting) === "error")
      .map(([name]) => name.replace("functype/", ""))
    expect([...SAFETY_RULES, ...STYLE_RULES].sort()).toEqual(errors.sort())
  })
})

describe("diagnose", () => {
  it("passes a healthy project with nothing to note", () => {
    const findings = diagnose(project([healthy]))
    expect(findings.every(({ level }) => level === "ok")).toBe(true)
    expect(formatFindings("/app", findings)).toContain("No problems found.")
  })

  it.each(["off", "warn", "absent"] as const)("fails on a safety rule that is %s", (severity) => {
    const config = { ...healthy, rules: { ...healthy.rules, "no-floating-result": severity } }
    const problems = messages(project([config]), "problem")
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain("functype/no-floating-result")
  })

  it("only notes a style rule that isn't an error", () => {
    const findings = diagnose(project([{ ...healthy, rules: { ...healthy.rules, "prefer-option": "warn" } }]))
    expect(hasProblem(findings)).toBe(false)
    expect(findings.some(({ level, message }) => level === "note" && message.includes("prefer-option"))).toBe(true)
  })

  it("fails without type information, even with every rule on", () => {
    expect(messages(project([{ ...healthy, typeInformation: false }]), "problem")).toEqual([
      expect.stringContaining("No type information"),
    ])
  })

  it("notes a safety rule relaxed for some files, but not for tests", () => {
    const relaxedFor = (glob: string) => ({
      ...healthy,
      overrides: [{ files: [glob], rules: { "no-floating-result": "off" as const } }],
    })
    expect(messages(project([relaxedFor("legacy/**")]), "note")).toHaveLength(1)
    expect(messages(project([relaxedFor("**/*.{test,spec}.ts")]), "note")).toHaveLength(0)
    expect(messages(project([relaxedFor("src/latest/**")]), "note")).toHaveLength(1)
  })

  it("fails without functype, without a lint config, without the plugin, and on a config it can't read", () => {
    expect(hasProblem(diagnose({ directory: "/app", otherCopies: [], lint: [] }))).toBe(true)
    expect(hasProblem(diagnose(project([])))).toBe(true)
    expect(hasProblem(diagnose(project([{ ...healthy, pluginLoaded: false }])))).toBe(true)
    expect(messages(project([{ tool: "ESLint", error: "boom" }]), "problem")[0]).toContain("boom")
  })

  it("notes an older plugin and a second functype", () => {
    expect(messages(project([{ ...healthy, pluginVersion: "2.206.1" }]), "note")).toHaveLength(1)
    expect(messages(project([{ ...healthy, pluginVersion: "2.0.0" }]), "note")).toHaveLength(1)
    const otherCopies = [{ usedBy: "functype-log", version: "1.9.0" }]
    expect(messages(project([healthy], { otherCopies }), "note")).toHaveLength(1)
  })
})

describe("readOxlintConfig", () => {
  const plugin = (specifier: string) => ({ jsPlugins: [{ name: "functype", specifier }] })
  const read = (printed: unknown) => readOxlintConfig(printed, "oxlint.config.ts", "/app")

  it("reads Oxlint's severity names", () => {
    const { rules } = read({
      rules: { "functype/a": "deny", "functype/b": ["warn", {}], "functype/c": "allow", "no-var": "deny" },
    })
    expect(rules).toEqual({ a: "error", b: "warn", c: "off" })
  })

  it("has type information only from the /oxlint entry", () => {
    expect(read(plugin("eslint-plugin-functype/oxlint")).typeInformation).toBe(true)
    expect(read(plugin("/x/eslint-plugin-functype/dist/oxlint.js")).typeInformation).toBe(true)
    expect(read(plugin("eslint-plugin-functype"))).toMatchObject({ pluginLoaded: true, typeInformation: false })
    expect(read({}).pluginLoaded).toBe(false)
  })

  it.each(["**/*.ts", "**/*.{ts,tsx}", "src/**", "src/**/*.ts", "*.ts"])(
    "takes a rule's severity from an override for %s",
    (glob) => {
      const config = read({
        rules: { "functype/no-let": "deny" },
        overrides: [{ files: [glob], rules: { "functype/no-let": "allow" } }],
      })
      expect(config).toMatchObject({ rules: { "no-let": "off" }, overrides: [] })
    },
  )

  it.each(["**/*.js", "**/*.{js,mjs}", "web/**/*.ts", "**/*.test.ts", "**/*.{test,spec}.{ts,tsx}"])(
    "keeps an override for %s apart",
    (glob) => {
      const config = read({
        rules: { "functype/no-let": "deny" },
        overrides: [{ files: [glob], rules: { "functype/no-let": "allow" } }],
      })
      expect(config).toMatchObject({ rules: { "no-let": "error" }, overrides: [{ files: [glob] }] })
    },
  )
})

describe("readEslintConfig", () => {
  it("reads severities, the plugin's version and type information", () => {
    const config = readEslintConfig(
      {
        plugins: ["@", "functype:eslint-plugin-functype@2.207.0"],
        languageOptions: { parserOptions: { projectService: true } },
        rules: { "functype/a": [2], "functype/b": [1, {}], "functype/c": [0] },
      },
      "src/index.ts",
    )
    expect(config).toMatchObject({
      pluginLoaded: true,
      pluginVersion: "2.207.0",
      typeInformation: true,
      rules: { a: "error", b: "warn", c: "off" },
    })
    expect(readEslintConfig({ plugins: ["functype"] }, "x")).toMatchObject({
      pluginLoaded: true,
      typeInformation: false,
    })
  })
})

describe("inspect", () => {
  const state = { dir: "" }
  const write = (path: string, content: unknown): void => {
    const file = join(state.dir, path)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content))
  }
  /** A stand-in linter that runs `script` for `--print-config`. */
  const linter = (name: string, script: string, under = "node_modules"): void => {
    write(`${under}/${name}/package.json`, { name, version: "1.0.0", bin: { [name]: "./cli.cjs" } })
    write(`${under}/${name}/cli.cjs`, script)
  }
  const printing = (config: unknown): string => `console.log(${JSON.stringify(JSON.stringify(config))})`
  const oxlintConfig = {
    jsPlugins: [{ name: "functype", specifier: "eslint-plugin-functype/oxlint" }],
    rules: { "functype/no-let": "deny" },
  }

  beforeEach(() => {
    state.dir = realpathSync(mkdtempSync(join(tmpdir(), "functype doctor ")))
    write("package.json", { dependencies: { functype: "^2.7.0", "functype-log": "^1.0.0" } })
    write("node_modules/functype/package.json", { version: "2.7.0" })
    write("src/a.ts", "export {}")
    write("src/b.ts", "export {}")
  })
  afterEach(() => rmSync(state.dir, { recursive: true, force: true }))

  it("finds a linter that only ts-builds depends on", () => {
    write("oxlint.config.ts", "")
    write("node_modules/ts-builds/package.json", {})
    linter("oxlint", printing(oxlintConfig), "node_modules/ts-builds/node_modules")
    expect(inspect(state.dir)).toMatchObject({
      functypeVersion: "2.7.0",
      lint: [{ tool: "Oxlint", pluginLoaded: true, typeInformation: true, rules: { "no-let": "error" } }],
    })
  })

  it("asks ESLint about the next file when it ignores the first", () => {
    write("eslint.config.mjs", "")
    linter(
      "eslint",
      `const file = process.argv.at(-1)
       console.log(file.endsWith("a.ts") ? "undefined" : JSON.stringify({ plugins: ["functype"] }))`,
    )
    const [lint] = inspect(state.dir).lint
    expect(lint).toMatchObject({ tool: "ESLint", pluginLoaded: true, source: expect.stringContaining("b.ts") })
  })

  it("reports a linter that fails, prints nonsense, or isn't installed", () => {
    write("oxlint.config.ts", "")
    expect(inspect(state.dir).lint).toEqual([{ tool: "Oxlint", error: "oxlint isn't installed" }])
    linter("oxlint", `console.error("bad config"); process.exit(1)`)
    expect(inspect(state.dir).lint).toEqual([{ tool: "Oxlint", error: "bad config" }])
    linter("oxlint", `console.log("hello")`)
    expect(inspect(state.dir).lint[0]).toHaveProperty("error")
  })

  it("uses the nearer config, and both when they are side by side", () => {
    linter("oxlint", printing(oxlintConfig))
    linter("eslint", printing({ plugins: [] }))
    write("eslint.config.js", "")
    write("packages/api/package.json", {})
    write("packages/api/src/index.ts", "export {}")
    write("packages/api/oxlint.config.ts", "")
    const tools = (dir: string) => inspect(join(state.dir, dir)).lint.map(({ tool }) => tool)
    expect(tools("packages/api")).toEqual(["Oxlint"])
    expect(tools(".")).toEqual(["ESLint"])
    write("oxlint.config.ts", "")
    expect(tools(".")).toEqual(["Oxlint", "ESLint"])
  })

  it("finds a companion that resolves another functype", () => {
    write("node_modules/functype-log/package.json", { version: "1.0.0" })
    expect(inspect(state.dir).otherCopies).toEqual([])
    write("node_modules/functype-log/node_modules/functype/package.json", { version: "1.9.0" })
    expect(inspect(state.dir).otherCopies).toEqual([{ usedBy: "functype-log", version: "1.9.0" }])
  })

  it("exits 1 on a problem and 0 without one, from the command line", () => {
    write("oxlint.config.ts", "")
    const run = (config: unknown) => {
      linter("oxlint", printing(config))
      const cli = join(__dirname, "../../src/cli/index.ts")
      // tsx resolves the "@/" alias from this package's tsconfig.
      return spawnSync(process.execPath, ["--import", "tsx", cli, "doctor", state.dir, "--json"], {
        cwd: join(__dirname, "../.."),
        encoding: "utf8",
      })
    }
    const bad = run(oxlintConfig)
    expect(bad.status).toBe(1)
    expect(JSON.parse(bad.stdout)).toMatchObject({ ok: false, directory: state.dir })
    const rules = Object.fromEntries(SAFETY_RULES.map((rule) => [`functype/${rule}`, "deny"]))
    const good = run({ ...oxlintConfig, rules })
    expect(good.status).toBe(0)
    expect(JSON.parse(good.stdout)).toMatchObject({ ok: true })
  }, 30_000)
})
