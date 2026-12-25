import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { afterAll, beforeAll, describe, expect, it } from "vitest"

import { loadNativeApi } from "../../src/oxlint/native-typescript"
import { openTypedFiles, type TypedFiles } from "../../src/oxlint/typed-files"

const state: { dir: string; typedFiles?: TypedFiles } = { dir: "" }

beforeAll(async () => {
  state.dir = await mkdtemp(join(tmpdir(), "functype-typed-files-"))
  await writeFile(
    join(state.dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { strict: true, types: [] }, include: ["*.ts"] }),
  )
  await writeFile(join(state.dir, "a.ts"), "export const a = [1]\n")
  await writeFile(join(state.dir, "b.ts"), 'import { a } from "./a"\nexport const b = a\n')
  state.typedFiles = openTypedFiles(await loadNativeApi(import.meta.dirname), state.dir)
})

afterAll(() => rm(state.dir, { recursive: true, force: true }))

/** Whether the exported name in `text` is array-like, asked at that name's own position. */
const isArray = (file: string, text: string, name: string): boolean => {
  const start = text.indexOf(`${name} =`)
  const { program, esTreeNodeToTSNodeMap } = state.typedFiles!(join(state.dir, file), text)!
  const checker = program.getTypeChecker()
  const node = esTreeNodeToTSNodeMap.get({ type: "Identifier", name, range: [start, start + name.length] })
  expect(node).toBeDefined()
  return checker.isArrayLikeType(checker.getTypeAtLocation(node))
}

describe("openTypedFiles", () => {
  it("reads types from the linted text, then from disk again once they agree", async () => {
    const onDisk = await readFile(join(state.dir, "a.ts"), "utf8")
    expect(isArray("a.ts", onDisk, "a")).toBe(true)
    expect(isArray("a.ts", "// unsaved\nexport const a = 1\n", "a")).toBe(false)
    expect(isArray("a.ts", onDisk, "a")).toBe(true)
  })

  it("types one file from the unsaved text of another, as an editor has both open", async () => {
    const a = await readFile(join(state.dir, "a.ts"), "utf8")
    const b = await readFile(join(state.dir, "b.ts"), "utf8")
    expect(isArray("a.ts", "export const a = 1\n", "a")).toBe(false)
    expect(isArray("b.ts", `// unsaved\n${b}`, "b")).toBe(false)
    expect(isArray("a.ts", a, "a")).toBe(true)
    expect(isArray("b.ts", b, "b")).toBe(true)
  })

  it("sees a file that changed on disk once another is edited", async () => {
    const b = await readFile(join(state.dir, "b.ts"), "utf8")
    await writeFile(join(state.dir, "c.ts"), "export const c = [1]\n")
    const usesC = 'import { c } from "./c"\nexport const b = c\n'
    expect(isArray("b.ts", usesC, "b")).toBe(true)
    await writeFile(join(state.dir, "c.ts"), "export const c = 1\n")
    expect(isArray("b.ts", `// edited\n${usesC}`, "b")).toBe(false)
    expect(isArray("b.ts", b, "b")).toBe(true)
  })
})

describe("openTypedFiles across projects", () => {
  const write = async (files: Readonly<Record<string, string>>): Promise<string> => {
    const dir = await mkdtemp(join(state.dir, "project-"))
    for (const [name, text] of Object.entries(files)) {
      await mkdir(dirname(join(dir, name)), { recursive: true })
      await writeFile(join(dir, name), text)
    }
    return dir
  }
  const open = async (dir: string) => {
    const warnings: string[] = []
    const typedFiles = openTypedFiles(await loadNativeApi(import.meta.dirname), dir, (message) => {
      warnings.push(message)
    })
    const types = async (name: string) => typedFiles(join(dir, name), await readFile(join(dir, name), "utf8"))
    return { types, warnings }
  }

  it("keeps typing files after one TypeScript crashes on", async () => {
    const dir = await write({
      "tsconfig.json": JSON.stringify({ files: [], references: [{ path: "./tsconfig.app.json" }] }),
      "tsconfig.app.json": JSON.stringify({ compilerOptions: { composite: true, types: [] }, include: ["src"] }),
      "src/one.ts": "export const one = 1\n",
      "src/two.ts": "export const two = 2\n",
      "root.config.ts": "export const root = 1\n",
    })
    const { types, warnings } = await open(dir)
    expect(await types("src/one.ts")).toBeDefined()
    expect(await types("root.config.ts")).toBeUndefined()
    expect(await types("src/two.ts")).toBeDefined()
    expect(warnings).toHaveLength(1)
    expect(warnings[0]).toContain("root.config.ts")
  })

  it("leaves a file TypeScript can't open without types, and says nothing", async () => {
    const dir = await write({ "tsconfig.json": "{}", "a.vue": "let a\n", "a.ts": "export const a = 1\n" })
    const { types, warnings } = await open(dir)
    expect(await types("a.vue")).toBeUndefined()
    expect(await types("a.ts")).toBeDefined()
    expect(warnings).toEqual([])
  })

  it("checks a file with its own tsconfig when another project loaded it first", async () => {
    const config = (paths: Readonly<Record<string, ReadonlyArray<string>>>) =>
      JSON.stringify({ compilerOptions: { strict: true, types: [], paths }, include: ["src"] })
    const dir = await write({
      "a/tsconfig.json": config({ "#lib": ["./src/lib.ts"] }),
      "a/src/lib.ts": "export const lib = [1]\n",
      "a/src/uses.ts": 'import { lib } from "#lib"\nexport const uses = lib\n',
      "b/tsconfig.json": config({ "@a": ["../a/src/uses.ts"] }),
      "b/src/b.ts": 'import { uses } from "@a"\nexport const b = uses\n',
    })
    const { types } = await open(dir)
    expect(await types("b/src/b.ts")).toBeDefined()
    const services = (await types("a/src/uses.ts"))!
    const start = 'import { lib } from "#lib"\nexport const '.length
    const node = services.esTreeNodeToTSNodeMap.get({ type: "Identifier", name: "uses", range: [start, start + 4] })
    const checker = services.program.getTypeChecker()
    // Under b's options "#lib" doesn't resolve, and this would be `any`.
    expect((checker.getTypeAtLocation(node) as { readonly flags: number }).flags & 1).toBe(0)
  })
})

describe("loadNativeApi", () => {
  it("finds the TypeScript beside this plugin when the project has none", async () => {
    expect(await loadNativeApi(state.dir)).toHaveProperty("API")
  })
})
