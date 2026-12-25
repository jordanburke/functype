import { type Either, IO, Left, List, Option, Right } from "functype"

// Linted by Oxlint itself in tests/oxlint/entry.test.ts. Each line marked below breaks the rule it names.
const parse = (s: string): Either<string, number> => (s === "" ? Left("empty") : Right(1))
const effect = (): IO<never, never, number> => IO.succeed(1)
const holder = { result: parse("x"), items: List([1, 2]) }

export const run = (): void => {
  parse("dropped") // no-floating-result
  effect() // no-floating-io
  console.log(JSON.stringify(holder)) // no-serialize-container
  const plain: number[] = []
  plain.push(1) // no-array-mutation
  const o = Option("a")
  console.log(o.isSome) // no-uncalled-method
  console.log(new Map([["a", 1]]).get("a")) // a native Map: nothing to report
}

export const unreachable = (value: never): string => JSON.stringify(value)
