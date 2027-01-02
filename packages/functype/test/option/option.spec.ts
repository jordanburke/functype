import { beforeEach, describe, expect, it, vi } from "vitest"

import { None, Option } from "@/option"

describe("Option", () => {
  beforeEach(async () => {
    // Nothing
  })

  const something: Option<string> = Option<string>("hello")
  const nothing: Option<string> = Option<string>(undefined)

  it("parse valid number", () => {
    expect(something.getOrElse(() => "world")).toBe("hello")
  })

  it("map on Some", () => {
    //#region option-map-example
    const option = Option("hello")
    const length = option.map((s) => s.length)
    expect(length.getOrElse(() => 0)).toBe(5)
    //#endregion option-map-example

    expect(something.map((s) => s.length).getOrElse(() => 0)).toBe(5)
  })

  it("parse invalid number", () => {
    expect(nothing.getOrElse(() => "world")).toBe("world")
  })

  it("map on None", () => {
    expect(nothing.map(() => 10)).toEqual(None())
  })

  it("filter on Some with predicate returning true", () => {
    //#region option-filter-example
    const option = Option("hello")
    const filtered = option.filter((s) => s.length > 3)
    expect(filtered.getOrElse(() => "")).toBe("hello")
    //#endregion option-filter-example

    expect(something.filter((s) => s.length === 5).getOrElse(() => "nope")).toBe("hello")
  })

  it("filter on Some with predicate returning false", () => {
    expect(something.filter((s) => s.length === 4)).toEqual(None())
  })

  it("filter on None", () => {
    expect(nothing.filter(() => true)).toEqual(None())
  })

  describe("getOrThrow", () => {
    it("should return the value when Option is Some", () => {
      const error = new Error("Should not throw")
      expect(something.orThrow(error)).toBe("hello")
    })

    it("should throw the provided error when Option is None", () => {
      const error = new Error("Custom error message")
      expect(() => nothing.orThrow(error)).toThrow("Custom error message")
    })

    it("should preserve the error instance when throwing", () => {
      const customError = new Error("Custom error")
      try {
        nothing.orThrow(customError)
        expect.fail("Should have thrown")
      } catch (e) {
        expect(e).toBe(customError) // Ensure it's the exact same error instance
      }
    })

    it("should work with different error types", () => {
      class CustomError extends Error {
        constructor() {
          super("Custom error type")
          this.name = "CustomError"
        }
      }

      const customError = new CustomError()
      expect(() => nothing.orThrow(customError)).toThrow("Custom error type")
    })
  })

  describe("expect", () => {
    it("returns the value on Some without calling the handler", () => {
      let called = false
      const handler = (): never => {
        called = true
        throw new Error("should not be called")
      }
      expect(something.expect(handler)).toBe("hello")
      expect(called).toBe(false)
    })

    it("calls the never-returning handler on None", () => {
      const handler = (): never => {
        throw new Error("missing required value")
      }
      expect(() => nothing.expect(handler)).toThrow("missing required value")
    })
  })

  describe("flatMapAsync", () => {
    it("should handle Some with async function", async () => {
      const asyncFunction = async (value: string) => {
        return Option(`${value} world`)
      }

      const result = await something.flatMapAsync(asyncFunction)
      expect(result.getOrElse(() => "default")).toBe("hello world")
    })

    it("should handle None with async function", async () => {
      const asyncFunction = async (value: string) => {
        return Option(`${value} world`)
      }

      const result = await nothing.flatMapAsync(asyncFunction)
      expect(result).toEqual(None())
    })

    it("should handle Some with async function returning None", async () => {
      const asyncFunction = async (_value: string) => {
        return None<string>()
      }

      const result = await something.flatMapAsync(asyncFunction)
      expect(result).toEqual(None())
    })

    it("should handle delayed async function", async () => {
      const delayedAsyncFunction = async (value: string) => {
        return new Promise<Option<string>>((resolve) => setTimeout(() => resolve(Option(`${value} delayed`)), 100))
      }

      const result = await something.flatMapAsync(delayedAsyncFunction)
      expect(result.getOrElse(() => "default")).toBe("hello delayed")
    })

    it("should preserve the original state when using None", async () => {
      const asyncFunction = async (_value: string) => {
        return Option("should not be used")
      }

      const result = await nothing.flatMapAsync(asyncFunction)
      expect(result).toEqual(None())
    })
  })

  describe("fold", () => {
    it("should handle Some case", () => {
      const result = something.fold(
        () => "none case",
        (value) => `some case: ${value}`,
      )
      expect(result).toBe("some case: hello")
    })

    it("should handle None case", () => {
      const result = nothing.fold(
        () => "none case",
        (value) => `some case: ${value}`,
      )
      expect(result).toBe("none case")
    })

    it("should handle different return types", () => {
      const result = something.fold(
        () => 0,
        (value) => value.length,
      )
      expect(result).toBe(5)
    })

    it("should not execute Some handler for None", () => {
      const someHandler = vi.fn()
      Option.none()
      nothing.fold(() => "none", someHandler)
      expect(someHandler).not.toHaveBeenCalled()
    })

    it("should not execute None handler for Some", () => {
      const noneHandler = vi.fn()
      something.fold(noneHandler, (value) => value)
      expect(noneHandler).not.toHaveBeenCalled()
    })
  })

  describe("orNull", () => {
    it("should return value for Some", () => {
      expect(something.orNull()).toBe("hello")
    })

    it("should return null for None", () => {
      expect(nothing.orNull()).toBeNull()
    })

    it("should handle Option with number", () => {
      const numOption = Option(42)
      expect(numOption.orNull()).toBe(42)
    })

    it("should handle Option with object", () => {
      const obj = { test: "value" }
      const objOption = Option(obj)
      expect(objOption.orNull()).toBe(obj)
    })

    it("should handle Option created from null", () => {
      const nullOption = Option(null)
      expect(nullOption.orNull()).toBeNull()
    })

    it("should handle Option created from undefined", () => {
      const undefinedOption = Option(undefined)
      expect(undefinedOption.orNull()).toBeNull()
    })
  })

  describe("orUndefined", () => {
    it("should return value for Some", () => {
      expect(something.orUndefined()).toBe("hello")
    })

    it("should return undefined for None", () => {
      expect(nothing.orUndefined()).toBeUndefined()
    })

    it("should handle Option with number", () => {
      const numOption = Option(42)
      expect(numOption.orUndefined()).toBe(42)
    })

    it("should handle Option with object", () => {
      const obj = { test: "value" }
      const objOption = Option(obj)
      expect(objOption.orUndefined()).toBe(obj)
    })

    it("should handle Option created from null", () => {
      const nullOption = Option(null)
      expect(nullOption.orUndefined()).toBeUndefined()
    })

    it("should handle Option created from undefined", () => {
      const undefinedOption = Option(undefined)
      expect(undefinedOption.orUndefined()).toBeUndefined()
    })
  })

  describe("Option creation and chaining", () => {
    it("should chain fold and orNull correctly", () => {
      const result = something
        .map((s) => s.toUpperCase())
        .fold(
          () => Option<string>(null),
          (value) => Option(value),
        )
        .orNull()

      expect(result).toBe("HELLO")
    })

    it("should chain fold and orNull with None", () => {
      const result = nothing
        .map((s) => s.toUpperCase())
        .fold(
          () => Option<string>(null),
          (value) => Option(value),
        )
        .orNull()

      expect(result).toBeNull()
    })
  })

  describe("fold with type transformations", () => {
    interface User {
      name: string
      age: number
    }

    it("should transform types correctly", () => {
      const userOption = Option<User>({ name: "John", age: 30 })

      const result = userOption.fold(
        () => "No user",
        (user) => `${user.name} is ${user.age}`,
      )

      expect(result).toBe("John is 30")
    })

    it("should handle complex transformations with explicit typing", () => {
      const stringOption = Option("test")

      type SuccessResult = {
        exists: true
        value: string
      }

      type FailureResult = {
        exists: false
        value: null
      }

      type Result = SuccessResult | FailureResult

      const result = stringOption.fold<Result>(
        (): FailureResult => ({ exists: false, value: null }),
        (value): SuccessResult => ({ exists: true, value }),
      )

      expect(result).toEqual({ exists: true, value: "test" })
    })
  })

  describe("isSome and isNone", () => {
    it("isSome should return true for Some", () => {
      expect(something.isSome()).toBe(true)
    })

    it("isSome should return false for None", () => {
      expect(nothing.isSome()).toBe(false)
    })

    it("isNone should return false for Some", () => {
      expect(something.isNone()).toBe(false)
    })

    it("isNone should return true for None", () => {
      expect(nothing.isNone()).toBe(true)
    })
  })

  describe("foldAsync", () => {
    it("awaits an async onSome", async () => {
      const some = Option(5)
      const result = await some.foldAsync(
        () => 0,
        async (v) => v * 2,
      )
      expect(result).toBe(10)
    })

    it("awaits an async onNone", async () => {
      const none = Option<number>(null)
      const result = await none.foldAsync(
        async () => -1,
        (v) => v,
      )
      expect(result).toBe(-1)
    })
  })

  describe("Option.sequence", () => {
    it("returns Some with array when all elements are Some", () => {
      const result = Option.sequence([Option(1), Option(2), Option(3)])
      expect(result.isSome()).toBe(true)
      expect(result.value).toEqual([1, 2, 3])
    })

    it("returns None when any element is None", () => {
      const result = Option.sequence([Option(1), Option<number>(null), Option(3)])
      expect(result.isNone()).toBe(true)
    })

    it("returns Some with empty array for empty input", () => {
      const result = Option.sequence<number>([])
      expect(result.isSome()).toBe(true)
      expect(result.value).toEqual([])
    })
  })

  describe("Option.traverse", () => {
    it("maps and sequences when all results are Some", () => {
      const result = Option.traverse([1, 2, 3], (x) => Option(x * 2))
      expect(result.isSome()).toBe(true)
      expect(result.value).toEqual([2, 4, 6])
    })

    it("short-circuits on first None", () => {
      const calls: number[] = []
      const result = Option.traverse([1, 2, 3, 4], (x) => {
        calls.push(x)
        return x === 2 ? Option<number>(null) : Option(x * 2)
      })
      expect(result.isNone()).toBe(true)
      expect(calls).toEqual([1, 2])
    })

    it("passes the index to the mapping function", () => {
      const indices: number[] = []
      Option.traverse(["a", "b", "c"], (_v, i) => {
        indices.push(i)
        return Option(i)
      })
      expect(indices).toEqual([0, 1, 2])
    })
  })

  describe("toArray", () => {
    it("Some.toArray() returns [value]", () => {
      expect(Option(42).toArray()).toEqual([42])
    })
    it("None.toArray() returns []", () => {
      expect(None<number>().toArray()).toEqual([])
    })
  })

  describe("toEither", () => {
    it("Some.toEither(value) returns Right", () => {
      const result = Option(42).toEither("error")
      expect(result.isRight()).toBe(true)
      expect(result.orThrow()).toBe(42)
    })

    it("None.toEither(value) returns Left with the eager value", () => {
      const result = None<number>().toEither("missing")
      expect(result.isLeft()).toBe(true)
      expect(
        result.fold(
          (l) => l,
          (r) => `right:${r}`,
        ),
      ).toBe("missing")
    })

    it("Some.toEither(builder) returns Right without invoking the builder", () => {
      let invoked = 0
      const result = Option(42).toEither(() => {
        invoked++
        return "error"
      })
      expect(result.isRight()).toBe(true)
      expect(invoked).toBe(0)
    })

    it("None.toEither(builder) invokes the builder lazily and uses its result", () => {
      let invoked = 0
      const result = None<number>().toEither(() => {
        invoked++
        return { _tag: "Missing", at: Date.now() }
      })
      expect(result.isLeft()).toBe(true)
      expect(invoked).toBe(1)
      const left = result.fold(
        (l) => l,
        () => null,
      ) as { _tag: string }
      expect(left._tag).toBe("Missing")
    })
  })

  describe("tap", () => {
    it("runs on a Some only, and returns the same Option", () => {
      const f = vi.fn()
      expect(something.tap(f)).toBe(something)
      expect(nothing.tap(f)).toBe(nothing)
      expect(f.mock.calls).toEqual([["hello"]])
    })

    it("lets a throw escape, as Either.tap does", () => {
      expect(() =>
        something.tap(() => {
          throw new Error("boom")
        }),
      ).toThrow("boom")
    })
  })
})
