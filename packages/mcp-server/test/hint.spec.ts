import { beforeAll, describe, expect, it } from "vitest"

import { initDocsData } from "../src/lib/docs/data"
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
})
