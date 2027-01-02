import { describe, expect, it, vi } from "vitest"

import { Try } from "@/try"

describe("Try", () => {
  describe("Try.of()", () => {
    it("should wrap a successful operation", () => {
      const myTry = Try(() => 1 + 1)
      expect(myTry.isSuccess()).toBe(true)
      expect(myTry.isFailure()).toBe(false)
    })

    it("should wrap a failed operation", () => {
      const myTry = Try(() => {
        throw new Error("Something went wrong")
      })
      expect(myTry.isSuccess()).toBe(false)
      expect(myTry.isFailure()).toBe(true)
    })
  })

  describe("getOrElse()", () => {
    it("should return the value on success", () => {
      const myTry = Try(() => 1 + 1)
      expect(myTry.getOrElse(() => 0)).toBe(2)
    })

    it("should return the default value on failure", () => {
      const myTry = Try<number>(() => {
        throw new Error("Something went wrong")
      })
      expect(myTry.getOrElse(() => 0)).toBe(0)
    })
  })

  describe("orElse()", () => {
    it("should return itself if successful", () => {
      const myTry = Try(() => 1 + 1)
      const alternative = Try(() => 2 + 2)
      expect(myTry.orElse(() => alternative).getOrElse(() => 0)).toBe(2)
    })

    it("should return the alternative if failed", () => {
      const myTry = Try<number>(() => {
        throw new Error("Something went wrong")
      })
      const alternative = Try(() => 2 + 2)
      expect(myTry.orElse(() => alternative).getOrElse(() => 0)).toBe(4)
    })
  })

  describe("toEither()", () => {
    it("should convert to Right on success", () => {
      const myTry = Try(() => 1 + 1)
      const either = myTry.toEither("error")
      expect(either.isRight()).toBe(true)
      expect(either.value).toBe(2)
    })

    it("should convert to Left with the eager value on failure", () => {
      const myTry = Try<number>(() => {
        throw new Error("yaml: bad colon")
      })
      const either = myTry.toEither("parse error")
      expect(either.isLeft()).toBe(true)
      expect(either.value).toBe("parse error")
    })

    it("should convert to Left using the builder on failure", () => {
      const myTry = Try<number>(() => {
        throw new Error("yaml: bad colon")
      })
      const either = myTry.toEither((e) => `parse error: ${e.message}`)
      expect(either.isLeft()).toBe(true)
      expect(either.value).toBe("parse error: yaml: bad colon")
    })

    it("should not invoke the builder on success", () => {
      const calls: Error[] = []
      const myTry = Try(() => 42)
      const either = myTry.toEither((e) => {
        calls.push(e)
        return "unreachable"
      })
      expect(either.isRight()).toBe(true)
      expect(calls).toEqual([])
    })
  })

  describe("get()", () => {
    it("should return the value on success", () => {
      const myTry = Try(() => 1 + 1)
      expect(myTry.orThrow()).toBe(2)
    })

    it("should throw the error on failure", () => {
      const errorMessage = "Something went wrong"
      const myTry = Try(() => {
        throw new Error(errorMessage)
      })
      expect(() => myTry.orThrow()).toThrow(errorMessage)
    })
  })

  describe("orThrow()", () => {
    it("should return the value on success", () => {
      const myTry = Try(() => 1 + 1)
      expect(myTry.orThrow(new Error("New Error"))).toBe(2)
    })

    it("should throw the error on failure", () => {
      const errorMessage = "New Error"
      const myTry = Try(() => {
        throw new Error(errorMessage)
      })
      expect(() => myTry.orThrow(new Error(errorMessage))).toThrow(errorMessage)
    })
  })

  describe("expect()", () => {
    it("returns the value on Success without calling the handler", () => {
      let called = false
      const handler = (_e: Error): never => {
        called = true
        throw new Error("should not be called")
      }
      const myTry = Try(() => 42)
      expect(myTry.expect(handler)).toBe(42)
      expect(called).toBe(false)
    })

    it("calls the handler with the underlying Error on Failure", () => {
      const myTry = Try<number>(() => {
        throw new Error("yaml parse failed: unexpected indent")
      })
      const handler = (e: Error): never => {
        throw new Error(`scope error: ${e.message}`)
      }
      expect(() => myTry.expect(handler)).toThrow("scope error: yaml parse failed: unexpected indent")
    })
  })

  describe("Try.success()", () => {
    it("should create a Success directly", () => {
      const result = Try.success(42)
      expect(result.isSuccess()).toBe(true)
      expect(result.getOrElse(() => 0)).toBe(42)
    })

    it("should preserve the type parameter", () => {
      const result = Try.success<string>("hello")
      expect(result.getOrElse(() => "default")).toBe("hello")
    })
  })

  describe("Try.failure()", () => {
    it("should create a Failure from an Error", () => {
      const result = Try.failure<number>(new Error("boom"))
      expect(result.isFailure()).toBe(true)
      expect(result.getOrElse(() => 0)).toBe(0)
    })

    it("should create a Failure from a string", () => {
      const result = Try.failure<number>("boom")
      expect(result.isFailure()).toBe(true)
      if (result.isFailure()) {
        expect(result.error.message).toBe("boom")
      }
    })

    it("should allow typed Failure without throw workaround", () => {
      const result: Try<string> = Try.failure("something went wrong")
      expect(result.isFailure()).toBe(true)
      expect(result.getOrElse(() => "fallback")).toBe("fallback")
    })
  })

  describe("Try.fromPromise()", () => {
    it("should create Success from resolved promise", async () => {
      const result = await Try.fromPromise(Promise.resolve(42))
      expect(result.isSuccess()).toBe(true)
      expect(result.getOrElse(() => 0)).toBe(42)
    })

    it("should create Failure from rejected promise", async () => {
      const result = await Try.fromPromise<number>(Promise.reject(new Error("async error")))
      expect(result.isFailure()).toBe(true)
      expect(result.getOrElse(() => 0)).toBe(0)
    })

    it("should wrap non-Error rejections", async () => {
      const result = await Try.fromPromise<number>(Promise.reject("string error"))
      expect(result.isFailure()).toBe(true)
      if (result.isFailure()) {
        expect(result.error.message).toBe("string error")
      }
    })
  })

  describe("toArray", () => {
    it("Success.toArray() returns [value]", () => {
      expect(Try.success(42).toArray()).toEqual([42])
    })
    it("Failure.toArray() returns []", () => {
      expect(Try.failure<number>("boom").toArray()).toEqual([])
    })
  })

  describe("Try.async()", () => {
    it("defers thunk invocation until called", () => {
      let started = 0
      const _wrapped = Try.async(() => {
        started++
        return Promise.resolve(42)
      })
      // Thunk is invoked synchronously inside async() to obtain the Promise.
      // The deferral is vs `Try.fromPromise(thunk())` where the caller computed
      // the promise before. The win is composability — `Try.async` is a thunk
      // you can pass around without firing the work.
      expect(started).toBe(1)
      void _wrapped
    })

    it("returns Success on resolved promise", async () => {
      const result = await Try.async(() => Promise.resolve(99))
      expect(result.isSuccess()).toBe(true)
      expect(result.getOrElse(() => 0)).toBe(99)
    })

    it("returns Failure on rejected promise", async () => {
      const result = await Try.async<number>(() => Promise.reject(new Error("async boom")))
      expect(result.isFailure()).toBe(true)
      if (result.isFailure()) {
        expect(result.error.message).toBe("async boom")
      }
    })

    it("returns Failure when the thunk itself throws synchronously", async () => {
      const result = await Try.async<number>(() => {
        throw new Error("sync throw before await")
      })
      expect(result.isFailure()).toBe(true)
      if (result.isFailure()) {
        expect(result.error.message).toBe("sync throw before await")
      }
    })

    it("wraps non-Error rejections", async () => {
      const result = await Try.async<number>(() => Promise.reject("string reject"))
      expect(result.isFailure()).toBe(true)
      if (result.isFailure()) {
        expect(result.error.message).toBe("string reject")
      }
    })
  })

  describe("recover()", () => {
    it("should not change a Success", () => {
      const result = Try.success(42).recover(() => 0)
      expect(result.getOrElse(() => -1)).toBe(42)
    })

    it("should recover a Failure with a value", () => {
      const result = Try.failure<number>("boom").recover((err) => err.message.length)
      expect(result.isSuccess()).toBe(true)
      expect(result.getOrElse(() => -1)).toBe(4)
    })

    it("should produce Failure if recovery function throws", () => {
      const result = Try.failure<number>("boom").recover(() => {
        throw new Error("recovery failed")
      })
      expect(result.isFailure()).toBe(true)
    })
  })

  describe("recoverWith()", () => {
    it("should not change a Success", () => {
      const result = Try.success(42).recoverWith(() => Try.success(0))
      expect(result.getOrElse(() => -1)).toBe(42)
    })

    it("should recover a Failure with another Try", () => {
      const result = Try.failure<number>("boom").recoverWith(() => Try.success(99))
      expect(result.isSuccess()).toBe(true)
      expect(result.getOrElse(() => -1)).toBe(99)
    })

    it("should allow recovery to Failure", () => {
      const result = Try.failure<number>("boom").recoverWith(() => Try.failure("still broken"))
      expect(result.isFailure()).toBe(true)
    })

    it("should catch exceptions in recovery function", () => {
      const result = Try.failure<number>("boom").recoverWith(() => {
        throw new Error("recovery exploded")
      })
      expect(result.isFailure()).toBe(true)
      if (result.isFailure()) {
        expect(result.error.message).toBe("recovery exploded")
      }
    })
  })

  describe("filterOrElse()", () => {
    it("keeps a Success when the predicate passes", () => {
      const result = Try.success(42).filterOrElse(
        (v) => v > 0,
        () => new Error("non-positive"),
      )
      expect(result.isSuccess()).toBe(true)
      expect(result.getOrElse(() => -1)).toBe(42)
    })

    it("becomes a Failure carrying the constructed Error when the predicate fails", () => {
      const result = Try.success(0).filterOrElse(
        (v) => v > 0,
        (v) => new Error(`non-positive: ${v}`),
      )
      expect(result.isFailure()).toBe(true)
      if (result.isFailure()) {
        expect(result.error.message).toBe("non-positive: 0")
      }
    })

    it("leaves a Failure unchanged and does not evaluate the predicate", () => {
      const original = new Error("boom")
      const predicate = (_v: number) => {
        throw new Error("predicate should not run")
      }
      const result = Try.failure<number>(original).filterOrElse(predicate, () => new Error("never"))
      expect(result.isFailure()).toBe(true)
      if (result.isFailure()) {
        expect(result.error).toBe(original)
      }
    })

    it("produces a Failure when the predicate itself throws", () => {
      const result = Try.success(42).filterOrElse(
        () => {
          throw new Error("predicate exploded")
        },
        () => new Error("unsatisfied"),
      )
      expect(result.isFailure()).toBe(true)
      if (result.isFailure()) {
        expect(result.error.message).toBe("predicate exploded")
      }
    })
  })

  describe("foldAsync", () => {
    it("awaits an async onSuccess", async () => {
      const t = Try(() => 21)
      const result = await t.foldAsync(
        (_e) => 0,
        async (v) => v * 2,
      )
      expect(result).toBe(42)
    })

    it("awaits an async onFailure", async () => {
      const t = Try<number>(() => {
        throw new Error("nope")
      })
      const result = await t.foldAsync(
        async (e) => e.message,
        (_v) => "ok",
      )
      expect(result).toBe("nope")
    })
  })

  describe("Try.sequence", () => {
    it("returns Success with array when all elements are Success", () => {
      const result = Try.sequence([Try.success(1), Try.success(2), Try.success(3)])
      expect(result.isSuccess()).toBe(true)
      expect(
        result.fold(
          () => [] as number[],
          (vs) => vs,
        ),
      ).toEqual([1, 2, 3])
    })

    it("returns first Failure with original error", () => {
      const err = new Error("boom")
      const result = Try.sequence<number>([Try.success(1), Try.failure(err), Try.success(3)])
      expect(result.isFailure()).toBe(true)
      expect(result.error).toBe(err)
    })

    it("returns Success with empty array for empty input", () => {
      const result = Try.sequence<number>([])
      expect(result.isSuccess()).toBe(true)
      expect(
        result.fold(
          () => [] as number[],
          (vs) => vs,
        ),
      ).toEqual([])
    })
  })

  describe("Try.traverse", () => {
    it("maps and sequences when all results are Success", () => {
      const result = Try.traverse([1, 2, 3], (x) => Try.success(x * 2))
      expect(result.isSuccess()).toBe(true)
      expect(
        result.fold(
          () => [] as number[],
          (vs) => vs,
        ),
      ).toEqual([2, 4, 6])
    })

    it("short-circuits on first Failure", () => {
      const calls: number[] = []
      const err = new Error("stop at 2")
      const result = Try.traverse([1, 2, 3, 4], (x) => {
        calls.push(x)
        return x === 2 ? Try.failure<number>(err) : Try.success(x * 2)
      })
      expect(result.isFailure()).toBe(true)
      expect(result.error).toBe(err)
      expect(calls).toEqual([1, 2])
    })

    it("captures synchronous throws from f as Failure", () => {
      const result = Try.traverse([1, 2, 3], (x) => {
        if (x === 2) throw new Error("thrown")
        return Try.success(x * 2)
      })
      expect(result.isFailure()).toBe(true)
      expect(result.error?.message).toBe("thrown")
    })

    it("passes the index to the mapping function", () => {
      const indices: number[] = []
      Try.traverse(["a", "b", "c"], (_v, i) => {
        indices.push(i)
        return Try.success(i)
      })
      expect(indices).toEqual([0, 1, 2])
    })
  })

  describe("tap, tapError and mapError", () => {
    const boom = new Error("boom")
    const success = Try(() => 1)
    const failure = Try<number>(() => {
      throw boom
    })

    it("tap runs on a Success only, and returns the same Try", () => {
      const f = vi.fn()
      expect(success.tap(f)).toBe(success)
      expect(failure.tap(f)).toBe(failure)
      expect(f.mock.calls).toEqual([[1]])
    })

    it("tapError runs on a Failure only, and returns the same Try", () => {
      const f = vi.fn()
      expect(success.tapError(f)).toBe(success)
      expect(failure.tapError(f)).toBe(failure)
      expect(f.mock.calls).toEqual([[boom]])
    })

    it("mapError replaces the error of a Failure only", () => {
      const f = vi.fn((e: Error) => new Error(`load: ${e.message}`, { cause: e }))
      expect(success.mapError(f)).toBe(success)
      const mapped = failure.mapError(f)
      expect(mapped.error?.message).toBe("load: boom")
      expect(mapped.error?.cause).toBe(boom)
      expect(f).toHaveBeenCalledTimes(1)
    })

    it("turn a throw in the callback into a Failure", () => {
      const other = new Error("other")
      const fail = () => {
        throw other
      }
      expect(success.tap(fail).error).toBe(other)
      expect(failure.tapError(fail).error).toBe(other)
      expect(failure.mapError(fail).error).toBe(other)
      const text = success.tap(() => {
        throw "text"
      }).error
      expect(text).toBeInstanceOf(Error)
      expect(text?.message).toBe("text")
    })

    it("cleans up after a failure, then throws the original error", () => {
      const cleanup = vi.fn()
      expect(() => failure.tapError(cleanup).orThrow()).toThrow(boom)
      expect(cleanup).toHaveBeenCalledTimes(1)
    })
  })
})
