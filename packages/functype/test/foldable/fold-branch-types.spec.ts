import { describe, expect, expectTypeOf, it } from "vitest"

import type { IOType } from "@/index"
import { Either, Exit, IO, Left, List, Map, None, Obj, Option, Right, Some, Stack, Try } from "@/index"
import { TracedOption } from "@/traced"

/**
 * `fold` and `match` on a sum type take branches of different types (#653). The result is the
 * union of the branch types, as in Effect's `Option.match`. Each branch's return is also checked
 * against the other branches' types without inferring from them (`Sibling`, not `NoInfer`; see #681), so a branch such as
 * `(v) => Right(v)` picks up its `Left` type from a sibling `Left<string, number>(...)`. It is one
 * signature, not an overload pair, because TypeScript can't call an overloaded method on a union
 * receiver.
 */

type Forbidden = { readonly _tag: "Forbidden" }
type Missing = { readonly _tag: "Missing" }
const forbidden: Forbidden = { _tag: "Forbidden" }
const missing: Missing = { _tag: "Missing" }

const some = Option<{ name: string }>({ name: "ada" })
const none = Option<{ name: string }>(undefined)
const o: Option<number> = Option(1)

describe("fold and match with branches of different types", () => {
  it("compiles IO.fail against IO.succeed under a declared type, flatMap and IO.gen", async () => {
    const declared = (opt: Option<{ name: string }>): IOType<never, Forbidden, string> =>
      opt.fold(
        () => IO.fail(forbidden),
        (r) => IO.succeed(r.name),
      )
    const chained = IO.succeed(none).flatMap((opt) =>
      opt.fold(
        () => IO.fail(forbidden),
        (r) => IO.succeed(r.name),
      ),
    )
    const generated = IO.gen(function* () {
      return yield* some.fold(
        () => IO.fail(forbidden),
        (r) => IO.succeed(r.name),
      )
    })
    expectTypeOf(chained).toEqualTypeOf<IOType<never, Forbidden, string>>()
    expectTypeOf(generated).toEqualTypeOf<IOType<never, Forbidden, string>>()
    expect((await declared(some).run()).orThrow()).toBe("ada")
    expect((await chained.run()).isLeft()).toBe(true)
    expect((await generated.run()).orThrow()).toBe("ada")
  })

  it("unions two different errors", () => {
    const io = none.fold(
      () => IO.fail(forbidden),
      () => IO.fail(missing),
    )
    expectTypeOf(io).toEqualTypeOf<IOType<never, Forbidden, never> | IOType<never, Missing, never>>()
  })

  it("widens match on Option, Either, Try, List, Map and Stack", () => {
    expectTypeOf(Stack([1]).match({ Empty: () => "empty" as const, NonEmpty: (vs) => vs.length })).toEqualTypeOf<
      "empty" | number
    >()
    expectTypeOf(o.match({ None: () => "none" as const, Some: (n) => n })).toEqualTypeOf<number | "none">()
    const either: Either<Missing, number> = Either.right(1)
    expectTypeOf(either.match({ Left: (l) => l._tag, Right: (n) => n })).toEqualTypeOf<"Missing" | number>()
    expectTypeOf(Try(() => 1).match({ Success: (n) => n, Failure: () => null })).toEqualTypeOf<number | null>()
    expectTypeOf(List([1]).match({ Empty: () => "empty" as const, NonEmpty: (vs) => vs.length })).toEqualTypeOf<
      "empty" | number
    >()
    expectTypeOf(
      Map<string, number>([]).match({ Empty: () => "empty" as const, NonEmpty: (es) => es.length }),
    ).toEqualTypeOf<"empty" | number>()
  })

  it("widens fold on Either, Try and Obj", () => {
    const either: Either<Missing, number> = Either.left(missing)
    expectTypeOf(
      either.fold(
        (l) => l._tag,
        (n) => n,
      ),
    ).toEqualTypeOf<"Missing" | number>()
    expectTypeOf(
      Try(() => 1).fold(
        () => null,
        (n) => n,
      ),
    ).toEqualTypeOf<null | number>()
    expectTypeOf(
      Obj({ a: 1 }).fold(
        () => "none" as const,
        (v) => v.a,
      ),
    ).toEqualTypeOf<"none" | number>()
    expect(
      either.fold(
        (l) => l._tag,
        (n) => n,
      ),
    ).toBe("Missing")
  })

  it("widens TracedOption.fold", () => {
    const traced = TracedOption(Some(1), { emit: () => undefined }, "span")
    const folded = traced.fold(
      () => "none" as const,
      (n) => n,
    )
    expectTypeOf(folded).toEqualTypeOf<"none" | number>()
    expect(folded).toBe(1)
  })

  it("widens IO.fold and IO.match", async () => {
    const folded = IO.succeed(1).fold(
      () => "bad" as const,
      (n) => n,
    )
    const matched = IO.fail(missing).match({ failure: (e) => e._tag, success: () => 0 })
    expectTypeOf(folded).toEqualTypeOf<IOType<never, never, "bad" | number>>()
    expectTypeOf(matched).toEqualTypeOf<IOType<never, never, "Missing" | number>>()
    expect((await folded.run()).orThrow()).toBe(1)
    expect((await matched.run()).orThrow()).toBe("Missing")
  })

  it("widens Exit.fold and Exit.match over every handler", () => {
    const exit: Exit<Missing, number> = Exit.fail(missing)
    expectTypeOf(
      exit.fold(
        (e) => e._tag,
        (n) => n,
        () => null,
        () => false,
      ),
    ).toEqualTypeOf<"Missing" | number | null | boolean>()
    expectTypeOf(exit.match({ Success: (n) => n, Failure: (e) => e._tag, Interrupted: () => null })).toEqualTypeOf<
      number | "Missing" | null
    >()
    expect(
      exit.fold(
        (e) => e._tag,
        (n) => n,
      ),
    ).toBe("Missing")
  })
})

