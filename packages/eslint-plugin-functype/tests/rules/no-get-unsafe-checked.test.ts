import { describe } from "vitest"

import rule from "../../src/rules/no-get-unsafe"
import { ruleTester } from "../utils/rule-tester"
import { typedFilename, typedRuleTester } from "../utils/typed-rule-tester"

/**
 * `if (e.isLeft()) return …; use(e.orThrow())` can't throw, so it isn't unsafe. `prefer-fold` owns the
 * style of it. Each invalid case is a shape where the check does NOT cover the unwrap.
 */
const fn = (body: string): string => `async function f(result, other, flag) { ${body} }`

const allowed = (name: string, body: string) => ({ name, code: fn(body) })

const reported = (name: string, code: string, receiver = "result", method = "orThrow()") => ({
  name,
  code,
  errors: [
    {
      messageId: "noUnsafeGet" as const,
      suggestions: [
        {
          messageId: "suggestGetOrElse" as const,
          output: code.replace(`${receiver}.${method}`, `${receiver}.getOrElse(() => undefined /* TODO: default */)`),
        },
        {
          messageId: "suggestFold" as const,
          output: code.replace(
            `${receiver}.${method}`,
            `${receiver}.fold(() => undefined /* TODO: onNone */, (v) => v /* TODO: onSome */)`,
          ),
        },
      ],
    },
  ],
})

