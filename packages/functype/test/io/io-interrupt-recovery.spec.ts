import { describe, expect, it } from "vitest"

import { InterruptedError, IO } from "@/io"

/**
 * Interruption is control flow, not a domain failure: it must survive every recovery
 * combinator. Before the fix, `.recover()` absorbed it on both interpreters (and
 * `.recoverWith()` / `.fold()` absorbed it on the sync one), so a cancelled effect
 * silently resolved with the fallback.
 *
 * Each recovery case is paired with failure/success regressions, so the guard can't be
 * "fixed" by simply making recovery stop working.
 */
describe("interruption is not recoverable", () => {
  describe("async interpreter", () => {
    it("recover passes interruption through", async () => {
      const exit = await IO.interrupt().recover(42).runExit()

      expect(exit.isSuccess()).toBe(false)
      expect(exit.isInterrupted()).toBe(true)
    })

    it("recoverWith passes interruption through", async () => {
      const exit = await IO.interrupt()
        .recoverWith(() => IO.succeed(42))
        .runExit()

      expect(exit.isInterrupted()).toBe(true)
    })

    it("fold passes interruption through", async () => {
      const exit = await IO.interrupt()
        .fold(
          () => "recovered",
          () => "ok",
        )
        .runExit()

      expect(exit.isInterrupted()).toBe(true)
    })

    it("timeoutTo passes interruption through", async () => {
      const exit = await IO.interrupt().timeoutTo(1_000, "fallback").runExit()

      expect(exit.isInterrupted()).toBe(true)
    })

    it("mapError passes interruption through unmapped", async () => {
      const exit = await IO.interrupt()
        .mapError(() => new Error("mapped"))
        .runExit()

      expect(exit.isInterrupted()).toBe(true)
    })

    // In 2.0 `run()` rejects on an interruption rather than returning it in the Left (#276 §3).
    it("surfaces interruption as a rejection with InterruptedError from run()", async () => {
      await expect(IO.interrupt().recover(42).run()).rejects.toBeInstanceOf(InterruptedError)
    })

    // Regressions: recovery must still work for the cases it is *for*.
    it("still recovers a genuine failure", async () => {
      const exit = await IO.fail(new Error("boom")).recover(42).runExit()

      expect(exit.isSuccess()).toBe(true)
      expect(exit.orThrow()).toBe(42)
    })

    it("still passes a success through untouched", async () => {
      const exit = await IO.succeed(1).recover(42).runExit()

      expect(exit.orThrow()).toBe(1)
    })

    it("still handles a defect with catchDefect", async () => {
      const exit = await IO.sync(() => {
        throw new Error("defect")
      })
        .catchDefect(() => IO.succeed(42))
        .runExit()

      expect(exit.orThrow()).toBe(42)
    })
  })

  // In 2.0 `runSync()` throws an interruption rather than returning it in the Left (#276 §3).
  describe("sync interpreter", () => {
    it("recover passes interruption through", () => {
      expect(() => IO.interrupt().recover(42).runSync()).toThrow(InterruptedError)
    })

    it("recoverWith passes interruption through", () => {
      expect(() =>
        IO.interrupt()
          .recoverWith(() => IO.succeed(42))
          .runSync(),
      ).toThrow(InterruptedError)
    })

    it("fold passes interruption through", () => {
      expect(() =>
        IO.interrupt()
          .fold(
            () => "recovered",
            () => "ok",
          )
          .runSync(),
      ).toThrow(InterruptedError)
    })

    // `mapError` doesn't convert interruption into a *success*, so it reads as harmless —
    // but it rewrites `InterruptedError` into a domain error of the caller's choosing,
    // which is just as lossy: downstream `instanceof InterruptedError` checks stop
    // matching, and the async interpreter disagrees with the sync one about the outcome.
    it("mapError passes interruption through unmapped", () => {
      expect(() =>
        IO.interrupt()
          .mapError(() => new Error("mapped"))
          .runSync(),
      ).toThrow(InterruptedError)
    })

    // Regressions.
    it("still maps a genuine failure", () => {
      const result = IO.fail(new Error("boom"))
        .mapError(() => new Error("mapped"))
        .runSync()

      expect(result.isLeft()).toBe(true)
      expect(result.isLeft() && (result.value as Error).message).toBe("mapped")
    })

    it("still recovers a genuine failure", () => {
      const result = IO.fail(new Error("boom")).recover(42).runSync()

      expect(result.isRight()).toBe(true)
      expect(result.isRight() && result.value).toBe(42)
    })

    it("still passes a success through untouched", () => {
      const result = IO.succeed(1).recover(42).runSync()

      expect(result.isRight() && result.value).toBe(1)
    })

    it("still handles a defect with catchDefect", () => {
      const result = IO.sync(() => {
        throw new Error("defect")
      })
        .catchDefect(() => IO.succeed(42))
        .runSync()

      expect(result.isRight() && result.value).toBe(42)
    })
  })

  // Interruption must not be swallowed by a recovery boundary nested anywhere in the
  // chain — this is the shape that matters once external cancellation lands (#242).
  it("survives recovery nested mid-chain", async () => {
    const exit = await IO.succeed(1)
      .flatMap(() => IO.interrupt())
      .recover(99)
      .map((n) => n)
      .runExit()

    expect(exit.isInterrupted()).toBe(true)
  })
})
