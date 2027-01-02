import { describe, expect, expectTypeOf, it } from "vitest"

import { Tagged } from "@/error"
import { IO } from "@/io"

type NotFound = { readonly _tag: "NotFound"; readonly id: string }
const NotFound = Tagged<NotFound>("NotFound")
type Timeout = { readonly _tag: "Timeout" }
const Timeout = Tagged<Timeout>("Timeout")
type Denied = { readonly _tag: "Denied"; readonly reason?: string }
const Denied = Tagged<Denied>("Denied")

describe("Tagged", () => {
  it("builds a plain object with its tag", () => {
    const error = NotFound({ id: "7" })
    expect(error).toEqual({ _tag: "NotFound", id: "7" })
    expect(Object.getPrototypeOf(error)).toBe(Object.prototype)
    expect(JSON.parse(JSON.stringify(error))).toEqual(error)
    expectTypeOf(error).toEqualTypeOf<NotFound>()
  })

  it("asks for the fields the type has", () => {
    expect(Timeout()).toEqual({ _tag: "Timeout" })
    expect(Denied()).toEqual({ _tag: "Denied" })
    expect(Denied({ reason: "no" })).toEqual({ _tag: "Denied", reason: "no" })
    // @ts-expect-error -- id is required
    NotFound()
    // @ts-expect-error -- id is a string
    NotFound({ id: 7 })
    // @ts-expect-error -- Timeout has no fields
    Timeout({ after: 5 })
  })

  it("takes either shape of a type whose variants share a tag", () => {
    type Bad = { readonly _tag: "Bad"; readonly line: number } | { readonly _tag: "Bad"; readonly file: string }
    const Bad = Tagged<Bad>("Bad")
    expect(Bad({ line: 1 })).toEqual({ _tag: "Bad", line: 1 })
    expect(Bad({ file: "a" })).toEqual({ _tag: "Bad", file: "a" })
    // @ts-expect-error -- one of the shapes is required
    Bad()
  })

  it("doesn't let a field change the tag", () => {
    // @ts-expect-error -- _tag is set for you
    expect(NotFound({ id: "7", _tag: "Other" })).toEqual({ _tag: "NotFound", id: "7" })
  })

  it("recognizes its own tag only", () => {
    expect(NotFound.is(NotFound({ id: "7" }))).toBe(true)
    for (const value of [Timeout(), null, undefined, "NotFound", {}]) expect(NotFound.is(value)).toBe(false)
    const value: NotFound | Timeout = NotFound({ id: "7" }) as NotFound | Timeout
    if (NotFound.is(value)) expectTypeOf(value).toEqualTypeOf<NotFound>()
  })

  it("works with catchTag, which narrows the error", () => {
    const find = IO.fail<NotFound | Timeout>(NotFound({ id: "7" }))
    const handled = find.catchTag(NotFound.tag, (e) => IO.succeed(e.id))
    expect(handled.runSync().value).toBe("7")
    expectTypeOf(handled).toEqualTypeOf<IO<never, Timeout, string>>()
  })

  it("rejects a wrong tag, a missing type and a union of variants", () => {
    // @ts-expect-error -- the type's tag is NotFound
    Tagged<NotFound>("Notfound")
    // @ts-expect-error -- name the type
    Tagged("NotFound")
    // @ts-expect-error -- the tag must be a literal
    Tagged<{ readonly _tag: string; readonly id: string }>("NotFound")
    // @ts-expect-error -- one constructor builds one variant
    Tagged<NotFound | Timeout>("NotFound")
  })
})