describe("fold and match keep the types they inferred before", () => {
  it("infers one type when the branches share one", () => {
    expectTypeOf(
      o.fold<string>(
        () => "none",
        (n) => String(n),
      ),
    ).toEqualTypeOf<string>()
    expectTypeOf(
      o.fold(
        () => "none",
        () => "some",
      ),
    ).toEqualTypeOf<string>()
    expectTypeOf(
      o.fold(
        () => 0,
        (v) => v,
      ),
    ).toEqualTypeOf<number>()
    expectTypeOf(
      o.fold(
        () => null,
        (v) => v,
      ),
    ).toEqualTypeOf<number | null>()
    const typed: Option<number> = o.fold(
      () => None(),
      (v) => Some(v),
    )
    expect(typed.orThrow()).toBe(1)
  })

  it("keeps one type on Either, Try, Exit and IO when the branches share one", () => {
    const either: Either<Missing, number> = Either.right(1)
    expectTypeOf(
      either.fold(
        () => 0,
        (n) => n,
      ),
    ).toEqualTypeOf<number>()
    expectTypeOf(
      Try(() => 1).fold(
        () => "none",
        (n) => String(n),
      ),
    ).toEqualTypeOf<string>()
    const exit: Exit<Missing, number> = Exit.succeed(1)
    expectTypeOf(
      exit.fold(
        () => 0,
        (n) => n,
      ),
    ).toEqualTypeOf<number>()
    expectTypeOf(
      IO.succeed(1).fold(
        () => 0,
        (n) => n,
      ),
    ).toEqualTypeOf<IOType<never, never, number>>()
  })

  it("types an empty array branch as never[], unless given a type argument", () => {
    const bare = o.fold(
      () => [],
      (v) => [v],
    )
    expectTypeOf(bare).toEqualTypeOf<never[] | number[]>()
    const folded = o.fold<number[]>(
      () => [],
      (v) => [v],
    )
    expectTypeOf(folded).toEqualTypeOf<number[]>()
    expect(folded.includes(1)).toBe(true)
    const matched = List<number>([]).match<number[]>({ Empty: () => [], NonEmpty: (vs) => vs })
    expectTypeOf(matched).toEqualTypeOf<number[]>()
    expect(matched.includes(1)).toBe(false)
  })

  it("types a branch from its sibling, so Right(v) keeps the Left type", () => {
    const fromNone = o.fold(
      () => Left<string, number>("missing"),
      (v) => Right(v),
    )
    expect(
      fromNone
        .mapLeft((l) => l.length)
        .fold(
          (n) => -n,
          (v) => v,
        ),
    ).toBe(1)

    const either: Either<string, number> = Either.right(2)
    const both = either.fold(
      (l) => Left<string, number>(l),
      (r) => Right(r * 2),
    )
    expect(
      both
        .mapLeft((l) => l.length)
        .fold(
          (n) => -n,
          (v) => v,
        ),
    ).toBe(4)

    const keysReversed = o.match({ None: () => Left<string, number>("x"), Some: (v) => Right(v) })
    expect(
      keysReversed
        .mapLeft((l) => l.length)
        .fold(
          (n) => -n,
          (v) => v,
        ),
    ).toBe(1)
  })

  it("keeps a generic caller's type readable", () => {
    const orUndefined = <T>(x: Option<T>) =>
      x.fold(
        () => undefined,
        (v) => v,
      )
    expectTypeOf(orUndefined<number>).returns.toEqualTypeOf<number | undefined>()
  })

  it("needs a type argument for a void branch against a non-void one", () => {
    const seen: number[] = []
    const bare = (): void =>
      // @ts-expect-error number | void is not void
      o.fold(
        () => {},
        (v) => seen.push(v),
      )
    const typed = (): void =>
      o.fold<void>(
        () => {},
        (v) => seen.push(v),
      )
    bare()
    typed()
    expect(seen).toEqual([1, 1])
  })
})

