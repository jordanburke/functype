import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { diagnose, formatFindings, hasProblem, SAFETY_RULES, STYLE_RULES } from "@/cli/doctor/diagnose"
import type { FileGroup, Inspection, LintConfig, Severities, Severity } from "@/cli/doctor/diagnose"
import { appliesTo, isIgnored } from "@/cli/doctor/globs"
import { inspect, readEslintConfig, readOxlintConfig } from "@/cli/doctor/inspect"

const allAt = (severity: Severity): Severities =>
  Object.fromEntries([...SAFETY_RULES, ...STYLE_RULES].map((rule) => [rule, severity]))

const group: FileGroup = {
  files: ["src/a.ts", "src/b.ts"],
  pluginLoaded: true,
  pluginVersion: "2.207.0",
  typeInformation: true,
  rules: allAt("error"),
}
const lintOf = (...groups: ReadonlyArray<FileGroup>): LintConfig => ({ tool: "Oxlint", groups })
const healthy = lintOf(group)
const withRule = (rule: string, severity: Severity, files = group.files): FileGroup => ({
  ...group,
  files,
  rules: { ...group.rules, [rule]: severity },
})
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
    const problems = messages(project([lintOf(withRule("no-floating-result", severity))]), "problem")
    expect(problems).toHaveLength(1)
    expect(problems[0]).toContain("functype/no-floating-result")
    expect(problems[0]).not.toContain("source files")
  })

  it("fails on a safety rule that isn't an error in some files, and says how many", () => {
    const found = project([lintOf(group, withRule("no-floating-io", "off", ["src/old/c.ts"]))])
    expect(messages(found, "problem")).toEqual([
      expect.stringContaining("in 1 of 3 source files, such as src/old/c.ts"),
    ])
    expect(messages(found, "ok").join()).not.toContain("safety rules are errors")
  })

  it("only notes a style rule that isn't an error", () => {
    const findings = diagnose(project([lintOf(withRule("prefer-option", "warn"))]))
    expect(hasProblem(findings)).toBe(false)
    expect(findings.some(({ level, message }) => level === "note" && message.includes("prefer-option"))).toBe(true)
  })

  it("fails without type information, or without the plugin, in any file", () => {
    const other = { ...group, files: ["src/c.ts"] }
    const untyped = messages(project([lintOf(group, { ...other, typeInformation: false })]), "problem")
    expect(untyped).toEqual([expect.stringContaining("No type information in 1 of 3")])
    const unloaded = messages(project([lintOf(group, { ...other, pluginLoaded: false, rules: {} })]), "problem")
    expect(unloaded).toEqual([expect.stringContaining("doesn't load eslint-plugin-functype in 1 of 3")])
  })

  it("fails without functype, a lint config, a linted file, the plugin, or a config it can read", () => {
    expect(hasProblem(diagnose({ directory: "/app", otherCopies: [], lint: [] }))).toBe(true)
    expect(hasProblem(diagnose(project([])))).toBe(true)
    expect(hasProblem(diagnose(project([lintOf()])))).toBe(true)
    expect(hasProblem(diagnose(project([lintOf({ ...group, pluginLoaded: false })])))).toBe(true)
    expect(messages(project([{ tool: "ESLint", error: "boom" }]), "problem")[0]).toContain("boom")
  })

  it("notes an older plugin and a second functype", () => {
    expect(messages(project([lintOf({ ...group, pluginVersion: "2.206.1" })]), "note")).toHaveLength(1)
    expect(messages(project([lintOf({ ...group, pluginVersion: "2.0.0" })]), "note")).toHaveLength(1)
    const otherCopies = [{ usedBy: "functype-log", version: "1.9.0" }]
    expect(messages(project([healthy], { otherCopies }), "note")).toHaveLength(1)
  })
})

