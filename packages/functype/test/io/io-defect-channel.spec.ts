import { describe, expect, expectTypeOf, it } from "vitest"

import type { IO as IOType } from "@/io"
import { Exit, InterruptedError, IO } from "@/io"

/**
 * `Exit.Die` separates a *defect* — a value in the error channel that the declared `E`
 * says cannot exist — from a genuine typed failure.
 *
 * Before it, both collapsed into `Failure`, so a consumer asking "is `.error` really an
 * `E`?" had no way to find out: `IO.sync(() => { throw x })` and `IO.fail(e)` produced
 * indistinguishable outcomes despite `IO.sync` declaring `E = never` (#259).
 *
 * The dividing line is the *declared* error channel, not whether something threw:
 * `IO.async` and the `IO(...)` constructor declare `E = unknown`, so their rejections
 * are legitimate errors and must stay `Failure`.
 */
describe("defects are distinguishable from typed failures", () => {
  describe("what produces a Die", () => {
    it("IO.die", async () => {
      const defect = new Error("died")
      const exit = await IO.die(defect).runExit()

      expect(exit.isDie()).toBe(true)
      expect(exit.isFailure()).toBe(false)
      expect(exit.toValue().defect).toBe(defect)
    })

    it("a throwing IO.sync thunk", async () => {
      const exit = await IO.sync(() => {
        throw new Error("thunk bug")
      }).runExit()

      expect(exit.isDie()).toBe(true)
    })

    it("a throwing map callback", async () => {
      const exit = await IO.succeed(1)
        .map(() => {
          throw new Error("map bug")
        })
        .runExit()

      expect(exit.isDie()).toBe(true)
    })

    it("a throwing flatMap callback", async () => {
      const exit = await IO.succeed(1)
        .flatMap((): IOType<never, never, number> => {
          throw new Error("flatMap bug")
        })
        .runExit()

      expect(exit.isDie()).toBe(true)
    })

    // The reported repro: the error-*mapper* itself has a bug. Its declared return is an
    // `E`, so what it throws instead cannot be one.
    it("a throwing tryPromise catch handler", async () => {
      const exit = await IO.tryPromise({
        try: () => Promise.reject(new Error("original")),
        catch: () => {
          throw new Error("mapper bug")
        },
      }).runExit()

      expect(exit.isDie()).toBe(true)
      expect((exit.toValue().defect as Error).message).toBe("mapper bug")
    })

    it("a throwing mapError handler", async () => {
      const exit = await IO.fail(new Error("boom"))
        .mapError(() => {
          throw new Error("mapper bug")
        })
        .runExit()

      expect(exit.isDie()).toBe(true)
    })
  })

  describe("what stays a Failure", () => {
    it("IO.fail", async () => {
      const exit = await IO.fail({ _tag: "AuthError" as const }).runExit()

      expect(exit.isFailure()).toBe(true)
      expect(exit.isDie()).toBe(false)
    })

    // `IO.async` is `IO<never, unknown, A>` — a rejection *is* the declared channel.
    it("an IO.async rejection", async () => {
      const exit = await IO.async(() => Promise.reject(new Error("rejected"))).runExit()

      expect(exit.isFailure()).toBe(true)
      expect(exit.isDie()).toBe(false)
    })

    it("an IO(...) constructor rejection", async () => {
      const exit = await IO(() => Promise.reject(new Error("rejected"))).runExit()

      expect(exit.isFailure()).toBe(true)
    })

    /**
     * The load-bearing regression. `IO.tryPromise` is `async(...).mapError(catch)`, so if
     * a rejection were classified as a defect it would sail straight past `MapError`'s
     * error-channel branch and the `catch` handler would never run — silently disabling
     * every typed error mapping in the library.
     */
    it("a tryPromise rejection reaches its catch handler and stays a Failure", async () => {
      const exit = await IO.tryPromise({
        try: () => Promise.reject(new Error("original")),
        catch: () => ({ _tag: "NetworkError" as const }),
      }).runExit()

      expect(exit.isFailure()).toBe(true)
      expect(exit.toValue().error).toEqual({ _tag: "NetworkError" })
    })

    it("interruption is Interrupted, not Die", async () => {
      const exit = await IO.interrupt().runExit()

      expect(exit.isInterrupted()).toBe(true)
      expect(exit.isDie()).toBe(false)
    })
  })

  /**
   * Deliberate: `Die` is an observability fix, not a control-flow one. Promoting defects
   * to uncatchable (the ZIO model) would silently change what every existing `.recover()`
   * catches, so recovery treats a defect exactly as it treated one before.
   */
  // The typed error operators see only `Failure`, so a crash stays a crash (#659).
  // `catchDefect` is the opt-in.
  describe("defects pass the typed error operators", () => {
    const dies = () =>
      IO.sync<number>(() => {
        throw new Error("defect")
      })

    const isDefect = (exit: { isDie: () => boolean; toValue: () => unknown }) =>
      exit.isDie() && (exit.toValue() as { defect: Error }).defect.message === "defect"

    it("recover, recoverWith, catchAll and fold leave a defect a Die", async () => {
      const handled: string[] = []
      expect(isDefect(await dies().recover(42).runExit())).toBe(true)
      expect(
        isDefect(
          await dies()
            .recoverWith(() => {
              handled.push("recoverWith")
              return IO.succeed(7)
            })
            .runExit(),
        ),
      ).toBe(true)
      expect(
        isDefect(
          await dies()
            .catchAll(() => IO.succeed(7))
            .runExit(),
        ),
      ).toBe(true)
      expect(
        isDefect(
          await dies()
            .fold(
              () => "recovered",
              () => "ok",
            )
            .runExit(),
        ),
      ).toBe(true)
      expect(handled).toEqual([])
    })

    it("mapError, catchTag and tapError leave a defect a Die, without calling the handler", async () => {
      const handled: string[] = []
      expect(
        isDefect(
          await dies()
            .mapError(() => {
              handled.push("mapError")
              return { _tag: "Mapped" as const }
            })
            .runExit(),
        ),
      ).toBe(true)
      const tagged = IO.sync<number>(() => {
        throw new Error("defect")
      }).flatMap((n) => (n > 0 ? IO.succeed(n) : IO.fail({ _tag: "Low" as const })))
      expect(isDefect(await tagged.catchTag("Low", () => IO.succeed(0)).runExit())).toBe(true)
      expect(
        isDefect(
          await dies()
            .tapError(() => handled.push("tapError"))
            .runExit(),
        ),
      ).toBe(true)
      expect(handled).toEqual([])
    })

    it("retry doesn't retry a defect", async () => {
      let attempts = 0
      const exit = await IO.sync<number>(() => {
        attempts++
        throw new Error("defect")
      })
        .retry(3)
        .runExit()
      expect(exit.isDie()).toBe(true)
      expect(attempts).toBe(1)
    })

    it("catchDefect handles a defect, on both interpreters", async () => {
      const seen: unknown[] = []
      const handled = dies().catchDefect((defect) => {
        seen.push(defect)
        return IO.succeed(7)
      })
      expect((await handled.runExit()).orThrow()).toBe(7)
      expect(handled.runSyncOrThrow()).toBe(7)
      expect((seen[0] as Error).message).toBe("defect")
    })

    it("catchDefect can turn a defect into a typed failure", async () => {
      const exit = await dies()
        .catchDefect(() => IO.fail({ _tag: "Crashed" as const }))
        .runExit()
      expect(exit.isFailure()).toBe(true)
      expect(exit.toValue().error).toEqual({ _tag: "Crashed" })
    })

    it("catchDefect passes a typed failure and a success through", async () => {
      const failed = await IO.fail({ _tag: "Typed" as const })
        .catchDefect(() => IO.succeed("handled"))
        .runExit()
      expect(failed.isFailure()).toBe(true)
      expect(
        (
          await IO.succeed(1)
            .catchDefect(() => IO.succeed(2))
            .runExit()
        ).orThrow(),
      ).toBe(1)
    })

    it("retryWhile, retryWithDelay and retryWithBackoff run a dying thunk once", async () => {
      const once = async (retried: (io: IOType<never, never, number>) => IOType<never, unknown, number>) => {
        let attempts = 0
        const exit = await retried(
          IO.sync<number>(() => {
            attempts++
            throw new Error("defect")
          }),
        ).runExit()
        return { die: exit.isDie(), attempts }
      }
      expect(await once((io) => io.retryWhile({ n: 3, while: () => true }))).toEqual({ die: true, attempts: 1 })
      expect(await once((io) => io.retryWithDelay(3, 1))).toEqual({ die: true, attempts: 1 })
      expect(await once((io) => io.retryWithBackoff({ n: 3, baseMs: 1 }))).toEqual({ die: true, attempts: 1 })
    })

    it("firstSuccessOf stops at a defect rather than trying the next effect", async () => {
      const exit = await IO.firstSuccessOf([dies(), IO.succeed(1)]).runExit()
      expect(exit.isDie()).toBe(true)
    })

    it("catchDefect passes an interruption, and a throwing handler is a new defect", async () => {
      expect(
        (
          await IO.interrupt()
            .catchDefect(() => IO.succeed(1))
            .runExit()
        ).isInterrupted(),
      ).toBe(true)
      const rethrown = await dies()
        .catchDefect(() =>
          IO.sync<number>(() => {
            throw new Error("handler")
          }),
        )
        .runExit()
      expect(rethrown.isDie() && (rethrown.toValue() as { defect: Error }).defect.message).toBe("handler")
    })

    it("catchDefect doesn't run in a cancelled interruptOn region", async () => {
      const controller = new AbortController()
      let ran = false
      const exit = await IO.sync<number>(() => {
        controller.abort()
        throw new Error("defect")
      })
        .catchDefect(() => {
          ran = true
          return IO.succeed(1)
        })
        .interruptOn(controller.signal)
        .runExit()
      expect(ran).toBe(false)
      expect(exit.isDie()).toBe(true)
    })

    it("types catchDefect as the union of both sides", () => {
      const io = IO.fail({ _tag: "A" as const }).catchDefect(() => IO.fail({ _tag: "B" as const }).map(() => "b"))
      expectTypeOf(io).toEqualTypeOf<IOType<never, { _tag: "A" } | { _tag: "B" }, string>>()
    })

    it("a typed failure still reaches the error operators", async () => {
      expect((await IO.fail("typed").recover(42).runExit()).orThrow()).toBe(42)
      expect(
        (
          await IO(() => JSON.parse("{"))
            .recover("bad")
            .runExit()
        ).orThrow(),
      ).toBe("bad")
    })
  })

  /**
   * `Either` has no third branch, so `run()` cannot express a defect. It keeps putting the
   * raw value in the `Left` exactly as before — `runExit()` is the terminal that carries
   * the distinction, and no existing caller changes behaviour.
   */
  // In 2.0 the Either terminals hold only typed errors (#276 §3): a defect or an interruption
  // rejects `run()` and throws from `runSync()`.
  describe("the Either terminals", () => {
    it("run rejects with the defect itself", async () => {
      const defect = new Error("defect")

      await expect(
        IO.sync(() => {
          throw defect
        }).run(),
      ).rejects.toBe(defect)
    })

    it("runOrThrow throws the defect itself", async () => {
      const defect = new Error("defect")

      await expect(
        IO.sync(() => {
          throw defect
        }).runOrThrow(),
      ).rejects.toBe(defect)
    })

    it("runSync throws the defect itself", () => {
      const defect = new Error("defect")

      expect(() =>
        IO.sync(() => {
          throw defect
        }).runSync(),
      ).toThrow(defect)
    })

    it("run rejects with InterruptedError on an interruption", async () => {
      await expect(IO.interrupt().run()).rejects.toBeInstanceOf(InterruptedError)
    })
  })

  describe("Exit.Die as a value", () => {
    const die = Exit.die<string, number>(new Error("boom"))

    it("is guarded by both the method and the companion", () => {
      expect(die.isDie()).toBe(true)
      expect(Exit.isDie(die)).toBe(true)
      expect(Exit.isDie(Exit.fail<string, number>("e"))).toBe(false)
    })

    it("fold routes to onDie when supplied", () => {
      const seen = die.fold(
        () => "failure",
        () => "success",
        () => "interrupted",
        () => "die",
      )

      expect(seen).toBe("die")
    })

    // Back-compat: the pre-Die three-argument call still compiles and still sees the
    // defect, because that is where it used to arrive.
    it("fold falls back to onFailure when onDie is omitted", () => {
      const seen = die.fold(
        (e) => `failure:${(e as unknown as Error).message}`,
        () => "success",
      )

      expect(seen).toBe("failure:boom")
    })

    it("match routes to Die when supplied, and to Failure when not", () => {
      const patterns = {
        Success: () => "success",
        Failure: () => "failure",
        Interrupted: () => "interrupted",
      }

      expect(die.match({ ...patterns, Die: () => "die" })).toBe("die")
      expect(die.match(patterns)).toBe("failure")
    })

    it("passes through the mapping combinators untouched", () => {
      expect(die.map((n) => n + 1).isDie()).toBe(true)
      expect(die.flatMap(() => Exit.succeed<string, number>(1)).isDie()).toBe(true)
      // `mapError` is typed `(e: E) => E2` and a defect is not an `E`, so the callback
      // must not see it — the same reason Interrupted passes through.
      expect(die.mapError(() => "mapped").isDie()).toBe(true)
      expect(
        die
          .mapBoth(
            () => "mapped",
            (n) => n,
          )
          .isDie(),
      ).toBe(true)
    })

    it("extracts like a Failure", () => {
      expect(() => die.orThrow()).toThrow("boom")
      expect(die.getOrElse(() => 9)).toBe(9)
      expect(die.toOption().isEmpty).toBe(true)
      expect(die.toEither().isLeft()).toBe(true)
    })

    it("renders and serializes with its own tag", () => {
      expect(die._tag).toBe("Die")
      expect(die.toString()).toContain("Exit.Die")
      expect(die.toJSON()._tag).toBe("Die")
    })

    it("short-circuits zip and all", () => {
      expect(Exit.zip(Exit.succeed<string, number>(1), die).isDie()).toBe(true)
      expect(Exit.all([Exit.succeed<string, number>(1), die]).isDie()).toBe(true)
    })
  })

  /**
   * `bracketExit`'s release is contracted to receive the Exit describing how `use` ended,
   * so a defect must arrive as one rather than masquerading as a typed failure.
   */
  it("bracketExit release sees a Die when use produces a defect", async () => {
    const seen: string[] = []

    await IO.bracketExit(
      IO.succeed("resource"),
      () =>
        IO.sync<string>(() => {
          throw new Error("use blew up")
        }),
      (_resource, exit) =>
        IO.sync<void>(() => {
          seen.push(exit._tag)
        }),
    ).runExit()

    expect(seen).toEqual(["Die"])
  })
})
