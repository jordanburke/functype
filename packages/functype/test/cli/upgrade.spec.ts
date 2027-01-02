import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"

import { afterEach, beforeEach, describe, expect, it } from "vitest"

import { VERSION } from "@/cli/data"
import { CHANGES } from "@/cli/upgrade/changes"
import { formatReport, isAfter, parseVersion, report } from "@/cli/upgrade/report"

const NOTE = "**What needs a change:**"

/** The CHANGELOG's versions and their text, newest first. */
const versions = readFileSync(join(__dirname, "../../CHANGELOG.md"), "utf8")
  .split(/^## /m)
  .slice(1)
  .map((text) => ({ version: text.split(/[\s]/)[0] ?? "", notes: text.split(NOTE).length - 1 }))

describe("the table of changes", () => {
  it("has an entry for each CHANGELOG note that says what needs a change", () => {
    for (const { version, notes } of versions.filter(
      ({ version }) => version === "Unreleased" || isAfter(version, "2.0.0"),
    )) {
      // An unreleased change names the version it will ship in, which only a release settles.
      const entries = CHANGES.filter(({ since }) =>
        version === "Unreleased" ? isAfter(since, VERSION) : since === version,
      )
      expect(entries.length, `CHANGELOG ${version}`).toBeGreaterThanOrEqual(notes)
    }
  })

  it("names only versions the CHANGELOG has, or the next one, in order", () => {
    const released = versions.map(({ version }) => version)
    expect(CHANGES.filter(({ since }) => !released.includes(since) && !isAfter(since, VERSION))).toEqual([])
    expect(
      new globalThis.Set(CHANGES.map(({ since }) => since).filter((since) => isAfter(since, VERSION))).size,
    ).toBeLessThan(2)
    CHANGES.slice(1).forEach(({ since }, i) => expect(isAfter(CHANGES[i]!.since, since)).toBe(false))
  })

  /** One line each change must find, and one it must not. */
  const samples: ReadonlyArray<readonly [title: string, found: string, fine: string]> = [
    ["A method passed without its value", "xs.filter(set.has)", "xs.filter((x) => set.has(x))"],
    ["head, last, tail", "if (list.head) go()", "if (list.head()) go()"],
    ["A method passed without its value", "IO.sync(this.ref.get)", "IO.sync(() => this.ref.get())"],
    ["A method passed without its value", "const { getOrElse } = opt", "const { value } = opt"],
    ["head, last, tail", "`${xs.tail}`", "fetch(url, { ...init })"],
    ["head, last, tail", "if (list.head === undefined) stop()", "doc.head = next"],
    ["head, last, tail", "flag ? list.last : 0", "document.head.append(el)"],
    ["getOrElse calls its argument", "opt.getOrElse(handler)", "opt.getOrElse(() => handler)"],
    ["run() rejects", "await io.run()", "await io.runExit()"],
    ["IO.all runs", "IO.all(steps)", "Promise.all(steps)"],
    ["IO.async and IO.tryPromise", "IO.async((page = 1) => load(page))", "IO.async(async () => load())"],
    ["IO.async and IO.tryPromise", "IO.async(", "IO.async<number>((signal) => load(signal))"],
    ["IO.async and IO.tryPromise", "IO.async<number>(load)", "IO.async( ( ) => load())"],
    ["IO.async and IO.tryPromise", "try: load,", "try: (signal) => fetch(url, { signal }),"],
    ["race and timeout", "io.timeout(5)", "AbortSignal.timeout(5)"],
    ["Collections freeze", "Object.isFrozen(list)", "Object.freeze(list)"],
    ["functype values no longer hold", "expect(x).toMatchSnapshot()", "expect(x).toMatchObject({})"],
    ["timeoutTo returns", "io.timeoutTo(5, x)", "io.timeout(5)"],
    ["mapError, recover", "IO.sync(() => parse(x)).recover(0)", "IO.tryCatch(f, g).recover(0)"],
    ["A Content-Type", "defaultHeaders: { a: 1 },", "headers: { a: 1 },"],
    ["A Content-Type", 'headers: { "content-type": "text/plain" }', 'headers: { "Content-Type": "application/json" }'],
    ["IO.fromPromiseEither", "IO.fromPromiseEither(save)", "IO.fromPromiseEither(() => save())"],
    ["A LazyList runs", "LazyList<number>([1])", "const xs: LazyList<number> = ys"],
  ]

  it.each(samples)("searches for: %s", (title, found, fine) => {
    const search = CHANGES.find((change) => change.title.startsWith(title))?.search
    expect(search?.test(found)).toBe(true)
    expect(search?.test(fine)).toBe(false)
  })

  it("stays quick on a long line that never closes what it opens", { timeout: 2_000 }, () => {
    const starts = ["IO.async(", "try:", ".head"].map((start) => start + " ".repeat(60_000))
    const repeated = ["const{getOrElse,", "IO.async<", "fromPromiseEither<", "LazyList<", "a.b."]
    const lines = [...starts, ...repeated.map((text) => text.repeat(40_000)), `const{${"getOrElse,".repeat(40_000)}`]
    for (const { search } of CHANGES) for (const line of lines) search?.test(line)
  })

  it("has a sample for every search", () => {
    const untested = CHANGES.filter(
      ({ search, title }) => search && !samples.some(([start]) => title.startsWith(start)),
    )
    expect(untested).toEqual([])
  })
})

describe("versions", () => {
  it("reads short forms and refuses anything else", () => {
    expect(parseVersion("2").orUndefined()).toBe("2.0.0")
    expect(parseVersion("v2.3").orUndefined()).toBe("2.3.0")
    for (const bad of ["", "latest", "2.x", "^2.3.0", "packages/api"]) expect(parseVersion(bad).isNone()).toBe(true)
  })

  it("compares by number", () => {
    expect(isAfter("2.10.0", "2.9.9")).toBe(true)
    expect(isAfter("2.0.0", "1.27.2")).toBe(true)
    expect(isAfter("2.3.0", "2.3.0")).toBe(false)
  })
})

describe("report", () => {
  const state = { dir: "" }
  const write = (path: string, text: string): void => {
    mkdirSync(dirname(join(state.dir, path)), { recursive: true })
    writeFileSync(join(state.dir, path), text)
  }
  beforeEach(() => {
    state.dir = mkdtempSync(join(tmpdir(), "functype-upgrade-"))
  })
  afterEach(() => rmSync(state.dir, { recursive: true, force: true }))

  const titles = (from: string, to: string) => report(state.dir, from, to).changes.map(({ since }) => since)

  it("lists the changes after one version, up to another", () => {
    expect(new globalThis.Set(titles("2.4.0", "2.6.1"))).toEqual(new globalThis.Set(["2.5.0", "2.6.0"]))
    expect(titles("2.6.0", "2.6.0")).toEqual([])
    expect(formatReport(report(state.dir, "2.6.0", "2.6.1"))).toContain("Nothing since that version needs a change.")
  })

  it("doesn't call it clear when nothing was upgraded or nothing was read", () => {
    for (const from of ["2.6.0", "3.0.0"])
      expect(formatReport(report(state.dir, from, "2.6.0"))).toContain("This functype is 2.6.0. Upgrade it first")
    const empty = formatReport(report(state.dir, "1.27.2", "2.0.0"))
    expect(empty).toContain("NOT SEARCHED")
    expect(empty).not.toContain("NO LINE FOUND")
    write("src/a.ts", "")
    expect(formatReport(report(state.dir, "1.27.2", "2.0.0"))).toContain("NO LINE FOUND FOR THESE IN 1 file (")
  })

  it("finds lines in sources and tests, files that import functype first", () => {
    write("src/a.ts", "// IO.all(comment)\nexport const a = IO.all(steps)\n")
    write("test/b.spec.ts", 'import { IO } from "functype"\n\nIO.all(steps)\n')
    for (const skipped of ["node_modules/x/i.ts", "dist/i.js", "src/a.d.ts"]) write(skipped, "IO.all(steps)")
    write("packages/api/package.json", "{}")
    write("packages/api/src/c.ts", "IO.all(steps)")
    const found = report(state.dir, "1.27.2", "2.0.0").changes.find(({ title }) => title.startsWith("IO.all"))
    expect(found?.places).toEqual([
      { file: "test/b.spec.ts", line: 3, text: "IO.all(steps)" },
      { file: "packages/api/src/c.ts", line: 1, text: "IO.all(steps)" },
      { file: "src/a.ts", line: 2, text: "export const a = IO.all(steps)" },
    ])
  })

  it("prints what tsc reports, what to read, and what it found no line for", () => {
    write("src/a.ts", Array.from({ length: 7 }, () => "IO.all(steps)").join("\n"))
    const text = formatReport(report(state.dir, "1.27.2", "2.4.0"))
    expect(text).toContain("TSC REPORTS THESE")
    expect(text).toContain("src/a.ts:5  IO.all(steps)")
    expect(text).toContain("and 2 more; --json lists them all")
    expect(text.indexOf("NO LINE FOUND")).toBeLessThan(text.indexOf("timeoutTo returns"))
    expect(text).toContain("https://functype.org/upgrading-to-2")
  })
})