describe("readOxlintConfig", () => {
  const jsPlugins = [{ name: "functype", specifier: "eslint-plugin-functype/oxlint" }]
  const read = (printed: object, file = "src/a.ts") => readOxlintConfig({ jsPlugins, ...printed }, file, "/app")

  it("reads Oxlint's severity names", () => {
    const rules = { "functype/a": "deny", "functype/b": ["warn", {}], "functype/c": "allow", "no-var": "deny" }
    expect(read({ rules })?.rules).toEqual({ a: "error", b: "warn", c: "off" })
  })

  it("has type information only from the /oxlint entry", () => {
    const from = (specifier: string) => read({ jsPlugins: [{ name: "functype", specifier }] })
    expect(from("/x/eslint-plugin-functype/dist/oxlint.js")?.typeInformation).toBe(true)
    expect(from("eslint-plugin-functype")).toMatchObject({ pluginLoaded: true, typeInformation: false })
    expect(read({ jsPlugins: [] })?.pluginLoaded).toBe(false)
  })

  it("follows the name the project gives the plugin", () => {
    const named = [{ name: "fp", specifier: "eslint-plugin-functype/oxlint" }]
    expect(read({ jsPlugins: named, rules: { "fp/no-let": "deny" } })?.rules).toEqual({ "no-let": "error" })
  })

  it("applies the overrides that name the file, the last one winning", () => {
    const config = {
      rules: { "functype/no-let": "allow" },
      overrides: [
        { files: ["**/*.tsx"], rules: { "functype/no-let": "deny" } },
        { files: ["web/**"], excludeFiles: ["web/keep/**"], rules: { "functype/no-let": "warn" } },
      ],
    }
    expect(read(config, "src/a.ts")?.rules).toEqual({ "no-let": "off" })
    expect(read(config, "src/a.tsx")?.rules).toEqual({ "no-let": "error" })
    expect(read(config, "web/a.tsx")?.rules).toEqual({ "no-let": "warn" })
    expect(read(config, "web/keep/a.tsx")?.rules).toEqual({ "no-let": "error" })
  })

  it("leaves out an ignored file", () => {
    expect(read({ ignorePatterns: ["src/**"] })).toBeUndefined()
  })
})

