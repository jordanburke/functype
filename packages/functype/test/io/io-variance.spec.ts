import { describe, expectTypeOf, it } from "vitest"

import { IO, Tag } from "@/io"

/**
 * Guards IO<R, E, A> variance: `<out R, out E, out A>`, as in Effect.
 *
 *   - E covariant: `IO<R, never, A>` assigns to `IO<R, WideE, A>` without cast.
 *   - A covariant: `IO<R, E, Narrow>` assigns to `IO<R, E, Wide>` without cast.
 *   - R covariant: an IO needing fewer services assigns to one needing more (#654).
 *
 * History of regressions this file guards:
 *   - 0.60.x: `IO<R, E, A>` was invariant because `IOEffect`'s `RecoverWith`
 *     and `Fold` branches stored `f: (e: E) => IO<R, E, A>` — E in both
 *     param and return of one stored callback makes that function type
 *     invariant in E, which propagated through the `[IOEffectKey]` field.
 *   - 0.60.1: fixed by widening stored callback inputs to `unknown`
 *     (matches pre-existing `Map`/`FlatMap`/`MapError` pattern).
 *     Consumers that previously needed `IO.succeed(v) as unknown as IO<never, ApiError, T>`
 *     can now write `IO.succeed(v)` and let covariance do the work.
 */

type ApiError = { readonly _tag: "ApiError"; readonly message: string }
type NetworkError = { readonly _tag: "NetworkError"; readonly cause: unknown }
type WideError = ApiError | NetworkError

class Animal {
  readonly kind = "animal" as const
}
class Dog extends Animal {
  readonly breed = "dog" as const
}

describe("IO covariance in E", () => {
  it("widens IO<never, never, A> to IO<never, ApiError, A> without cast", () => {
    const pure = IO.succeed(42)
    const widened: IO<never, ApiError, number> = pure
    expectTypeOf(widened).toEqualTypeOf<IO<never, ApiError, number>>()
  })

  it("widens narrow tagged error to union error without cast", () => {
    const narrow: IO<never, ApiError, string> = IO.fail<ApiError>({ _tag: "ApiError", message: "nope" })
    const wide: IO<never, WideError, string> = narrow
    expectTypeOf(wide).toEqualTypeOf<IO<never, WideError, string>>()
  })

  it("flows through flatMap — result E is unioned narrowly", () => {
    const chained = IO.succeed(1).flatMap((n) =>
      n > 0 ? IO.succeed(n * 2) : IO.fail<ApiError>({ _tag: "ApiError", message: "bad" }),
    )
    // With <out E>, no cast needed to assign to a wider error set.
    const wide: IO<never, WideError, number> = chained
    expectTypeOf(wide).toEqualTypeOf<IO<never, WideError, number>>()
  })

  it("rejects narrowing (@ts-expect-error)", () => {
    const wide: IO<never, WideError, string> = IO.fail<WideError>({ _tag: "ApiError", message: "x" })
    // @ts-expect-error — can't narrow covariant E
    const narrow: IO<never, ApiError, string> = wide
    void narrow
  })
})

describe("IO covariance in A", () => {
  it("widens IO<R, E, Dog> to IO<R, E, Animal>", () => {
    const dogIO: IO<never, never, Dog> = IO.succeed(new Dog())
    const animalIO: IO<never, never, Animal> = dogIO
    expectTypeOf(animalIO).toEqualTypeOf<IO<never, never, Animal>>()
  })

  it("rejects narrowing A (@ts-expect-error)", () => {
    const animalIO: IO<never, never, Animal> = IO.succeed(new Animal())
    // @ts-expect-error — can't narrow covariant A
    const dogIO: IO<never, never, Dog> = animalIO
    void dogIO
  })
})

type Db = { readonly db: true }
type Log = { readonly log: true }

describe("IO covariance in R", () => {
  const DbTag = Tag<Db>("Db")
  const needsDb: IO<Db, never, string> = IO.service(DbTag).map(() => "row")

  it("widens an IO needing no services to one needing some", () => {
    const pure: IO<never, never, string> = IO.succeed("x")
    const widened: IO<Db, never, string> = pure
    expectTypeOf(widened).toEqualTypeOf<IO<Db, never, string>>()
  })

  it("widens IO<Db> to IO<Db | Log>", () => {
    const wide: IO<Db | Log, never, string> = needsDb
    expectTypeOf(wide).toEqualTypeOf<IO<Db | Log, never, string>>()
  })

  it("widens to a generic R", () => {
    const lift = <R>(io: IO<never, never, string>): IO<R, never, string> => io
    expectTypeOf(lift<Db>(IO.succeed("x"))).toEqualTypeOf<IO<Db, never, string>>()
  })

  it("combines branches that need different services", () => {
    const flag = Math.random() > 2
    const fail = IO.fail<ApiError>({ _tag: "ApiError", message: "no" })
    const either: IO<Db, ApiError, string> = flag ? fail : needsDb
    const chained: IO<Db, ApiError, string> = IO.succeed(1).flatMap(() => (flag ? fail : needsDb))
    expectTypeOf(either).toEqualTypeOf<IO<Db, ApiError, string>>()
    expectTypeOf(chained).toEqualTypeOf<IO<Db, ApiError, string>>()
  })

  it("rejects dropping a service (@ts-expect-error)", () => {
    // @ts-expect-error — an IO that needs Db can't pass as one that needs nothing
    const pure: IO<never, never, string> = needsDb
    void pure
  })
})