describe("fold and match on a union receiver", () => {
  const flag = Math.random() > 2

  it("still resolves on a union of two IOs", async () => {
    const io = (flag ? IO.succeed(1) : IO.fail(missing)).fold(
      () => 0,
      (r) => r,
    )
    expectTypeOf(io).toEqualTypeOf<IOType<never, never, number>>()
    expect((await io.run()).orThrow()).toBe(0)
  })

  it("runs a fold whose branches are different IOs", async () => {
    const load: IOType<never, Forbidden, string> = IO.fail(forbidden)
    const io = some.fold(
      () => load,
      (r) => IO.succeed(r.name),
    )
    expectTypeOf(io.run()).resolves.toEqualTypeOf<Either<Forbidden, string>>()
    expect((await io.run()).orThrow()).toBe("ada")
    const mapped = none.fold(
      () => IO.sync(() => 1),
      () => IO.async(async () => 2),
    )
    expect(await mapped.map((n) => n + 1).runOrThrow()).toBe(2)
    expect(
      (
        await none
          .fold(
            () => IO.fail(forbidden),
            (r) => IO.succeed(r.name),
          )
          .runExit()
      ).isFailure(),
    ).toBe(true)
  })

  it("runs an IO typed by its own parameters, but not one bounded by a type parameter", async () => {
    const byParams = async <E, A>(io: IOType<never, E, A>) => io.run()
    expect((await byParams(IO.succeed(1))).orThrow()).toBe(1)
    const byBound = async <T extends IOType<never, Error, number>>(io: T) =>
      // @ts-expect-error RunnableSelf<T> stays unresolved while T is a type parameter
      io.run()
    expect((await byBound(IO.succeed(2))).orThrow()).toBe(2)
  })

  it("runs a union of IOs whose errors and values differ, typed as their unions", async () => {
    const errors = none.fold(
      () => IO.fail(forbidden),
      () => IO.fail(missing),
    )
    expectTypeOf(errors.run()).resolves.toEqualTypeOf<Either<Forbidden | Missing, never>>()
    expect((await errors.run()).isLeft()).toBe(true)

    const values = some.fold(
      () => IO.succeed(0),
      (r) => IO.succeed(r.name),
    )
    expectTypeOf(values.runOrThrow()).resolves.toEqualTypeOf<string | number>()
    expect(await values.runOrThrow()).toBe("ada")

    const a: IOType<never, Forbidden, string> = IO.succeed("a")
    const b: IOType<never, Missing, number> = IO.succeed(1)
    const either = flag ? a : b
    expectTypeOf(either.runSync()).toEqualTypeOf<Either<Forbidden | Missing, string | number>>()
    expect(either.runSync().orThrow()).toBe(1)
  })

  it("still resolves on a union of two Eithers, two Options, and an Option or a Try", () => {
    const either = (v: number) => {
      if (v > 0) return Right<string, number>(v)
      return Left<Error, number>(new Error("x"))
    }
    const option = (v: number) => (v > 0 ? Option(v) : Option("s"))
    const two: Option<number> | Try<number> = flag ? Option(1) : Try(() => 1)
    expectTypeOf(
      either(1).fold(
        (l) => String(l),
        (r) => String(r),
      ),
    ).toEqualTypeOf<string>()
    expectTypeOf(
      option(1).fold(
        () => "n",
        (r) => String(r),
      ),
    ).toEqualTypeOf<string>()
    expectTypeOf(
      two.fold(
        () => 0,
        (n: number) => n,
      ),
    ).toEqualTypeOf<number>()
    expect(
      option(1).fold(
        () => "n",
        (r) => String(r),
      ),
    ).toBe("1")
  })
})

