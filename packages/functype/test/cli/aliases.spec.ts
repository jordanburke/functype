import { describe, expect, it } from "vitest"

import { ALIASES } from "@/cli/aliases"
import { Either, IO, List, Map, Option, Set, Some, Stack, Try, Tuple } from "@/index"

const types: Record<string, { readonly instance: object; readonly companion: object }> = {
  Option: { instance: Option(1), companion: Option },
  Either: { instance: Either.right(1), companion: Either },
  Try: { instance: Try(() => 1), companion: Try },
  List: { instance: List([1]), companion: List },
  Map: { instance: Map([["a", 1]]), companion: Map },
  Set: { instance: Set([1]), companion: Set },
  Stack: { instance: Stack([1]), companion: Stack },
  Tuple: { instance: Tuple.of(1), companion: Tuple },
  IO: { instance: IO.succeed(1), companion: IO },
}

/** The methods a replacement names: `add(Tuple.of(k, v))` gives `add`, and not the `of` of its argument. */
const methodsIn = (replacement: string): string[] =>
  replacement
    .split(/,? or |, (?=\w+\()/)
    .map((part) => /^(?:IO\.)?(\w+)\(/.exec(part)?.[1])
    .filter((name) => name !== undefined)

describe("ALIASES", () => {
  it("covers only types this test can check", () => {
    expect(Object.keys(ALIASES).filter((name) => !(name in types))).toEqual([])
  })

  for (const [name, aliases] of Object.entries(ALIASES)) {
    const { instance, companion } = types[name]!

    it(`names real ${name} methods for names ${name} doesn't have`, () => {
      for (const [alias, replacement] of Object.entries(aliases.instance ?? {})) {
        expect(alias in instance, `${name} has ${alias}`).toBe(false)
        const methods = methodsIn(replacement)
        expect(methods, replacement).not.toEqual([])
        for (const method of methods) expect(method in instance, `${name} has no ${method}`).toBe(true)
      }
    })

    it(`names real functions for names the ${name} companion doesn't have`, () => {
      for (const [alias, replacement] of Object.entries(aliases.static ?? {})) {
        expect(alias in companion, `${name}.${alias} exists`).toBe(false)
        const constructors = { Option, Some }
        for (const fn of methodsIn(replacement)) {
          expect(fn in companion || fn in constructors, `no ${fn}`).toBe(true)
        }
      }
    })
  }
})
