/**
 * A bare `None()` is an `Option<never>`, so it takes the type of whatever it stands beside. As
 * `Option<unknown>` it turned `ok ? Some(1) : None()` into an Option of nothing in particular.
 */
import { describe, expect, expectTypeOf, it } from "vitest"

import { List, None, Option, Ref, Some } from "@/index"

describe("a bare None()", () => {
  it("is an Option<never>", () => {
    expectTypeOf(None()).toEqualTypeOf<Option<never>>()
    expectTypeOf(Option.none()).toEqualTypeOf<Option<never>>()
    expectTypeOf(None<number>()).toEqualTypeOf<Option<number>>()
  })

  it("takes its type from the Some beside it", () => {
    const positive = (n: number) => (n > 0 ? Some(n) : None())
    const early = (n: number) => {
      if (n > 0) return Some(n)
      return Option.none()
    }
    for (const f of [positive, early]) {
      const doubled: number = f(2)
        .map((n) => n * 2)
        .getOrElse(() => 0)
      expect(doubled).toBe(4)
      expect(f(-1).getOrElse(() => 0)).toBe(0)
    }
    expectTypeOf(positive(1).getOrElse(() => 0)).toEqualTypeOf<number>()
    expectTypeOf(early(1).getOrElse(() => 0)).toEqualTypeOf<number>()
  })

  it("fits where an Option of any type is wanted, and its methods widen", () => {
    const none = None()
    const wanted: Option<number> = none
    expect(wanted.isNone()).toBe(true)
    expectTypeOf(none.getOrElse(() => 1)).toEqualTypeOf<number>()
    expect(none.orElse(() => Some(1)).contains(1)).toBe(true)
  })

  it("needs its type in a place that later takes a Some", () => {
    const state = Ref(None<number>())
    state.set(Some(1))
    expect(state.get().contains(1)).toBe(true)
    // @ts-expect-error Some(1) isn't an Option<never>
    Ref(None()).set(Some(1))
    const last = List([1, 2]).foldLeft(None<number>())((_, n) => Some(n))
    expect(last.contains(2)).toBe(true)
    // @ts-expect-error Some(n) isn't an Option<never>
    List([1, 2]).foldLeft(None())((_, n) => Some(n))
  })
})