describe("fold in generic code", () => {
  it("resolves to the type parameter's own types", () => {
    const orUndefined = <T>(x: Option<T>): T | undefined =>
      x.fold(
        () => undefined,
        (v) => v,
      )
    const orEmpty = <T>(x: Option<T>): Option<T> =>
      x.fold(
        () => None<T>(),
        (v) => Some(v),
      )
    expect(orUndefined(Option(1))).toBe(1)
    expect(orEmpty(Option(2)).orThrow()).toBe(2)
  })

  it("keeps an any branch any, as before", () => {
    const loose: unknown = "x"
    const anyBranch = o.fold(
      () => loose as never as ReturnType<typeof JSON.parse>,
      (v) => v,
    )
    expectTypeOf(anyBranch).toBeAny()
  })
})

describe("fold with branches that need different services", () => {
  it("combines branches that need different services, since IO is covariant in R", () => {
    type Db = { readonly db: true }
    const query: IOType<Db, never, string> = IO.succeed("row") as unknown as IOType<Db, never, string>
    const declared: IOType<Db, Forbidden, string> = none.fold(
      () => IO.fail(forbidden),
      () => query,
    )
    expect(declared).toBeDefined()
  })
})

// #681: a handler that is async and returns a generic call, in a fold returned from an async function.
// The async function expects `void | PromiseLike<void>`, a value-or-promise union, which `NoInfer`
// didn't check like the union itself (TypeScript #65742).
describe("async handlers returned from an async function", () => {
  const rejected = new Error("rejected")
  const make = <X>(): Promise<X> => Promise.resolve(undefined as X)

  it("compiles the reported Try.fold shape, and runs it", async () => {
    const run = async (t: Try<number>): Promise<void> =>
      t.fold(
        async (error) => {
          if (error instanceof Error) return Promise.reject(error)
          await Promise.resolve()
        },
        (n) => (n > 0 ? Promise.resolve() : Promise.reject(rejected)),
      )
    await expect(run(Try(() => 1))).resolves.toBeUndefined()
    await expect(run(Try(() => -1))).rejects.toBe(rejected)
    await expect(
      run(
        Try((): number => {
          throw rejected
        }),
      ),
    ).rejects.toBe(rejected)
  })

  it("compiles the async handler in either position, on fold and on match in both key orders", async () => {
    const second = async (opt: Option<number>): Promise<void> =>
      opt.fold(
        () => Promise.resolve(),
        async () => Promise.reject(rejected),
      )
    const either = async (e: Either<string, number>): Promise<void> =>
      e.fold(
        async () => Promise.reject(rejected),
        () => Promise.resolve(),
      )
    const matchNoneFirst = async (opt: Option<number>): Promise<void> =>
      opt.match({ None: async () => Promise.reject(rejected), Some: () => Promise.resolve() })
    const matchSomeFirst = async (opt: Option<number>): Promise<void> =>
      opt.match({ Some: () => Promise.resolve(), None: async () => Promise.reject(rejected) })
    const tryMatch = async (t: Try<number>): Promise<void> =>
      t.match({ Failure: async (e) => Promise.reject(e), Success: () => Promise.resolve() })

    await expect(second(Option(1))).rejects.toBe(rejected)
    await expect(either(Left("x"))).rejects.toBe(rejected)
    await expect(matchNoneFirst(None())).rejects.toBe(rejected)
    await expect(matchSomeFirst(Some(1))).resolves.toBeUndefined()
    await expect(tryMatch(Try(() => 1))).resolves.toBeUndefined()
  })

  it("compiles any generic call in the async handler, not only Promise.reject", async () => {
    const run = async (opt: Option<number>): Promise<void> =>
      opt.fold(
        async () => make(),
        () => Promise.resolve(),
      )
    await expect(run(None())).resolves.toBeUndefined()
  })

  it("keeps sibling typing and declared targets", () => {
    const fromNone = o.fold(
      () => Left<string, number>("x"),
      (v) => Right(v),
    )
    expect(fromNone.mapLeft((l) => l.length).isRight()).toBe(true)
    const declared: Either<string, number> = o.fold(
      () => Left("x"),
      (v) => Right(v),
    )
    expect(declared.isRight()).toBe(true)
  })
})