describe("readEslintConfig", () => {
  it("reads severities, the plugin's version and type information", () => {
    const config = readEslintConfig({
      plugins: ["@", "fp:eslint-plugin-functype@2.207.0"],
      languageOptions: { parserOptions: { projectService: true } },
      rules: { "fp/a": [2], "fp/b": [1, {}], "fp/c": [0], "no-var": [2] },
    })
    expect(config).toEqual({
      pluginLoaded: true,
      pluginVersion: "2.207.0",
      typeInformation: true,
      rules: { a: "error", b: "warn", c: "off" },
    })
    expect(readEslintConfig({ plugins: ["functype"] })).toMatchObject({ pluginLoaded: true, typeInformation: false })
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

  const groupsIn = (directory = state.dir): ReadonlyArray<FileGroup> =>
    inspect(directory).lint.flatMap((lint) => {
      if ("error" in lint) throw new Error(lint.error)
      return lint.groups
    })
  const realPackage = (name: string, from = join(__dirname, "../..")): string => {
    const found = join(from, "node_modules", name)
    return existsSync(found) ? realpathSync(found) : realPackage(name, dirname(from))
  }
  const link = (name: string, target: string): void => {
    mkdirSync(dirname(join(state.dir, "node_modules", name)), { recursive: true })
    symlinkSync(target, join(state.dir, "node_modules", name), "junction")
  }

  it("finds a linter that only ts-builds depends on", () => {
    write("oxlint.config.ts", "")
    write("node_modules/ts-builds/package.json", {})
    linter("oxlint", printing(oxlintConfig), "node_modules/ts-builds/node_modules")
    expect(groupsIn()).toMatchObject([
      { files: ["src/a.ts", "src/b.ts"], pluginLoaded: true, typeInformation: true, rules: { "no-let": "error" } },
    ])
  })

  it("reports a linter that fails, prints nonsense, or isn't installed", () => {
    write("oxlint.config.ts", "")
    expect(inspect(state.dir).lint).toEqual([{ tool: "Oxlint", error: "oxlint isn't installed" }])
    linter("oxlint", `console.error("bad config"); process.exit(1)`)
    expect(inspect(state.dir).lint).toEqual([{ tool: "Oxlint", error: "bad config" }])
    linter("oxlint", `console.error("Failed to parse.\\n\\n  x Rule 'a' not found"); process.exit(1)`)
    expect(inspect(state.dir).lint).toEqual([{ tool: "Oxlint", error: "Failed to parse. x Rule 'a' not found" }])
    linter("oxlint", `console.log("hello")`)
    expect(inspect(state.dir).lint[0]).toHaveProperty("error")
  })

  it("finds instructions that don't name functype's guide, up to the repository's root", () => {
    const unlinked = (dir: string) => inspect(join(state.dir, dir)).unlinkedInstructions
    write("AGENTS.md", "Outside the repository.")
    write("repo/.git/HEAD", "")
    write("repo/packages/api/package.json", {})
    write("repo/node_modules/functype/package.json", { name: "functype", version: "2.8.0" })
    write("repo/CLAUDE.md", "Use functype.")
    expect(unlinked("repo/packages/api")).toBeUndefined() // this functype ships no guide

    write("repo/node_modules/functype/AGENTS.md", "")
    expect(unlinked("repo/packages/api")).toEqual({
      file: "../../CLAUDE.md",
      guide: "node_modules/functype/AGENTS.md",
    })
    const note = diagnose(inspect(join(state.dir, "repo/packages/api"))).find(({ level }) => level === "note")
    expect(note?.fix).toContain("read node_modules/functype/AGENTS.md.")

    write("repo/packages/api/AGENTS.md", "Read node_modules/functype/AGENTS.md first.")
    expect(unlinked("repo/packages/api")).toBeUndefined()
    rmSync(join(state.dir, "repo/packages/api/AGENTS.md"))
    rmSync(join(state.dir, "repo/CLAUDE.md"))
    expect(unlinked("repo/packages/api")).toBeUndefined() // no instructions, so nothing to link from
  })

  it("names the guide where it is installed, as a path from the instructions in a monorepo", () => {
    const guide = () => inspect(join(state.dir, "packages/api")).unlinkedInstructions
    const install = (at: string): void => {
      write(`${at}/functype/package.json`, { name: "functype", version: "2.8.0" })
      write(`${at}/functype/AGENTS.md`, "")
    }
    write(".git/HEAD", "")
    write("packages/api/package.json", {})
    write(".claude/CLAUDE.md", "")
    install("packages/api/node_modules")
    expect(guide()).toEqual({
      file: "../../.claude/CLAUDE.md",
      guide: "packages/api/node_modules/functype/AGENTS.md",
    })

    rmSync(join(state.dir, "packages/api/node_modules"), { recursive: true })
    install("node_modules")
    write("packages/api/AGENTS.md", "")
    expect(guide()).toEqual({ file: "AGENTS.md", guide: "../../node_modules/functype/AGENTS.md" })
  })

  it("reports two Oxlint configs in one directory, which Oxlint refuses", () => {
    linter("oxlint", printing(oxlintConfig))
    write("oxlint.config.ts", "")
    write(".oxlintrc.json", {})
    expect(inspect(state.dir).lint[0]).toHaveProperty("error")
  })

  it("uses the nearer linter, and both when they are side by side", () => {
    const tools = (dir: string) => inspect(join(state.dir, dir)).lint.map(({ tool }) => tool)
    write("eslint.config.js", "")
    write("packages/api/package.json", {})
    write("packages/api/src/index.ts", "export {}")
    write("packages/api/oxlint.config.ts", "")
    expect(tools("packages/api")).toEqual(["Oxlint"])
    expect(tools(".")).toEqual(["ESLint"])
    write("oxlint.config.ts", "")
    expect(tools(".")).toEqual(["Oxlint", "ESLint"])
  })

  it("leaves out tests, declarations and nested packages", () => {
    linter("oxlint", printing(oxlintConfig))
    write("oxlint.config.ts", "")
    for (const file of ["a.test.ts", "b.d.ts", "test/c.ts", "nested/d.ts", "e.mts", "f.tsx"]) write(`src/${file}`, "")
    write("src/nested/package.json", {})
    expect(groupsIn()[0]?.files).toEqual(["src/a.ts", "src/b.ts", "src/e.mts", "src/f.tsx"])
  })

  it("skips build output at the top of a package, but not folders with those names in src", () => {
    linter("oxlint", printing(oxlintConfig))
    write("oxlint.config.ts", "")
    write("lib/out.ts", "")
    write("src/lib/c.ts", "")
    expect(groupsIn()[0]?.files).toEqual(["src/a.ts", "src/b.ts", "src/lib/c.ts"])
    rmSync(join(state.dir, "src"), { recursive: true })
    write("app/d.ts", "")
    expect(groupsIn()[0]?.files).toEqual(["app/d.ts"])
  })

  it("lets functype's own package check itself", () => {
    write("package.json", { name: "functype", version: "9.9.9" })
    expect(inspect(state.dir).functypeVersion).toBe("9.9.9")
  })

  it("resolves real ESLint's config for each file", () => {
    link("eslint", realPackage("eslint"))
    write(
      "eslint.config.mjs",
      `const rule = { create: () => ({}) }
       const functype = {
         meta: { name: "eslint-plugin-functype", version: "2.207.0" },
         rules: { "no-floating-result": rule },
       }
       console.log("noise a config may print")
       process.stdout.write("and more")
       const on = { "functype/no-floating-result": "error" }
       export default [
         { files: ["**/*.ts"], plugins: { functype }, rules: on, languageOptions: { parserOptions: { projectService: true } } },
         { files: ["src/old/**"], rules: { "functype/no-floating-result": "off" } },
         { ignores: ["src/b.ts"] },
       ]`,
    )
    write("src/old/c.ts", "export {}")
    expect(groupsIn()).toMatchObject([
      {
        files: ["src/a.ts"],
        pluginVersion: "2.207.0",
        typeInformation: true,
        rules: { "no-floating-result": "error" },
      },
      { files: ["src/old/c.ts"], rules: { "no-floating-result": "off" } },
    ])
  }, 30_000)

  describe("with real Oxlint", () => {
    const files = [
      "a.ts",
      "b.tsx",
      "src/a.ts",
      "src/b.tsx",
      "src/c.mts",
      "src/old/d.ts",
      "src/old/deep/e.ts",
      "web/f.ts",
      "src/[id]/g.ts",
      "src/lib/h.ts",
    ]
    /** The files Oxlint reports `debugger` in, which every file has. */
    const reported = (config: object): ReadonlyArray<string> => {
      write(".oxlintrc.json", config)
      for (const file of files) write(`app/${file}`, "debugger\n")
      const run = spawnSync(
        process.execPath,
        [join(realPackage("oxlint", realPackage("ts-builds")), "bin/oxlint"), "-f", "json", "."],
        { cwd: state.dir, encoding: "utf8" },
      )
      const { diagnostics } = JSON.parse(run.stdout) as { diagnostics: ReadonlyArray<{ filename: string }> }
      return files.filter((file) =>
        diagnostics.some(({ filename }) => filename.replaceAll("\\", "/") === `app/${file}`),
      )
    }

    it.each([
      "**/*.ts",
      "**/*.tsx",
      "*.ts",
      "app/*.ts",
      "app/**",
      "**/src/**",
      "app/src/*",
      "app/**/*.{ts,mts}",
      "**/{old,web}/**/*.ts",
      "app/src/?.ts",
      "./app/src/**",
      "**/[ab].ts",
      "**/[!ab].ts",
      "app/src/**.ts",
      "app/src**",
      "!app/src/**",
      "!*.ts",
      "app/src/\\[id\\]/*.ts",
      "{app,other}/web/**",
      "/app/src/**",
      "app/src/",
      "app/src",
    ])("matches the same files for an override on %s", (glob) => {
      const expected = reported({
        rules: { "no-debugger": "off" },
        overrides: [{ files: [glob], rules: { "no-debugger": "error" } }],
      })
      expect(files.filter((file) => appliesTo([glob], `app/${file}`))).toEqual(expected)
    })

    it.each([
      [["app/src/**"]],
      [["src"]],
      [["old/"]],
      [["/app/web"]],
      [["*.tsx"]],
      [["app/src/*.ts"]],
      [["**/*.ts", "!app/web/f.ts"]],
      [["./app/src"]],
      [["*.ts/"]],
      [["app/src/**.ts"]],
      [["app/src/\\[id\\]"]],
      [["**/lib"]],
      [["\\a.ts"]],
    ])("ignores the same files for %j", (patterns) => {
      const expected = reported({ rules: { "no-debugger": "error" }, ignorePatterns: patterns })
      expect(files.filter((file) => !isIgnored(patterns, `app/${file}`))).toEqual(expected)
    })

    it("gives a file its nearest config, whole", () => {
      link("oxlint", realPackage("oxlint", realPackage("ts-builds")))
      write("node_modules/eslint-plugin-functype/package.json", {
        version: "2.207.0",
        exports: { "./oxlint": "./o.js" },
      })
      write(
        "node_modules/eslint-plugin-functype/o.js",
        `export default { rules: { "no-floating-result": { create: () => ({}) } } }`,
      )
      write(".oxlintrc.json", { ...oxlintConfig, rules: { "functype/no-floating-result": "error" } })
      write("src/old/.oxlintrc.json", {})
      write("src/old/c.ts", "export {}")
      expect(groupsIn()).toMatchObject([
        { files: ["src/a.ts", "src/b.ts"], pluginLoaded: true, rules: { "no-floating-result": "error" } },
        { files: ["src/old/c.ts"], pluginLoaded: false },
      ])
    })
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
