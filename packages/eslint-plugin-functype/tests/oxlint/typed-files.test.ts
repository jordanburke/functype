import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"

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
  const { program, esTreeNodeToTSNodeMap } = state.typedFiles!(join(state.dir, file), text)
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

describe("loadNativeApi", () => {
  it("finds the TypeScript beside this plugin when the project has none", async () => {
    expect(await loadNativeApi(state.dir)).toHaveProperty("API")
  })
})