// In `match`, a handler passes its type to its siblings only when it takes no parameter or types its
// parameter. Key order doesn't help, unlike handler order in `fold`.
describe("sibling typing in match", () => {
  const ei: Either<Error, number> = Either.right(1)

  it("doesn't pass the type from a handler with an untyped parameter", () => {
    const stored = ei.match({ Left: (e) => Left<string, number>(e.message), Right: (v) => Right(v) })
    // @ts-expect-error Right(v) took an unknown left, so the stored result is wider than Either<string, number>
    const later: Either<string, number> = stored
    expect(later.isRight()).toBe(true)
  })

  it("passes it when the annotated handler types its parameter", () => {
    const matched = ei.match({ Left: (e: Error) => Left<string, number>(e.message), Right: (v) => Right(v) })
    const later: Either<string, number> = matched
    expect(later.isRight()).toBe(true)
  })

  it("passes it with both handlers annotated, or a type argument", () => {
    const both = ei.match({ Left: (e) => Left<string, number>(e.message), Right: (v) => Right<string, number>(v) })
    const typed = ei.match<Either<string, number>>({ Left: (e) => Left(e.message), Right: (v) => Right(v) })
    const later: Either<string, number>[] = [both, typed]
    expect(later.every((x) => x.isRight())).toBe(true)
  })

  it("on Option, annotating the no-parameter None passes the type, in either key order", () => {
    const opt: Option<number> = Option(1)
    const noneFirst = opt.match({ None: () => Left<string, number>("none"), Some: (v) => Right(v) })
    const noneLast = opt.match({ Some: (v) => Right(v), None: () => Left<string, number>("none") })
    const typed = opt.match<Either<string, number>>({ Some: (v) => Right(v), None: () => Left("none") })
    const later: Either<string, number>[] = [noneFirst, noneLast, typed]
    expect(later.every((x) => x.isRight())).toBe(true)
  })

  it("keeps fold's rule: an annotated first handler passes its type", () => {
    const folded = ei.fold(
      (e) => Left<string, number>(e.message),
      (v) => Right(v),
    )
    const later: Either<string, number> = folded
    expect(later.isRight()).toBe(true)
  })
})
