import { execFile } from "node:child_process"
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { createRequire } from "node:module"
import { dirname, join } from "node:path"

import { afterAll, beforeAll, describe, expect, it } from "vitest"
import { build } from "tsdown"

const packageRoot = join(import.meta.dirname, "..", "..")
const fixtures = join(import.meta.dirname, "..", "fixtures", "typed")
const oxlint = join(dirname(createRequire(import.meta.url).resolve("oxlint/package.json")), "bin", "oxlint")

type Diagnostic = {
  readonly code?: string
  readonly message: string
  readonly labels: ReadonlyArray<{ readonly span: { readonly line: number } }>
}

const RULES = [
  "no-floating-result",
  "no-floating-io",
  "no-serialize-container",
  "no-array-mutation",
  "no-uncalled-method",
  "no-get-unsafe",
] as const

/**
 * The real thing: the Oxlint binary, loading this plugin's `/oxlint` entry. The rule suites check each
 * rule with TypeScript 7.1's types, but on typescript-eslint's syntax tree. Only this runs on Oxlint's.
 */
describe("eslint-plugin-functype/oxlint", () => {
  const project = { dir: "" }

  beforeAll(async () => {
    project.dir = await mkdtemp(join(packageRoot, "node_modules", ".oxlint-test-"))
    await cp(fixtures, project.dir, { recursive: true })
    await build({
      cwd: packageRoot,
      config: false,
      entry: ["src/oxlint.ts"],
      outDir: join(project.dir, "plugin"),
      format: "esm",
      dts: false,
      logLevel: "silent",
    })
    const rules = Object.fromEntries(RULES.map((name) => [`functype/${name}`, "error"]))
    await writeFile(
      join(project.dir, ".oxlintrc.json"),
      JSON.stringify({
        jsPlugins: [{ name: "functype", specifier: "./plugin/oxlint.mjs" }],
        categories: { correctness: "off" },
        rules,
      }),
    )
  })

  afterAll(() => rm(project.dir, { recursive: true, force: true }))

  const lint = (file: string): Promise<ReadonlyArray<string>> =>
    new Promise((resolve, reject) => {
      execFile(process.execPath, [oxlint, "-f", "json", file], { cwd: project.dir }, (_, stdout, stderr) => {
        try {
          const { diagnostics } = JSON.parse(stdout) as { readonly diagnostics: ReadonlyArray<Diagnostic> }
          resolve(diagnostics.map((d) => `${d.labels[0]?.span.line}: ${d.code ?? d.message}`).toSorted())
        } catch {
          reject(new Error(`oxlint printed no JSON:\n${stdout}\n${stderr}`))
        }
      })
    })

  it("reports what needs types, and nothing else", async () => {
    const source = (await readFile(join(fixtures, "mistakes.ts"), "utf8")).split("\n")
    const expected = source.flatMap((line, index) => {
      const rule = RULES.find((name) => line.endsWith(`// ${name}`))
      return rule === undefined ? [] : [`${index + 1}: functype(${rule})`]
    })
    expect(expected).toHaveLength(5)
    expect(await lint("mistakes.ts")).toEqual(expected.toSorted())
  })
})