describe("no-get-unsafe: a value the code already checked", () => {
  ruleTester.run("no-get-unsafe", rule, {
    valid: [
      allowed(
        "continue to an outer loop",
        "outer: for (const a of other) { for (const result of a) { if (result.isNone()) continue outer; use(result.orThrow()) } }",
      ),
      allowed("without types, isFailure reads as a Try's", "if (result.isFailure()) return 1; return result.orThrow()"),
      allowed("in a switch case", "switch (flag) { case 1: if (result.isNone()) return 1; use(result.orThrow()) }"),
      allowed("as what a switch tests", "if (result.isNone()) return 1; switch (result.orThrow()) { case 1: log() }"),
      {
        name: "at the top level",
        code: "const maybe = mk(); if (maybe.isNone()) throw new Error('x'); use(maybe.orThrow())",
      },
      allowed("early return on Left", "if (result.isLeft()) return result; return result.orThrow()"),
      allowed("early return in a block", "if (result.isNone()) { log(); return 1 } const v = result.orThrow()"),
      allowed("early throw unless Success", "if (!result.isSuccess()) throw new Error('x'); return result.orThrow()"),
      allowed("negated success check", "if (!result.isSome()) return 1; return result.orThrow()"),
      allowed("Option's isEmpty property", "if (result.isEmpty) return 1; return result.orThrow()"),
      allowed("one side of ||", "if (flag || result.isNone()) return 1; return result.orThrow()"),
      allowed("inside the success branch", "if (result.isRight()) { use(result.orThrow()) }"),
      allowed("inside the else branch", "if (result.isLeft()) { log() } else { use(result.orThrow()) }"),
      allowed("else branch that exits", "if (result.isSome()) { log() } else { return 1 } use(result.orThrow())"),
      allowed(
        "both sides of a nested if exit",
        "if (result.isNone()) { if (flag) return 1; else return 2 } use(result.orThrow())",
      ),
      allowed("ternary", "return result.isSome() ? result.orThrow() : 1"),
      allowed("&&", "return result.isSome() && result.orThrow()"),
      allowed("||", "return result.isNone() || result.orThrow()"),
      allowed(
        "continue in a loop",
        "for (const result of other) { if (result.isNone()) continue; use(result.orThrow()) }",
      ),
      allowed(
        "checked in an outer block",
        "if (result.isLeft()) return 1; if (flag) { for (const a of other) use(a, result.orThrow()) }",
      ),
      allowed(
        "a callback after the check",
        "if (result.isLeft()) return 1; return other.each((a) => a + result.orThrow())",
      ),
      allowed("a const", "const maybe = await other(); if (maybe.isNone()) return 1; return maybe.orThrow()"),
      allowed(
        "a let that is never reassigned",
        "let maybe = other(); if (maybe.isNone()) return 1; return maybe.orThrow()",
      ),
    ],
    invalid: [
      reported("left of the &&", fn("return result.orThrow() && result.isSome()")),
      reported("in the test itself", fn("if (result.orThrow() && result.isSome()) log()")),
      reported("right of ??", fn("return result.isNone() ?? result.orThrow()")),
      reported(
        "another switch case",
        fn("switch (flag) { case 1: if (result.isNone()) return 1; break; case 2: return result.orThrow() }"),
      ),
      reported(
        "an import can change",
        'import { result } from "./state"; export function f() { if (result.isNone()) return 1; bump(); return result.orThrow() }',
      ),
      reported(
        "a var in a loop, read by a later callback",
        "function f(xs, cbs) { for (var result of xs) { if (result.isNone()) continue; cbs.push(() => result.orThrow()) } }",
      ),
      reported("no check", fn("return result.orThrow()")),
      reported("the check is on another value", fn("if (other.isLeft()) return 1; return result.orThrow()")),
      reported("the check doesn't exit", fn("if (result.isLeft()) { log() } return result.orThrow()")),
      reported("the exit is conditional", fn("if (result.isLeft()) { if (flag) return 1 } return result.orThrow()")),
      reported("the check proves it is missing", fn("if (result.isRight()) return 1; return result.orThrow()")),
      reported("inside the failure branch", fn("if (result.isLeft()) { use(result.orThrow()) }")),
      reported("one side of &&", fn("if (flag && result.isNone()) return 1; return result.orThrow()")),
      reported("the check comes after", fn("const v = result.orThrow(); if (result.isLeft()) return 1; return v")),
      reported(
        "the check is in a sibling block",
        fn("if (flag) { if (result.isLeft()) return 1 } return result.orThrow()"),
      ),
      reported(
        "a labeled break lands on the next line",
        fn("a: if (result.isLeft()) { break a } return result.orThrow()"),
      ),
      reported("reassigned", fn("if (result.isLeft()) return 1; result = other(); return result.orThrow()")),
      reported(
        "declared again with var",
        fn("var maybe = a(); if (maybe.isNone()) return 1; var maybe = b(); return maybe.orThrow()"),
        "maybe",
      ),
      reported(
        "a shadowing variable",
        fn("if (result.isLeft()) return 1; return other.each((result) => result.orThrow())"),
      ),
      reported(
        "a hoisted function can run before the check",
        fn("g(); if (result.isLeft()) return 1; function g() { return result.orThrow() }"),
      ),
      reported(
        "a call gives a new value each time",
        fn("if (maybeUser().isNone()) return 1; return maybeUser().orThrow()"),
        "maybeUser()",
      ),
      reported(
        "a property can change between the check and the unwrap",
        fn("if (other.result.isNone()) return 1; await flag; return other.result.orThrow()"),
        "other.result",
      ),
      reported(
        "a checked outer value says nothing about the one inside it",
        fn("if (result.isLeft()) return 1; return result.orThrow().orThrow()"),
        "result.orThrow()",
      ),
    ],
  })

  const typed = { filename: typedFilename, options: [{ allowInTests: false }] }
  typedRuleTester.run("no-get-unsafe (type-aware)", rule, {
    valid: [
      {
        ...typed,
        name: "a Try that isn't a Failure is a Success",
        code: 'import { type Try } from "functype"; export const f = (read: Try<number>): number => { if (read.isFailure()) return 0; return read.orThrow() }',
      },
      {
        ...typed,
        name: "an Exit checked with isSuccess",
        code: 'import { type Exit } from "functype"; export const f = (exit: Exit<string, number>): number => { if (!exit.isSuccess()) return 0; return exit.orThrow() }',
      },
      {
        ...typed,
        name: "checked Either under any name",
        code: 'import { Either } from "functype"; export const f = (read: Either<string, number>): number => { if (read.isLeft()) return 0; return read.orThrow() }',
      },
    ],
    invalid: [
      {
        ...reported(
          "an Exit that isn't a Failure may be a Die or Interrupted",
          'import { type Exit } from "functype"; export const f = (exit: Exit<string, number>): number => { if (exit.isFailure()) return 0; return exit.orThrow() }',
          "exit",
        ),
        ...typed,
      },
      {
        ...reported(
          "unchecked Either under any name",
          'import { Either } from "functype"; export const f = (read: Either<string, number>): number => { return read.orThrow() }',
          "read",
        ),
        ...typed,
      },
    ],
  })
})
