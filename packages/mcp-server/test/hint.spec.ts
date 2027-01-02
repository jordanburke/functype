import { beforeAll, describe, expect, it, vi } from "vitest"

import { ALIASES, initDocsData } from "../src/lib/docs/data"
import { validateCode } from "../src/lib/validator/validate"

const hints = (code: string) => validateCode(code).diagnostics.map((d) => d.hint)

describe("hints for other libraries' method names", () => {
  beforeAll(() => initDocsData())

  it("names the functype method, on a value and on a companion", () => {
    expect(hints(`Option(1).unwrap()`)).toEqual([
      "functype's Option has no unwrap. Use orThrow() or getOrElse(() => fallback).",
    ])
    expect(hints(`const f = (e: Either<string, number>) => e.mapError((s) => s.length)`)[0]).toContain("mapLeft(f)")
    expect(hints(`List([1]).push(2)`)[0]).toContain("add(item)")
    expect(hints(`Tuple.of(1, "a").set(0, 2)`)[0]).toContain("with(index, value)")
    expect(hints(`IO.succeed(1).then((n) => n)`)[0]).toContain("map(f)")
    expect(hints(`Option.fromNullable(1)`)[0]).toContain("Use Option(value)")
  })

  it("finds the call inside a chain and a callback", () => {
    expect(hints(`List([Option(1)]).map((o) => o.map((n) => n + 1)?.unwrap())`)[0]).toContain("orThrow()")
  })

  it("finds the type behind undefined, a snippet's alias, and a check that narrowed it", () => {
    expect(hints(`declare const o: Option<number> | undefined\no?.unwrap()`)[0]).toContain("orThrow()")
    expect(hints(`declare const xs: readonly Option<number>[]\nxs[0]?.unwrap()`)[0]).toContain("orThrow()")
    const aliased = `type Result<T> = Either<Error, T>\ndeclare const r: Result<number>\n`
    expect(hints(`${aliased}r.mapError((e) => e)`)[0]).toContain("mapLeft(f)")
    const narrowed = hints(`${aliased}if (r.isRight()) { r.unwrap() } else { r.mapErr((e: Error) => e) }`)
    expect(narrowed.map((hint) => hint?.slice(0, 31))).toEqual([
      "functype's Either has no unwrap",
      "functype's Either has no mapErr",
    ])
    expect(hints(`declare const t: Try<number>\nif (t.isSuccess()) t.get()`)[0]).toContain("functype's Try")
    expect(hints(`declare const x: Option<number> | Either<string, number>\nx.unwrap()`)).toEqual([undefined])
  })

  it("gives none for a name it doesn't know, or an error of another kind", () => {
    expect(hints(`Option(1).frobnicate()`)).toEqual([undefined])
    expect(hints(`Option(1).toString2`)).toEqual([undefined])
    expect(hints(`Option(1).constructor2`)).toEqual([undefined])
    expect(hints(`const n: number = Option(1)`)).toEqual([undefined])
  })

  it("gives none for a native type or the snippet's own type with the same name", () => {
    expect(hints(`new globalThis.Set([1]).includes(1)`)).toEqual([undefined])
    expect(hints(`import { List } from "functype"\ntype Option = { a: 1 }\ndeclare const o: Option\no.unwrap`)).toEqual(
      [undefined],
    )
  })

  it("gives none after loading another functype fails, rather than hints for the old one", async () => {
    expect(ALIASES).not.toEqual({})
    vi.spyOn(Date, "now").mockImplementation(() => {
      throw new Error("no such version")
    })
    await expect(initDocsData(true)).rejects.toThrow("no such version")
    vi.restoreAllMocks()
    expect(hints(`Option(1).unwrap()`)).toEqual([undefined])
    await initDocsData(true)
    expect(hints(`Option(1).unwrap()`)[0]).toContain("orThrow()")
  })
})
