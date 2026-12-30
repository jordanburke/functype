import { Companion } from "@/companion/Companion"
import type { Either } from "@/either/Either"
import { Left, Right } from "@/either/Either"
import { type Concurrency, type ConcurrencyOptions, workerCount } from "@/internal/concurrency"
import { type A as AnyR, type B as AnyE, type C as AnyA, define, type Mutable } from "@/internal/define"
import type { Sibling } from "@/internal/sibling"
import { anySignal } from "@/internal/signal"
import { safeStringify } from "@/internal/stringify"
import type { Option } from "@/option/Option"
import { None, Option as OptionConstructor, Some } from "@/option/Option"
import { Try } from "@/try/Try"
import type { Type } from "@/types"

import type { Context } from "./Context"
import { Context as ContextCompanion } from "./Context"
import type { Exit as ExitType } from "./Exit"
import { Exit } from "./Exit"
import type { Layer } from "./Layer"
import type { SpanAttributes } from "./SpanTracer"
import { SpanTracer } from "./SpanTracer"
import type { Tag, TagService } from "./Tag"

/**
 * Internal utility for type coercion in the effect interpreter.
 * Used when TypeScript's type system can't express the actual type relationship.
 * This is a common pattern in effect libraries (Effect-TS uses similar internally).
 * @internal
 */
const unsafeCoerce = <A, B>(a: A): B => a as unknown as B

// The interpreter's copies of the helpers in internal/call-alone.ts, which says why each step's
// callback is called without a receiver. They live in this module because the interpreter calls one
// on nearly every step. With dist built one file per module, calling the imported copies measured
// 7% slower on a one-step runSync and 12% slower on a 50-step chain than these same-module copies
// (Node 24, the built package).
const callAlone0 = <R>(f: () => R): R => f()
const callAlone1 = <A, R>(f: (a: A) => R, a: A): R => f(a)
const callAlone2 = <A, B, R>(f: (a: A, b: B) => R, a: A, b: B): R => f(a, b)

/**
 * Error thrown when an effect times out.
 */
// eslint-disable-next-line functional/no-classes
export class TimeoutError extends Error {
  readonly _tag = "TimeoutError" as const
  constructor(
    readonly duration: number,
    message?: string,
  ) {
    super(message ?? `Effect timed out after ${duration}ms`)
    this.name = "TimeoutError"
  }
}

/**
 * Error thrown when an effect is interrupted.
 */
// eslint-disable-next-line functional/no-classes
export class InterruptedError extends Error {
  readonly _tag = "InterruptedError" as const
  constructor(message?: string) {
    super(message ?? "Effect was interrupted")
    this.name = "InterruptedError"
  }

  /**
   * Runtime type guard. Use it to recognise a cancellation when the `E` channel has
   * collapsed to `unknown` (effects built with `IO.async` or `IO(...)`), where
   * `catchTag("InterruptedError", …)` can't typecheck.
   */
  static is(e: unknown): e is InterruptedError {
    return typeof e === "object" && e !== null && "_tag" in e && (e as { _tag: unknown })._tag === "InterruptedError"
  }
}

/**
 * Error thrown when a combinator that cannot run on the synchronous interpreter is
 * reached by `runSync`. `timeout`, `race` and `sleep` (with `IO.never` and `.delay`, which
 * are built on it) are inherently asynchronous — there is no sync semantics for "wait `ms`",
 * "wait `ms` then give up", or for racing concurrent effects.
 *
 * This is a **programmer error, not a domain failure**: it says the effect was built
 * wrong for the terminal it was run with, so recovery combinators deliberately do not
 * catch it, `catchDefect` included (see {@link syncDefectOf}). Before it had its own type it was a
 * plain `Error`, indistinguishable from a failed effect, so any downstream `.recover()`
 * absorbed it and silently produced the fallback — `IO.succeed(1).timeoutTo(50, 99)`
 * returned `Right(99)` under `runSync()`. See #246. It is a defect, so `runSync()` throws it.
 */
// eslint-disable-next-line functional/no-classes
export class UnsupportedSyncOperationError extends Error {
  readonly _tag = "UnsupportedSyncOperationError" as const
  constructor(readonly operation: "timeout" | "race" | "sleep") {
    super(`Cannot run ${operation} effect synchronously — use run()/runExit() instead`)
    this.name = "UnsupportedSyncOperationError"
  }
}

/**
 * Error surfaced by value-driven repeat combinators when the iteration bound is
 * reached without the predicate being satisfied. Carries the last observed
 * value so callers can report what the loop settled on.
 *
 * Type parameter `A` is the value type the loop was producing (or the state
 * type for `IO.iterate`).
 *
 * ## Narrowing when `E` is `unknown`
 *
 * If the step effect has `E = unknown` (common when lifting a Promise via
 * `IO(() => ...)` or `IO.async(...)` — see the JSDoc on those constructors),
 * TypeScript's union algebra collapses `unknown | RepeatExhausted<A>` back to
 * `unknown`, and `RepeatExhausted<A>` is lost from the surface type. The
 * runtime behavior is still correct (the `RepeatExhausted` instance is in the
 * `Left` at runtime — see reporter's JSON in issue #221) — but consumers need
 * a narrowing step to recover it. Use `RepeatExhausted.is`:
 *
 * @example
 * ```ts
 * const res = await IO.iterate(seed, step, done, { max: 20 }).run()
 * res.fold(
 *   (e) => {
 *     if (RepeatExhausted.is<StepState>(e)) {
 *       // e is now RepeatExhausted<StepState>; e.lastValue is StepState
 *       return e.lastValue
 *     }
 *     // e is still the collapsed E channel — handle as the caller sees fit
 *     throw e as Error
 *   },
 *   (settled) => settled,
 * )
 * ```
 *
 * The alternative — annotating `step`'s error channel so `E` is a concrete
 * tagged type — also works and preserves `RepeatExhausted<A>` in the union:
 *
 * @example
 * ```ts
 * const step = (s: S): IO<never, never, S> =>
 *   IO(() => runOnce(s)).mapError((_e) => _e as never)
 * // iterate result E channel: never | RepeatExhausted<S> === RepeatExhausted<S>
 * ```
 */
// eslint-disable-next-line functional/no-classes
export class RepeatExhausted<A = unknown> extends Error {
  readonly _tag = "RepeatExhausted" as const
  constructor(
    readonly max: number,
    readonly lastValue?: A,
    message?: string,
  ) {
    super(message ?? `Repeat exhausted after ${max} iterations`)
    this.name = "RepeatExhausted"
  }

  /**
   * Runtime type guard. Narrows an `unknown` (or wider) value to
   * `RepeatExhausted<A>` when the tag matches. Use this to recover typed
   * exhaustion when the `E` channel has collapsed to `unknown` — a common
   * situation when the step effect is lifted from a Promise via `IO(...)` or
   * `IO.async(...)`. See the class-level JSDoc for a full example.
   *
   * The type parameter `A` is an unchecked assertion — the guard confirms the
   * shape is a `RepeatExhausted`, but cannot verify `lastValue` matches `A` at
   * runtime. Callers pass the state/value type they expect the loop to have
   * been producing.
   */
  static is<A = unknown>(e: unknown): e is RepeatExhausted<A> {
    return typeof e === "object" && e !== null && "_tag" in e && (e as { _tag: unknown })._tag === "RepeatExhausted"
  }
}

/**
 * IO Effect type module - a lazy, composable effect type with typed errors.
 * @module IO
 * @category IO
 *
 * IO<R, E, A> represents an effectful computation that:
 * - Requires environment R to run
 * - May fail with error E
 * - Produces value A on success
 *
 * Key features:
 * - Lazy execution (nothing runs until explicitly executed)
 * - Unified sync/async API
 * - Typed errors at compile time
 * - Composable via map/flatMap
 */

/**
 * The key an IO keeps its effect under: an IO's one own field, its data.
 *
 * It is a plain string key so test matchers compare it. With a symbol key, vitest's `toEqual`
 * walked the IO's iterator, met the IO itself, and saw no string keys, so it called any two IOs
 * equal. It used to be a symbol so IO.gen's yields would assign without deep variance failures;
 * test/io/io-variance.spec.ts guards that, and passes with this key too.
 * @internal
 */
export const IOEffectKey = "effect" as const
export type IOEffectKey = typeof IOEffectKey

/**
 * Internal effect representation types
 */
type IOEffect<R, E, A> =
  | { readonly _tag: "Sync"; readonly thunk: () => A }
  | { readonly _tag: "Async"; readonly thunk: (signal?: AbortSignal) => Promise<A> }
  | { readonly _tag: "Auto"; readonly thunk: () => A | Promise<A> }
  | { readonly _tag: "Succeed"; readonly value: A }
  | { readonly _tag: "Fail"; readonly error: E }
  | { readonly _tag: "Die"; readonly defect: unknown }
  | { readonly _tag: "Interrupt" }
  // `Infinity` sleeps forever (`IO.never`). An abort of the run's signal wakes it as `Interrupted`.
  | { readonly _tag: "Sleep"; readonly duration: number }
  | { readonly _tag: "FlatMap"; readonly effect: IO<R, E, unknown>; readonly f: (a: unknown) => IO<R, E, A> }
  | { readonly _tag: "Map"; readonly effect: IO<R, E, unknown>; readonly f: (a: unknown) => A }
  | { readonly _tag: "MapError"; readonly effect: IO<R, unknown, A>; readonly f: (e: unknown) => E }
  | { readonly _tag: "Recover"; readonly effect: IO<R, E, A>; readonly fallback: A }
  // E widened to `unknown` in input positions: stored callbacks don't need the static type
  // (the interpreter passes through whatever the failed effect produced), and keeping E only
  // in the return position makes IOEffect covariant in E — required for `<out E>` on IO.
  | { readonly _tag: "RecoverWith"; readonly effect: IO<R, unknown, unknown>; readonly f: (e: unknown) => IO<R, E, A> }
  | { readonly _tag: "CatchDefect"; readonly effect: IO<R, E, A>; readonly f: (defect: unknown) => IO<R, E, A> }
  | {
      readonly _tag: "Fold"
      readonly effect: IO<R, unknown, unknown>
      readonly onFailure: (e: unknown) => A
      readonly onSuccess: (a: unknown) => A
    }
  | {
      readonly _tag: "Bracket"
      readonly acquire: IO<R, E, unknown>
      readonly use: (a: unknown) => IO<R, E, A>
      readonly release: (a: unknown) => IO<R, never, void>
    }
  | {
      readonly _tag: "BracketExit"
      readonly acquire: IO<R, E, unknown>
      readonly use: (a: unknown) => IO<R, E, A>
      readonly release: (a: unknown, exit: ExitType<unknown, unknown>) => IO<R, never, void>
    }
  | {
      readonly _tag: "Race"
      readonly effects: readonly IO<R, E, A>[]
    }
  | {
      readonly _tag: "Timeout"
      readonly effect: IO<R, E, A>
      readonly duration: number
      /** `timeoutTo`'s value: what the deadline produces instead of a `TimeoutError`. */
      readonly fallback?: { readonly value: A }
    }
  | { readonly _tag: "InterruptWhen"; readonly effect: IO<R, E, A>; readonly signal: AbortSignal }
  | { readonly _tag: "All"; readonly effects: readonly IO<R, E, unknown>[]; readonly concurrency: Concurrency }
  | { readonly _tag: "Service"; readonly tag: Tag<A> }
  | { readonly _tag: "ProvideContext"; readonly effect: IO<R, E, A>; readonly context: Context<R> }
  | {
      readonly _tag: "WithSpan"
      readonly effect: IO<R, E, A>
      readonly name: string
      readonly attributes: SpanAttributes
    }
  // `IO.gen`: the loops drive the generator `start` returns, one `next` per yielded IO.
  | { readonly _tag: "Gen"; readonly start: () => Iterator<unknown, A, unknown> }

/**
 * The `this` an IO's run methods accept. An IO whose services are all provided (`R = never`) runs
 * as itself. Any other IO gets a type whose one key says what to do, so calling `run()` on it fails
 * with that sentence and the services it still needs, rather than with `IO<never, E, A>`.
 * @internal
 */
export type Runnable<R, E extends Type, A extends Type> = [R] extends [never]
  ? IO<never, E, A>
  : { readonly "Provide these services first, with provideLayer or provideService": R }

/**
 * The services, errors and values of an IO, or of each IO in a union of them, so a runner called
 * on `IO<never, E1, A1> | IO<never, E2, A2>` gives `E1 | E2` and `A1 | A2`.
 * @internal
 */
export type RequirementsOf<Self> = Self extends IO<infer R, infer _E, infer _A> ? R : never
/** @internal */
export type ErrorOf<Self> = Self extends IO<infer _R, infer E, infer _A> ? E : never
/** @internal */
export type ValueOf<Self> = Self extends IO<infer _R, infer _E, infer A> ? A : never

/**
 * What a runner's `this` must also be: nothing more when the IO, or every IO in a union, needs no
 * services, else the "provide these services" sentence, which is what the call then fails with.
 * @internal
 */
export type RunnableSelf<Self> = [RequirementsOf<Self>] extends [never]
  ? unknown
  : { readonly "Provide these services first, with provideLayer or provideService": RequirementsOf<Self> }

/**
 * The tags `catchTag` accepts: the `_tag` of each error in `E` that has one. When there is none to
 * catch, it is a sentence saying why, which is what a call then fails with: `E` is `never`, so the
 * IO can't fail, or no error in `E` has a `_tag`, such as a plain `Error` or `unknown`.
 * @internal
 */
export type CatchableTag<E> = [E] extends [never]
  ? "This IO can't fail (its error type is never), so there is nothing to catch"
  : [TagOf<E>] extends [never]
    ? "catchTag needs errors with a _tag field: use catchAll or recoverWith for this error type"
    : TagOf<E>

type TagOf<E> = E extends { readonly _tag: string } ? E["_tag"] : never

/**
 * What `IO.gen` accepts from a `yield`: an IO. It names an IO's own data key and its
 * `Symbol.toStringTag`, not `IO<any, any, any>`, which failed deep structural variance checks on
 * yields such as `IO<never, never, void>`. Anything else, such as an Option, a Promise or a plain
 * `{ effect }` object, fails to compile: the error is reported on the generator passed to `IO.gen`,
 * and names the yielded type. Before, any value with a `Symbol.toStringTag` passed, and died at
 * run time.
 * @internal
 */
export interface IOYieldable {
  readonly [IOEffectKey]: unknown
  readonly [Symbol.toStringTag]: string
}

/**
 * The services an `IO.gen` body needs: the union of every yielded IO's `R`.
 * It distributes over the union of yielded IOs, and is `never` when the body yields none. A yielded
 * `any` (`0 extends 1 & Y`) names no services, so the IO can still run.
 * @internal
 */
export type IOGenRequirements<Y> = 0 extends 1 & Y ? never : Y extends IO<infer R, infer _E, infer _A> ? R : never

/**
 * The errors an `IO.gen` body can fail with: the union of every yielded IO's `E`, or `unknown` for a
 * yielded `any`.
 * @internal
 */
export type IOGenErrors<Y> = 0 extends 1 & Y ? unknown : Y extends IO<infer _R, infer E, infer _A> ? E : never

/**
 * IO<R, E, A> represents a lazy, composable effect.
 *
 * @typeParam R - Requirements (environment/dependencies needed to run)
 * @typeParam E - Error type (typed failures)
 * @typeParam A - Success type (value produced on success)
 */
export interface IO<out R extends Type, out E extends Type, out A extends Type> {
  readonly [Symbol.toStringTag]: string
  /**
   * Internal effect representation (symbol-keyed for opacity)
   * @internal
   */
  readonly [IOEffectKey]: IOEffect<R, E, A>

  // ============================================
  // Core Operations
  // ============================================

  /**
   * Transforms the success value.
   * @param f - Function to apply to the success value
   * @returns New IO with transformed value
   */
  map<B extends Type>(f: (a: A) => B): IO<R, E, B>

  /**
   * Transforms the success value with a function that may throw, catching the throw into the error
   * channel. In `map` a throw is a defect, so `run()` rejects; `mapTry` turns it into a typed error
   * built by `onError`. Use it for a callback you don't own, such as a caller's mapper inside a library.
   *
   * - A failure passes through unchanged, and `f` doesn't run.
   * - A throw from `onError` itself is still a defect.
   * - Only a synchronous throw is caught. For an async callback, use `flatMap` with `IO.tryPromise`.
   * - The failure is typed, so `retry` re-runs a step whose `f` threw. A `map` throw is a defect and is
   *   never retried.
   * - If `f` runs another IO itself (`inner.runSync()`), that run's interruption or defect reaches `f`
   *   as an ordinary throw, so `onError` turns it into a typed error. The outer run's own interruption
   *   never does: `f` doesn't run.
   *
   * Same as `io.flatMap((a) => IO.tryCatch(() => f(a), onError))`.
   * @param f - Function to apply to the success value; it may throw
   * @param onError - Turns what `f` threw into a typed error
   * @returns New IO whose error channel also carries `onError`'s result
   */
  mapTry<B extends Type, E2 extends Type>(f: (a: A) => B, onError: (error: unknown) => E2): IO<R, E | E2, B>

  /**
   * Chains another IO effect based on the success value.
   * @param f - Function returning next IO effect
   * @returns New IO with combined effects
   */
  flatMap<R2 extends Type, E2 extends Type, B extends Type>(f: (a: A) => IO<R2, E2, B>): IO<R | R2, E | E2, B>

  /**
   * Applies a side effect without changing the value.
   * @param f - Side effect function
   * @returns Same IO for chaining
   */
  tap(f: (a: A) => void): IO<R, E, A>

  /**
   * Applies an effectful side effect without changing the value.
   * @param f - Function returning IO for side effect
   * @returns Same value after running side effect
   */
  tapEffect<R2 extends Type, E2 extends Type, B extends Type>(f: (a: A) => IO<R2, E2, B>): IO<R | R2, E | E2, A>

  // ============================================
  // Error Handling
  // ============================================

  /**
   * Transforms the error value.
   * @param f - Function to apply to the error
   * @returns New IO with transformed error
   */
  mapError<E2 extends Type>(f: (e: E) => E2): IO<R, E2, A>

  /**
   * Executes a side effect on the error without changing it.
   * Useful for logging errors while preserving the error chain.
   *
   * @param f - Side effect function to run on error
   * @returns Same IO with the side effect attached
   *
   * @example
   * ```typescript
   * const io = IO.asyncResult(() => query(), toError)
   *   .tapError(err => console.error('Query failed:', err))
   *   .map(data => transform(data))
   * ```
   */
  tapError(f: (e: E) => void): IO<R, E, A>

  /**
   * Recovers from any error with a fallback value.
   * @param fallback - Value to use on error
   * @returns New IO that never fails
   */
  recover<B extends Type>(fallback: B): IO<R, never, A | B>

  /**
   * Recovers from error by running another effect.
   * @param f - Function returning recovery effect
   * @returns New IO with error handling
   */
  recoverWith<R2 extends Type, E2 extends Type, B extends Type>(f: (e: E) => IO<R2, E2, B>): IO<R | R2, E2, A | B>

  /**
   * Pattern matches on success and failure.
   * @param onFailure - Handler for failures
   * @param onSuccess - Handler for successes
   * @returns New IO with handled result
   */
  fold<B extends Type, C extends Type = B>(
    onFailure: (e: E) => B | Sibling<C>,
    onSuccess: (a: A) => C | Sibling<B>,
  ): IO<R, never, B | C>

  /**
   * Pattern matches with object pattern syntax.
   */
  match<B extends Type, C extends Type = B>(patterns: {
    failure: (e: E) => B | Sibling<C>
    success: (a: A) => C | Sibling<B>
  }): IO<R, never, B | C>

  /**
   * Catches errors with a specific tag and handles them.
   * @param tag - The error tag to catch
   * @param handler - Handler for the caught error
   */
  catchTag<K extends CatchableTag<E>, R2 extends Type, E2 extends Type, B extends Type>(
    tag: K,
    handler: (e: Extract<E, { _tag: K }>) => IO<R2, E2, B>,
  ): IO<R | R2, Exclude<E, { _tag: K }> | E2, A | B>

  /**
   * Catches all errors (alias for recoverWith).
   */
  catchAll<R2 extends Type, E2 extends Type, B extends Type>(handler: (e: E) => IO<R2, E2, B>): IO<R | R2, E2, A | B>

  /**
   * Handles a defect: a throw from code whose type says it can't fail, such as an `IO.sync` thunk,
   * a `map` or `flatMap` callback, or an `IO.gen` body, or an `IO.die`. The typed error operators
   * (`mapError`, `recover`, `recoverWith`, `fold`, `catchTag`, `catchAll`, `tapError`, `retry`) never
   * see one, so a crash stays a crash until you opt in here. A typed failure and an interruption
   * pass through unchanged.
   *
   * @example
   * ```typescript
   * IO.sync(() => JSON.parse(raw))
   *   .catchDefect((defect) => IO.fail({ _tag: "BadJson" as const, cause: defect }))
   * ```
   */
  catchDefect<R2 extends Type, E2 extends Type, B extends Type>(
    handler: (defect: unknown) => IO<R2, E2, B>,
  ): IO<R | R2, E | E2, A | B>

  /**
   * Retries the effect up to n times on failure.
   * @param n - Maximum number of retries
   */
  retry(n: number): IO<R, E, A>

  /**
   * Retries the effect with a delay between attempts.
   * @param n - Maximum number of retries
   * @param delayMs - Delay between retries in milliseconds
   */
  retryWithDelay(n: number, delayMs: number): IO<R, E, A>

  /**
   * Retries the effect only while a predicate over the error holds.
   *
   * Useful for selective retry policies — e.g. retry HTTP 5xx but not 4xx,
   * retry network errors but not validation errors. The predicate is evaluated
   * BEFORE each retry; returning `false` short-circuits and re-fails with the
   * original error.
   *
   * @param opts.n - Maximum number of retry attempts.
   * @param opts.while - Predicate `(error, attempt) => boolean` (attempt is 1-indexed
   *   for the first retry; if the predicate returns false, the retry is skipped).
   * @param opts.delayMs - Optional fixed delay between attempts.
   *
   * @example
   * ```ts
   * Http.get("/api/users", { decode })
   *   .retryWhile({
   *     n: 3,
   *     while: (e) => e._tag === "HttpStatusError" && e.status >= 500,
   *     delayMs: 250,
   *   })
   * ```
   */
  retryWhile(opts: {
    readonly n: number
    readonly while: (error: E, attempt: number) => boolean
    readonly delayMs?: number
  }): IO<R, E, A>

  /**
   * Retries the effect with exponential backoff and optional full jitter.
   *
   * Delay schedule: `min(maxMs, baseMs * factor^(attempt-1))`. With jitter
   * enabled, the actual delay is `computed * (0.5 + Math.random() * 0.5)`
   * (full jitter, 50–100% of the computed value) — prevents thundering herd.
   *
   * @param opts.n - Maximum number of retry attempts.
   * @param opts.baseMs - Initial delay before the first retry.
   * @param opts.maxMs - Cap on per-attempt delay. Defaults to 30_000.
   * @param opts.factor - Backoff multiplier per attempt. Defaults to 2.
   * @param opts.jitter - Apply full jitter (50–100% of computed delay). Defaults to true.
   * @param opts.while - Optional predicate `(error, attempt) => boolean` gating each retry.
   *
   * @example
   * ```ts
   * const isRetryable = (e: HttpError): boolean =>
   *   e._tag === "NetworkError" ||
   *   (e._tag === "HttpStatusError" && (e.status >= 500 || e.status === 429))
   *
   * Http.get("/api/users", { decode })
   *   .retryWithBackoff({ n: 3, baseMs: 250, while: isRetryable })
   *   .timeout(10_000)
   * ```
   */
  retryWithBackoff(opts: {
    readonly n: number
    readonly baseMs: number
    readonly maxMs?: number
    readonly factor?: number
    readonly jitter?: boolean
    readonly while?: (error: E, attempt: number) => boolean
  }): IO<R, E, A>

  /**
   * Re-runs the effect until its output satisfies `done`, or the `max` bound is hit.
   *
   * Value-channel dual of `retryWhile`: this repeats on success values that
   * haven't yet met the predicate, whereas the retry* family repeats on failure.
   * The first failure short-circuits and propagates unchanged. Compose the two
   * axes when both matter:
   *
   * @example
   * ```ts
   * pollJob
   *   .retry(3)                                                  // error axis
   *   .repeatUntil((job) => job.done, { max: 20, delayMs: 500 }) // value axis
   * ```
   *
   * @param done - Pure sync predicate. Loop stops (successfully) when this returns true.
   * @param opts.max - Maximum iterations before exhaustion is signaled.
   * @param opts.delayMs - Optional fixed delay between iterations.
   * @returns The satisfying value, or `RepeatExhausted<A>` in the error channel
   *   (carrying the last observed value) if the bound is reached first.
   */
  repeatUntil(
    done: (a: A) => boolean,
    opts: { readonly max: number; readonly delayMs?: number },
  ): IO<R, E | RepeatExhausted<A>, A>

  /**
   * Re-runs the effect while `cont` holds, or until the `max` bound is hit.
   *
   * Symmetric sibling of `repeatUntil` — mirrors the naming of `retryWhile`.
   * `repeatWhile(cont)` is equivalent to `repeatUntil((a) => !cont(a))`; the
   * loop stops successfully as soon as `cont` returns false.
   *
   * @param cont - Pure sync predicate. Loop continues while this returns true.
   * @param opts.max - Maximum iterations before exhaustion is signaled.
   * @param opts.delayMs - Optional fixed delay between iterations.
   */
  repeatWhile(
    cont: (a: A) => boolean,
    opts: { readonly max: number; readonly delayMs?: number },
  ): IO<R, E | RepeatExhausted<A>, A>

  // ============================================
  // Combinators
  // ============================================

  /**
   * Sequences two IOs, keeping the second value.
   */
  zipRight<R2 extends Type, E2 extends Type, B extends Type>(that: IO<R2, E2, B>): IO<R | R2, E | E2, B>

  /**
   * Sequences two IOs, keeping the first value.
   */
  zipLeft<R2 extends Type, E2 extends Type, B extends Type>(that: IO<R2, E2, B>): IO<R | R2, E | E2, A>

  /**
   * Zips two IOs into a tuple.
   */
  zip<R2 extends Type, E2 extends Type, B extends Type>(that: IO<R2, E2, B>): IO<R | R2, E | E2, readonly [A, B]>

  /**
   * Flattens a nested IO.
   */
  flatten<R2 extends Type, E2 extends Type, B extends Type>(this: IO<R, E, IO<R2, E2, B>>): IO<R | R2, E | E2, B>

  // ============================================
  // Dependency Injection
  // ============================================

  /**
   * Provides a context to satisfy the requirements of this effect.
   * @param context - The context containing required services
   */
  provideContext<R2 extends Type>(context: Context<R2>): IO<Exclude<R, R2>, E, A>

  /**
   * Provides a single service to satisfy part of the requirements.
   * @param tag - The service tag
   * @param service - The service implementation
   */
  provideService<S extends Type>(tag: Tag<S>, service: S): IO<Exclude<R, S>, E, A>

  /**
   * Provides services using a layer.
   *
   * The layer may provide services the effect's `R` doesn't name, such as a `SpanTracer` for
   * the `withSpan` calls inside it, which read the tracer without requiring it.
   * @param layer - The layer that provides services
   */
  provideLayer<RIn extends Type, E2 extends Type, ROut extends Type>(
    layer: Layer<RIn, E2, ROut>,
  ): IO<RIn | Exclude<R, ROut>, E | E2, A>

  // ============================================
  // Execution (R must be never to run)
  // ============================================

  /**
   * Runs the effect and returns an Either of its typed error or its value.
   *
   * The `Left` holds only a typed failure, an `E`. A defect (a bug: a throw from `IO.sync`, a
   * `map` callback, `IO.die`) rejects the promise with the thrown value, and an interruption
   * rejects it with an `InterruptedError`. Use {@link runExit} to get all four outcomes without
   * a rejection. An `interruptOn` region turns its cancellation into a typed `InterruptedError`,
   * so that one resolves as a `Left`.
   * Requires R = never.
   */
  run<Self extends IO<Type, Type, Type>>(this: Self & RunnableSelf<Self>): Promise<Either<ErrorOf<Self>, ValueOf<Self>>>

  /**
   * Runs the effect and returns a Promise of the value.
   * Throws on any error (typed E, defect, or interrupt).
   * Requires R = never.
   */
  runOrThrow<Self extends IO<Type, Type, Type>>(this: Self & RunnableSelf<Self>): Promise<ValueOf<Self>>

  /**
   * Runs a sync effect and returns an Either of its typed error or its value.
   *
   * Like {@link run}, the `Left` holds only a typed failure. A defect is thrown as is, and an
   * interruption as an `InterruptedError`. An effect it can't run synchronously is a defect too:
   * an `IO.async` throws an `Error`, and `timeout`, `race` and `sleep` throw
   * {@link UnsupportedSyncOperationError}.
   * Requires R = never.
   */
  runSync<Self extends IO<Type, Type, Type>>(this: Self & RunnableSelf<Self>): Either<ErrorOf<Self>, ValueOf<Self>>

  /**
   * Runs a sync effect and returns the value.
   * Throws on any error or if the effect is async.
   * Requires R = never.
   */
  runSyncOrThrow<Self extends IO<Type, Type, Type>>(this: Self & RunnableSelf<Self>): ValueOf<Self>

  /**
   * Runs the effect and returns an Exit.
   *
   * With `options.signal`, the run stops at the next step once the signal aborts and
   * returns an `Interrupted` Exit, with the same rules as {@link IO.interruptOn}: no further
   * step or callback runs, recovery can't swallow it, and cleanup completes. Unlike
   * `interruptOn`, `E` is not widened: the cancellation is reported as `Interrupted`, not as
   * a typed `InterruptedError`. This suits runners (React hooks, query adapters) that
   * discard a cancelled result rather than handle it.
   */
  runExit<Self extends IO<Type, Type, Type>>(
    this: Self & RunnableSelf<Self>,
    options?: { readonly signal?: AbortSignal },
  ): Promise<ExitType<ErrorOf<Self>, ValueOf<Self>>>

  /**
   * Runs the effect and returns an Option.
   * Some(value) on success, None on failure.
   */
  runOption<Self extends IO<Type, Type, Type>>(this: Self & RunnableSelf<Self>): Promise<Option<ValueOf<Self>>>

  /**
   * Runs the effect and returns a Try.
   * Success(value) on success, Failure(error) on failure.
   */
  runTry<Self extends IO<Type, Type, Type>>(
    this: Self & RunnableSelf<Self>,
  ): Promise<ReturnType<typeof Try<ValueOf<Self>>>>

  /**
   * Starts the effect and returns a handle that cancels it, with {@link IO.interruptOn}
   * semantics: after `cancel()`, no further step runs and `result` resolves to
   * `Left(InterruptedError)`. Calling `cancel()` after the effect finished does nothing.
   * As with {@link run}, a defect rejects `result`.
   * Requires R = never.
   *
   * @example
   * ```typescript
   * const { result, cancel } = loadReport.runCancellable()
   * onUnmount(cancel)
   * const report = await result
   * ```
   */
  runCancellable<Self extends IO<Type, Type, Type>>(
    this: Self & RunnableSelf<Self>,
  ): {
    readonly result: Promise<Either<ErrorOf<Self> | InterruptedError, ValueOf<Self>>>
    readonly cancel: () => void
  }

  // ============================================
  // Utilities
  // ============================================

  /**
   * Pipes the IO through a function.
   */
  pipe<B>(f: (self: IO<R, E, A>) => B): B

  /**
   * Delays execution by the specified milliseconds. The wait is an {@link IO.sleep}, so an
   * interruption ends it at once.
   */
  delay(ms: number): IO<R, E, A>

  /**
   * Fails with TimeoutError if the effect doesn't complete within the specified duration.
   *
   * At the deadline the effect is interrupted: it starts no new step, a sleep in it wakes, and
   * an `IO.async` thunk sees its signal abort. The `TimeoutError` comes back at once. An effect
   * that ignores cancellation may still be running then; its `bracket` release runs when it
   * settles. When the effect finishes first, the timer is cleared.
   * @param ms - Maximum time in milliseconds
   */
  timeout(ms: number): IO<R, E | TimeoutError, A>

  /**
   * Returns a fallback value if the effect doesn't complete within the specified duration.
   *
   * Only this deadline produces the fallback. The effect's own failures, including a
   * `TimeoutError` from a timeout inside it, its defects and its interruption pass through
   * unchanged, as the type `IO<R, E, A | B>` says.
   * @param ms - Maximum time in milliseconds
   * @param fallback - Value to return on timeout
   */
  timeoutTo<B extends Type>(ms: number, fallback: B): IO<R, E, A | B>

  /**
   * Makes this effect cancellable by an `AbortSignal`, such as the one React Query or a
   * request handler provides.
   *
   * Once the signal aborts, no further step starts. The effect stops at the next step
   * boundary (between `flatMap`s, retries, repeat iterations and `IO.gen` yields), and no
   * `map`, `recover` or other callback inside it runs after that. The result is a failure
   * with `InterruptedError`, which `catchTag("InterruptedError", …)` can handle outside this
   * call. Inside it, `retry`, `recover` and `catchAll` cannot swallow the cancellation.
   *
   * - `bracket` / `acquireRelease` cleanup still runs, to completion: acquire and release
   *   are not interruptible.
   * - `IO.sleep`, `IO.never` and `.delay` wake at once: the wait ends as the cancellation and
   *   its timer is cleared. The waits inside `retryWithDelay`, `retryWhile`,
   *   `retryWithBackoff`, `repeatUntil` and `repeatWhile` are sleeps too.
   * - A promise already in flight can't be stopped (JavaScript has no way to). The
   *   cancellation is seen at the next step after it settles, so if that promise was the
   *   effect's last step, the effect succeeds with its result. `IO.async` and `IO.tryPromise`
   *   thunks receive the region's signal as their argument, so `IO.async((signal) =>
   *   fetch(url, { signal }))` aborts the request itself; its rejection is reported as the
   *   cancellation. `IO(() => …)` thunks get no signal.
   * - A defect (a bug) that happens after the abort is still reported as a defect.
   * - `runSync` only sees a signal that was already aborted when this effect starts.
   * - When `E` is `unknown` (effects from `IO.async` or `IO(...)`), the union collapses to
   *   `unknown`; use `InterruptedError.is(e)` to recognise the cancellation.
   *
   * @example
   * ```typescript
   * const poll = checkStatus.repeatUntil((s) => s.done, { max: 60, delayMs: 500 })
   * const result = await poll.interruptOn(signal).run()
   * // Left(InterruptedError) if the signal aborts first, and polling has stopped
   * ```
   */
  interruptOn(signal: AbortSignal): IO<R, E | InterruptedError, A>

  /**
   * Runs this effect in a span named `name`, through the {@link SpanTracer} provided to the run.
   * A `withSpan` inside it opens its span under this one, without being passed a parent.
   *
   * - The span is active for the whole body, through the tracer's `run`: a log sink inside can
   *   read the trace IDs, including after an `await` in an `IO.async` thunk.
   * - Every outcome closes it exactly once: success, typed failure, defect and interruption.
   *   A failure after the run was cancelled, such as a `race` loser's aborted `fetch`, closes it
   *   as interrupted. A loser that ignores the signal closes when it finishes, with its own
   *   outcome, such as `Success`; one that never settles never closes its span.
   * - With no tracer provided, it does nothing: same result, nothing recorded.
   * - Provide the tracer outside the spans: `io.withSpan("a").provideService(SpanTracer, t)`,
   *   or with a layer, `provideLayer(Layer.succeed(SpanTracer, t))`. A span outside the
   *   provide sees no tracer.
   * - It works under `runSync` too, because a tracer's `run` is synchronous.
   * - Parallel children of `IO.all`, `race` and `timeout` each nest under the enclosing span and
   *   don't see each other's.
   *
   * @param name - The span's name
   * @param attributes - Attributes recorded on the span
   *
   * @example
   * ```typescript
   * const program = fetchUser(id).withSpan("fetchUser", { "user.id": id })
   * await program.provideService(SpanTracer, tracer).run()
   * ```
   */
  withSpan(name: string, attributes?: SpanAttributes): IO<R, E, A>

  /**
   * Converts to string representation.
   */
  toString(): string

  /**
   * Converts to JSON representation.
   */
  toJSON(): { _tag: string; effect: unknown }

  /**
   * Makes IO iterable for generator do-notation (yield* syntax).
   * Yields the IO itself, allowing IO.gen to extract the value.
   */
  [Symbol.iterator](): Iterator<IO<R, E, A>, A, unknown>
}

// ============================================
// Internal Implementation
// ============================================

/** @internal Extract the effect from an IO (avoids scattering [IOEffectKey] through the interpreter) */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const _fx = <R, E, A>(io: IO<R, E, A>): IOEffect<R, E, A> => (io as any)[IOEffectKey]

/**
 * The iterator `yield*` reads from an IO: it yields the IO once, then returns the value the
 * generator was resumed with. Written by hand, it costs less than a generator object per `yield*`.
 */
const yieldOnce = <I, A>(io: I): Iterator<I, A, unknown> => {
  // eslint-disable-next-line functional/no-let -- the iterator's one bit of state
  let yielded = false
  return {
    next: (value?: unknown): IteratorResult<I, A> => {
      if (yielded) return { done: true, value: value as A }
      yielded = true
      return { done: false, value: io }
    },
  }
}

/** The IO a run method was called on. The type system checked `R = never` at the call. */
const runnable = (io: unknown): IO<never, AnyE, AnyA> => unsafeCoerce(io)

/**
 * Every IO shares these methods (#276 §14). An IO's own data is its effect, under `effect`
 * ({@link IOEffectKey}); each method reads `this`, the IO it was called on.
 */
const IOProto = define<IO<AnyR, AnyE, AnyA>, IOEffectKey>()("IO", {
  [Symbol.toStringTag]: "IO",

  // Core Operations
  map(f) {
    return createIO(unsafeCoerce({ _tag: "Map", effect: this, f }))
  },

  flatMap(f) {
    return createIO(unsafeCoerce({ _tag: "FlatMap", effect: this, f }))
  },

  mapTry(f, onError) {
    return this.flatMap((a) => IOCompanion.tryCatch(() => f(a), onError))
  },

  tap(f) {
    return this.map((a) => {
      f(a)
      return a
    })
  },

  tapEffect(f) {
    return this.flatMap((a) => f(a).map(() => a))
  },

  // Error Handling
  mapError(f) {
    return createIO(unsafeCoerce({ _tag: "MapError", effect: this, f }))
  },

  tapError(f) {
    return this.mapError((e) => {
      f(e)
      return e
    })
  },

  recover(fallback) {
    return createIO(unsafeCoerce({ _tag: "Recover", effect: this, fallback }))
  },

  recoverWith(f) {
    return createIO(unsafeCoerce({ _tag: "RecoverWith", effect: this, f }))
  },

  fold(onFailure, onSuccess) {
    return createIO(unsafeCoerce({ _tag: "Fold", effect: this, onFailure, onSuccess }))
  },

  match(patterns) {
    return this.fold(patterns.failure, patterns.success)
  },

  catchTag(tag, handler) {
    const f = (e: unknown): IO<Type, Type, Type> => {
      if (typeof e === "object" && e !== null && "_tag" in e && (e as { _tag: unknown })._tag === tag) {
        return unsafeCoerce(handler(unsafeCoerce(e)))
      }
      return unsafeCoerce(IOCompanion.fail(e))
    }
    return createIO(unsafeCoerce({ _tag: "RecoverWith", effect: this, f }))
  },

  catchAll(handler) {
    return this.recoverWith(handler)
  },

  catchDefect(handler) {
    return createIO(unsafeCoerce({ _tag: "CatchDefect", effect: this, f: handler }))
  },

  retry(n) {
    if (n <= 0) return this
    return this.recoverWith(() => this.retry(n - 1))
  },

  retryWithDelay(n, delayMs) {
    if (n <= 0) return this
    return this.recoverWith(() => IOCompanion.sleep(delayMs).flatMap(() => this.retryWithDelay(n - 1, delayMs)))
  },

  retryWhile(opts) {
    const go = (remaining: number, attempt: number): IO<AnyR, AnyE, AnyA> =>
      this.recoverWith((e): IO<AnyR, AnyE, AnyA> => {
        if (remaining <= 0 || !opts.while(e, attempt)) {
          return unsafeCoerce(IOCompanion.fail(e))
        }
        const next = go(remaining - 1, attempt + 1)
        return opts.delayMs !== undefined ? unsafeCoerce(IOCompanion.sleep(opts.delayMs).flatMap(() => next)) : next
      })
    return go(opts.n, 1)
  },

  retryWithBackoff(opts) {
    const factor = opts.factor ?? 2
    const maxMs = opts.maxMs ?? 30_000
    const jitter = opts.jitter ?? true
    const whileFn = opts.while ?? ((): boolean => true)

    const go = (remaining: number, attempt: number): IO<AnyR, AnyE, AnyA> =>
      this.recoverWith((e): IO<AnyR, AnyE, AnyA> => {
        if (remaining <= 0 || !whileFn(e, attempt)) {
          return unsafeCoerce(IOCompanion.fail(e))
        }
        const computed = Math.min(maxMs, opts.baseMs * Math.pow(factor, attempt - 1))
        const delay = jitter ? computed * (0.5 + Math.random() * 0.5) : computed
        const next = go(remaining - 1, attempt + 1)
        return unsafeCoerce(IOCompanion.sleep(delay).flatMap(() => next))
      })
    return go(opts.n, 1)
  },

  repeatUntil(done, opts) {
    if (opts.max <= 0) {
      return unsafeCoerce(IOCompanion.fail(new RepeatExhausted<AnyA>(opts.max)))
    }
    const go = (remaining: number): IO<AnyR, AnyE | RepeatExhausted<AnyA>, AnyA> =>
      this.flatMap((a): IO<AnyR, AnyE | RepeatExhausted<AnyA>, AnyA> => {
        if (done(a)) return unsafeCoerce(IOCompanion.succeed(a))
        if (remaining <= 1) return unsafeCoerce(IOCompanion.fail(new RepeatExhausted<AnyA>(opts.max, a)))
        const next = go(remaining - 1)
        return opts.delayMs !== undefined ? unsafeCoerce(IOCompanion.sleep(opts.delayMs).flatMap(() => next)) : next
      })
    return go(opts.max)
  },

  repeatWhile(cont, opts) {
    return this.repeatUntil((a) => !cont(a), opts)
  },

  // Combinators
  zipRight(that) {
    return this.flatMap(() => that)
  },

  zipLeft(that) {
    return this.flatMap((a) => that.map(() => a))
  },

  zip(that) {
    return this.flatMap((a) => that.map((b) => [a, b] as const))
  },

  flatten() {
    return this.flatMap((inner) => inner)
  },

  // Dependency Injection
  provideContext(context) {
    return createIO(unsafeCoerce({ _tag: "ProvideContext", effect: this, context }))
  },

  provideService(tag, service) {
    const context = ContextCompanion.make(tag, service)
    return createIO(unsafeCoerce({ _tag: "ProvideContext", effect: this, context }))
  },

  provideLayer(layer) {
    // Build the layer and provide its context
    const buildIO: IO<Type, Type, Context<Type>> = unsafeCoerce(
      IOCompanion.async(async () => {
        const inputContext = ContextCompanion.empty()
        return await layer.build(unsafeCoerce(inputContext))
      }),
    )
    const provideFn = (context: Context<Type>): IO<Type, Type, Type> =>
      createIO(unsafeCoerce({ _tag: "ProvideContext", effect: this, context }))
    return unsafeCoerce(buildIO.flatMap(provideFn))
  },

  // Execution. Each run method is generic in its own `this` (`Self & RunnableSelf<Self>`), so
  // its signature is the same on every IO and a union of IOs can call it. The prototype can't
  // relate those parameters to its opaque ones, so `runnable` reads `this` back as the IO it is
  // and each result is coerced to the signature's type.
  async run() {
    return unsafeCoerce(toEither(await runEffect(_fx(runnable(this)), noServices, undefined, undefined)))
  },

  async runOrThrow() {
    return unsafeCoerce(valueOrThrow(await runEffect(_fx(runnable(this)), noServices, undefined, undefined)))
  },

  runSync() {
    return unsafeCoerce(toEither(runEffectSync(_fx(runnable(this)), noServices, undefined)))
  },

  runSyncOrThrow() {
    return unsafeCoerce(valueOrThrow(runEffectSync(_fx(runnable(this)), noServices, undefined)))
  },

  async runExit(options) {
    const signal = options?.signal
    if (!signal) return unsafeCoerce(await runEffect(_fx(runnable(this)), noServices, undefined, undefined))
    // A failure after the abort is reported as the cancellation, as at an interruptOn
    // boundary; a defect stays a defect.
    const exit = await runEffect(_fx(runnable(this)), noServices, signal, undefined)
    return unsafeCoerce(signal.aborted && exit.isFailure() ? Exit.interrupted() : exit)
  },

  async runOption() {
    const exit = await runEffect(_fx(runnable(this)), noServices, undefined, undefined)
    return unsafeCoerce(exit.isSuccess() ? Some(exit.value) : None())
  },

  async runTry() {
    const exit = await runEffect(_fx(runnable(this)), noServices, undefined, undefined)
    if (exit.isSuccess()) {
      return unsafeCoerce(Try(() => exit.value))
    }
    const error = exit.isFailure() ? exit.error : exit.isDie() ? exit.defect : new Error("Effect was interrupted")
    return unsafeCoerce(
      Try(() => {
        throw error
      }),
    )
  },

  runCancellable() {
    const controller = new AbortController()
    return unsafeCoerce({
      result: runnable(this).interruptOn(controller.signal).run(),
      cancel: () => controller.abort(),
    })
  },

  // Utilities
  pipe(f) {
    return f(this)
  },

  delay(ms) {
    return IOCompanion.sleep(ms).flatMap(() => this)
  },

  timeout(ms) {
    return createIO(unsafeCoerce({ _tag: "Timeout", effect: this, duration: ms }))
  },

  timeoutTo(ms, fallback) {
    return createIO(unsafeCoerce({ _tag: "Timeout", effect: this, duration: ms, fallback: { value: fallback } }))
  },

  interruptOn(signal) {
    return createIO(unsafeCoerce({ _tag: "InterruptWhen", effect: this, signal }))
  },

  withSpan(name, attributes = noAttributes) {
    return createIO(unsafeCoerce({ _tag: "WithSpan", effect: this, name, attributes }))
  },

  toString() {
    return `IO(${safeStringify(this[IOEffectKey]._tag)})`
  },

  toJSON() {
    return { _tag: "IO", effect: this[IOEffectKey]._tag }
  },

  [Symbol.iterator]() {
    return yieldOnce(this)
  },
})

/**
 * Creates an IO from an effect. Written by hand: direct field writes are the cheapest way to build
 * a value, and every `map` or `flatMap` builds one.
 */
const createIO = <R extends Type, E extends Type, A extends Type>(effect: IOEffect<R, E, A>): IO<R, E, A> => {
  // The one cast: a prototype checked at the opaque AnyR, AnyE and AnyA works for every R, E and A.
  const io = Object.create(IOProto) as Mutable<IO<R, E, A>>
  // eslint-disable-next-line functional/immutable-data -- fills in the object it just created
  io[IOEffectKey] = effect
  return io
}

/**
 * The typed error of a `Failure`, the only outcome the error operators (`mapError`, `recover`,
 * `recoverWith`, `fold`, and `catchTag`, `catchAll`, `tapError` and `retry` on top of them) handle.
 * A `Die` passes them unchanged, so a crash stays a crash (#659), and so does an `Interrupted`
 * (#243). `catchDefect` is the opt-in for a `Die`.
 *
 * Wrapped in a box rather than returned bare because a `Failure` may legitimately carry
 * `undefined` as its error — `failureOf(exit) === undefined` must mean "not a failure", not "a
 * failure holding `undefined`".
 */
const failureOf = (exit: ExitType<unknown, unknown>): { readonly value: unknown } | undefined =>
  exit._tag === "Failure" ? { value: exit.error } : undefined

/**
 * The defect of a `Die`, the outcome `catchDefect` handles. The sync interpreter leaves out an
 * `UnsupportedSyncOperationError`: it says the effect contains `timeout`, `race` or `sleep`, which
 * have no sync semantics, and handling it would hide that mistake (#246).
 */
const defectOf = (exit: ExitType<unknown, unknown>): { readonly value: unknown } | undefined =>
  exit._tag === "Die" ? { value: exit.defect } : undefined

const syncDefectOf = (exit: ExitType<unknown, unknown>): { readonly value: unknown } | undefined =>
  exit._tag === "Die" && exit.defect instanceof UnsupportedSyncOperationError ? undefined : defectOf(exit)

/**
 * The context a run starts with. A context never changes (`add` and `merge` build new ones), so one
 * serves every run. Building it took about 190 ns, most of a one-step `runSync`.
 */
const noServices: Context<never> = ContextCompanion.empty()

/** The attributes of a `withSpan` given none. */
const noAttributes: SpanAttributes = Object.freeze({})

/** A `withSpan` step, as the interpreters see it. */
type WithSpanEffect<R, E, A> = Extract<IOEffect<R, E, A>, { readonly _tag: "WithSpan" }>

/** The tracer provided to this run, if any. */
const tracerIn = (context: Context<Type>): SpanTracer | undefined => {
  const tracer = context.get(SpanTracer)
  return tracer.isNone() ? undefined : tracer.orThrow()
}

/** The defect for an `IO.async` (or an `IO(...)` thunk that returned a promise) under `runSync`. */
const cannotRunAsync = (): Error => new Error("Cannot run async effect synchronously")

/** The defect for an `IO.service` whose service was never provided. */
const serviceNotFound = (tag: { readonly id: string }): Error => new Error(`Service not found: ${tag.id}`)

/**
 * How `run()` and `runSync()` report an outcome. A typed failure is a `Left`. A defect is thrown
 * as is, and an interruption as an `InterruptedError`, so the `Either` holds only real `E`s.
 */
const toEither = <E extends Type, A extends Type>(exit: ExitType<E, A>): Either<E, A> => {
  if (exit._tag === "Success") return Right(exit.value)
  if (exit._tag === "Failure") return Left(exit.error)
  throw exit._tag === "Die" ? exit.defect : new InterruptedError()
}

/** How `runOrThrow()` and `runSyncOrThrow()` report an outcome: the value, or a throw. */
const valueOrThrow = <E extends Type, A extends Type>(exit: ExitType<E, A>): A => {
  if (exit._tag === "Success") return exit.value
  throw exit._tag === "Failure" ? exit.error : exit._tag === "Die" ? exit.defect : new InterruptedError()
}

/** Runs `step`, turning a throw from it into a `Die`. */
const attemptSync = <E, A>(step: () => ExitType<E, A>): ExitType<E, A> => {
  try {
    return step()
  } catch (e) {
    return Exit.die(e)
  }
}

/** An outcome of any type, as the interpreter loops pass it from step to step. */
type AnyExit = ExitType<unknown, unknown>

/** An effect of any type, as the interpreter loops see it. */
type AnyEffect = IOEffect<Type, Type, Type>

/**
 * A step that runs an inner effect, then does something with its outcome: a `map`'s function, a
 * `flatMap`'s continuation, an error handler. The loops keep these on a stack while the inner
 * effect runs.
 */
type Wrapper = Extract<
  AnyEffect,
  { readonly _tag: "Map" | "FlatMap" | "MapError" | "Recover" | "RecoverWith" | "CatchDefect" | "Fold" }
>

/**
 * A running `IO.gen` body, waiting on the IO it yielded. When that IO succeeds, its value goes back
 * into the generator, which yields the next IO or returns. A failure passes it by, unresumed, as a
 * `flatMap` chain would.
 */
type GenFrame = { readonly _tag: "GenNext"; readonly iterator: Iterator<unknown, unknown, unknown> }

/**
 * The wrappers waiting on their inner effects, each followed by the context it runs in. Two slots
 * a wrapper, in one array, so a step allocates nothing.
 */
type WrapperStack = (Wrapper | GenFrame | Context<Type>)[]

/** The effect of a value a generator yielded. `IO.gen`'s types allow only an IO there. */
const yieldedEffect = (value: unknown): AnyEffect => {
  const effect: unknown =
    typeof value === "object" && value !== null ? (value as Readonly<Record<string, unknown>>)[IOEffectKey] : undefined
  if (typeof effect === "object" && effect !== null && typeof (effect as { _tag?: unknown })._tag === "string") {
    return unsafeCoerce(effect)
  }
  // Only a cast can get here; it becomes a `Die` naming the fix.
  throw new TypeError(
    "IO.gen was yielded a value that isn't an IO. Use `yield*` on an IO; convert an Option, Either or Try first with IO.fromOption, IO.fromEither or IO.fromTry, and wrap a plain value with IO.succeed.",
  )
}

/**
 * The outcome of a step that returned nothing, which only a `SpanTracer` whose `run` doesn't
 * return what its `fn` returns can cause. Without it the loop would run the step again.
 */
const noOutcome = (): AnyExit =>
  Exit.die(new TypeError("A step produced no outcome: a SpanTracer's run must return what its fn returns"))

/**
 * Interprets and runs an effect synchronously, and returns its Exit.
 *
 * It classifies outcomes as the async interpreter does, so `runSync()` can tell a typed failure
 * from a defect. A throw from a `Sync` thunk or a callback is a `Die`; a throw from an `IO(...)`
 * thunk is a `Failure`, because that constructor declares `E = unknown`. What it can't run (an
 * `IO.async`, `timeout`, `race`, `sleep`) is a `Die` too. It has no signal to watch, so
 * `interruptOn` only sees a signal that was already aborted.
 *
 * It is a loop, not a recursion (#560, IO overflows the stack on chains of 10,000 steps). Going
 * in, each wrapper goes on a stack and its inner effect runs next. Coming out, each wrapper takes
 * the outcome, until one, such as a `flatMap`, starts a new effect. So a chain's length is bounded
 * by memory, not by the call stack. Only `bracket`, `all`, `withSpan` and `interruptOn` run their
 * inner effects in a nested loop.
 */
const runEffectSync = <R extends Type, E extends Type, A extends Type>(
  effect: IOEffect<R, E, A>,
  context: Context<R>,
  span: unknown,
): ExitType<E, A> => {
  /* eslint-disable functional/no-let -- the loop's current effect, context and outcome */
  const stack: WrapperStack = []
  let fx: AnyEffect = unsafeCoerce(effect)
  let ctx: Context<Type> = unsafeCoerce(context)
  let exit: AnyExit | undefined = undefined
  /* eslint-enable functional/no-let */
  for (;;) {
    if (exit === undefined) {
      try {
        switch (fx._tag) {
          case "Map":
          case "FlatMap":
          case "MapError":
          case "Recover":
          case "RecoverWith":
          case "CatchDefect":
          case "Fold":
            stack.push(fx, ctx)
            fx = _fx(fx.effect)
            continue
          case "ProvideContext":
            ctx = ctx.merge(fx.context)
            fx = _fx(fx.effect)
            continue
          case "Gen": {
            const iterator = callAlone0(fx.start)
            const first = iterator.next(undefined)
            if (first.done === true) {
              exit = Exit.succeed(first.value)
              continue
            }
            stack.push({ _tag: "GenNext", iterator }, ctx)
            fx = yieldedEffect(first.value)
            continue
          }
          default:
            exit = runLeafSync(fx, ctx, span) ?? noOutcome()
            continue
        }
      } catch (e) {
        // A step that isn't an IO, such as a `flatMap` callback returning a plain value: reading
        // it throws. It becomes a `Die`, so the `recover` and `fold` steps waiting on it see it.
        exit = Exit.die(e)
        continue
      }
    }
    if (stack.length === 0) return unsafeCoerce(exit)
    const wrapperContext = stack.pop() as Context<Type>
    const wrapper = stack.pop() as Wrapper | GenFrame
    try {
      switch (wrapper._tag) {
        case "Map":
          if (exit._tag === "Success") exit = Exit.succeed(callAlone1(wrapper.f, exit.value))
          break
        case "FlatMap":
          if (exit._tag === "Success") {
            fx = _fx(callAlone1(wrapper.f, exit.value))
            ctx = wrapperContext
            exit = undefined
          }
          break
        case "MapError": {
          const channel = failureOf(exit)
          if (channel) exit = Exit.fail(callAlone1(wrapper.f, channel.value))
          break
        }
        case "Recover":
          if (failureOf(exit)) exit = Exit.succeed(wrapper.fallback)
          break
        case "RecoverWith": {
          const channel = failureOf(exit)
          if (channel) {
            fx = _fx(callAlone1(wrapper.f, channel.value))
            ctx = wrapperContext
            exit = undefined
          }
          break
        }
        case "CatchDefect": {
          const defect = syncDefectOf(exit)
          if (defect) {
            fx = _fx(callAlone1(wrapper.f, defect.value))
            ctx = wrapperContext
            exit = undefined
          }
          break
        }
        case "Fold": {
          const channel = failureOf(exit)
          if (channel) exit = Exit.succeed(callAlone1(wrapper.onFailure, channel.value))
          else if (exit._tag === "Success") exit = Exit.succeed(callAlone1(wrapper.onSuccess, exit.value))
          break
        }
        case "GenNext":
          if (exit._tag === "Success") {
            const step = wrapper.iterator.next(exit.value)
            if (step.done === true) {
              exit = Exit.succeed(step.value)
            } else {
              stack.push(wrapper, wrapperContext)
              fx = yieldedEffect(step.value)
              ctx = wrapperContext
              exit = undefined
            }
          }
          break
      }
    } catch (e) {
      // A throw out of a callback the type system said could not produce an `E`.
      exit = Exit.die(e)
    }
  }
}

/** Runs a step of {@link runEffectSync} that isn't a wrapper, to its outcome. */
const runLeafSync = (effect: AnyEffect, context: Context<Type>, span: unknown): AnyExit => {
  try {
    switch (effect._tag) {
      case "Succeed":
        return Exit.succeed(effect.value)
      case "Fail":
        return Exit.fail(effect.error)
      case "Die":
        return Exit.die(effect.defect)
      case "Sync":
        return Exit.succeed(callAlone0(effect.thunk))
      case "Async":
        return Exit.die(cannotRunAsync())
      case "Auto":
        return runAutoSync(effect.thunk)
      case "Service": {
        const service = context.get(effect.tag)
        return service.isNone() ? Exit.die(serviceNotFound(effect.tag)) : Exit.succeed(service.orThrow())
      }
      case "Interrupt":
        return Exit.interrupted()
      case "Bracket": {
        const acquireExit = runEffectSync(_fx(effect.acquire), context, span)
        if (!acquireExit.isSuccess()) return acquireExit
        const resource = acquireExit.value
        const useExit = attemptSync(() => runEffectSync(_fx(callAlone1(effect.use, resource)), context, span))
        const releaseExit = runEffectSync(_fx(callAlone1(effect.release, resource)), context, span)
        // A failed release replaces the outcome, as a throwing `finally` would.
        return releaseExit.isSuccess() ? useExit : releaseExit
      }
      case "BracketExit": {
        const acquireExit = runEffectSync(_fx(effect.acquire), context, span)
        if (!acquireExit.isSuccess()) return acquireExit
        const resource = acquireExit.value
        const useExit = attemptSync(() => runEffectSync(_fx(callAlone1(effect.use, resource)), context, span))
        const releaseExit = runEffectSync(_fx(callAlone2(effect.release, resource, useExit)), context, span)
        return releaseExit.isSuccess() ? useExit : releaseExit
      }
      case "All":
        // A synchronous run has no concurrency to offer: running in order gives the same results.
        return runAllSync(effect.effects, context, span)
      case "Race":
        return Exit.die(new UnsupportedSyncOperationError("race"))
      case "Timeout":
        return Exit.die(new UnsupportedSyncOperationError("timeout"))
      case "Sleep":
        return Exit.die(new UnsupportedSyncOperationError("sleep"))
      case "WithSpan":
        return runWithSpanSync(effect, context, span)
      case "InterruptWhen": {
        // A synchronous run can't observe an abort from outside while it runs, so only a
        // signal that is already aborted here counts. An `IO.interrupt()` inside the region
        // becomes the region's typed failure, matching the async interpreter.
        if (effect.signal.aborted) return Exit.fail(new InterruptedError())
        const exit = runEffectSync(_fx(effect.effect), context, span)
        return exit.isInterrupted() ? Exit.fail(new InterruptedError()) : exit
      }
      default:
        // The loop handles the wrappers and `ProvideContext` itself.
        return Exit.die(new Error(`Unexpected step: ${effect._tag}`))
    }
  } catch (e) {
    // A throw out of a `Sync` thunk or a callback the type system said could not produce an `E`.
    return Exit.die(e)
  }
}

/** An `IO(...)` thunk under `runSync`: it declares `E = unknown`, so a throw is a typed failure. */
const runAutoSync = <A>(thunk: () => A | Promise<A>): ExitType<unknown, A> => {
  try {
    const result = thunk()
    return result instanceof Promise ? Exit.die(cannotRunAsync()) : Exit.succeed(result)
  } catch (e) {
    return Exit.fail(e)
  }
}

/**
 * `withSpan` under `runSync`. `start`, `run` and `end` are synchronous, so it works as it does
 * under `run()`. `end` runs exactly once, even if the tracer's `run` throws.
 */
const runWithSpanSync = <R extends Type, E extends Type, A extends Type>(
  effect: WithSpanEffect<R, E, A>,
  context: Context<R>,
  parent: unknown,
): ExitType<E, A> => {
  const tracer = tracerIn(context)
  if (!tracer) return runEffectSync(_fx(effect.effect), context, parent)
  const span = tracer.start(effect.name, effect.attributes, parent)
  const exit = attemptSync(() => tracer.run(span, () => runEffectSync(_fx(effect.effect), context, span)))
  tracer.end(span, exit)
  return exit
}

/** `IO.all` under `runSync`: in order, stopping at the first effect that doesn't succeed. */
const runAllSync = <R extends Type, E extends Type>(
  effects: readonly IO<R, E, unknown>[],
  context: Context<R>,
  span: unknown,
): ExitType<E, readonly unknown[]> => {
  const results: unknown[] = []
  for (const child of effects) {
    const exit = runEffectSync(_fx(child), context, span)
    if (!exit.isSuccess()) return unsafeCoerce(exit)
    results.push(exit.value)
  }
  return Exit.succeed(results)
}

/**
 * In a cancelled `interruptOn` region, error handlers don't run: a failure becomes the
 * cancellation, so a `recover` can't turn an aborted request into a fallback value. A defect
 * passes through unchanged, so a bug that lands after the abort stays visible.
 * `undefined` while the region is live, meaning the handler should run.
 */
const skipHandlerWhenCancelled = <E, A>(
  exit: ExitType<unknown, unknown>,
  cancelled: boolean,
): ExitType<E, A> | undefined => {
  if (!cancelled) return undefined
  return exit.isDie() ? unsafeCoerce(exit) : Exit.interrupted()
}

/**
 * What an `interruptOn` region reports when its effect ends.
 *
 * - Success and Die pass through: finished work stands, and a bug stays a bug.
 * - If an enclosing region was cancelled, the outcome stays (or becomes) `Interrupted`, so it
 *   keeps propagating as control flow and no `recover` between the two boundaries can catch
 *   it. The enclosing region's boundary converts it.
 * - If this region's signal fired, a failure or interruption becomes a typed
 *   `InterruptedError`: an abort that surfaced as a rejected `fetch` reports as the
 *   cancellation it was, not as a network error.
 * - An `IO.interrupt()` inside the region becomes the typed failure too.
 * - Any other failure is genuine and returned as is.
 */
const regionOutcome = <E, A>(
  exit: ExitType<E, A>,
  signal: AbortSignal,
  outerCancelled: boolean,
): ExitType<E | InterruptedError, A> => {
  if (exit.isSuccess() || exit.isDie()) return exit
  if (outerCancelled) return Exit.interrupted()
  if (exit.isInterrupted() || signal.aborted) return Exit.fail(new InterruptedError())
  return exit
}

/**
 * Interprets and runs an effect asynchronously.
 *
 * `interruption` is the abort signal of the enclosing `interruptOn` region(s). It is checked
 * before every step and before every user callback, so a cancelled region starts no new work,
 * and an `IO.async` thunk receives it so a `fetch` can pass it on. `undefined` means
 * uninterruptible: the default, so an effect with no region runs exactly as before. `bracket`
 * acquire and release always run with `undefined` (masked); checking there would let a
 * cancelled region skip its own release and leak the resource.
 *
 * Like {@link runEffectSync}, it is a loop over a stack of wrappers, not a recursion (#560, IO
 * overflows the stack on chains of 10,000 steps). It awaits only a step that returns a promise,
 * so synchronous steps run back to back. It never rejects.
 */
const runEffect = async <R extends Type, E extends Type, A extends Type>(
  effect: IOEffect<R, E, A>,
  context: Context<R>,
  interruption: AbortSignal | undefined,
  span: unknown,
): Promise<ExitType<E, A>> => {
  /* eslint-disable functional/no-let -- the loop's current effect, context and outcome */
  const stack: WrapperStack = []
  let fx: AnyEffect = unsafeCoerce(effect)
  let ctx: Context<Type> = unsafeCoerce(context)
  let exit: AnyExit | undefined = undefined
  /* eslint-enable functional/no-let */
  const cancelled = (): boolean => interruption?.aborted ?? false
  for (;;) {
    if (exit === undefined) {
      if (cancelled()) {
        exit = Exit.interrupted()
        continue
      }
      try {
        switch (fx._tag) {
          case "Map":
          case "FlatMap":
          case "MapError":
          case "Recover":
          case "RecoverWith":
          case "CatchDefect":
          case "Fold":
            stack.push(fx, ctx)
            fx = _fx(fx.effect)
            continue
          case "ProvideContext":
            ctx = ctx.merge(fx.context)
            fx = _fx(fx.effect)
            continue
          case "Gen": {
            const iterator = callAlone0(fx.start)
            const first = iterator.next(undefined)
            if (first.done === true) {
              // A body that aborts its own region before returning ends interrupted, as a
              // `flatMap` continuation's result would.
              exit = cancelled() ? Exit.interrupted() : Exit.succeed(first.value)
              continue
            }
            stack.push({ _tag: "GenNext", iterator }, ctx)
            fx = yieldedEffect(first.value)
            continue
          }
          default: {
            const out = runLeaf(fx, ctx, interruption, span)
            exit = (out instanceof Promise ? await out : out) ?? noOutcome()
            continue
          }
        }
      } catch (e) {
        // As in runEffectSync: a step that isn't an IO becomes a `Die`. This also keeps the
        // promise from rejecting, which `race`, `timeout` and `all` rely on.
        exit = Exit.die(e)
        continue
      }
    }
    if (stack.length === 0) return unsafeCoerce(exit)
    const wrapperContext = stack.pop() as Context<Type>
    const wrapper = stack.pop() as Wrapper | GenFrame
    try {
      switch (wrapper._tag) {
        case "Map":
          if (exit._tag === "Success")
            exit = cancelled() ? Exit.interrupted() : Exit.succeed(callAlone1(wrapper.f, exit.value))
          break
        case "FlatMap":
          if (exit._tag === "Success") {
            if (cancelled()) {
              exit = Exit.interrupted()
            } else {
              fx = _fx(callAlone1(wrapper.f, exit.value))
              ctx = wrapperContext
              exit = undefined
            }
          }
          break
        case "MapError": {
          const channel = failureOf(exit)
          // Only a `Failure` is mapped; a `Die` passes unchanged (#659).
          if (channel)
            exit = skipHandlerWhenCancelled(exit, cancelled()) ?? Exit.fail(callAlone1(wrapper.f, channel.value))
          break
        }
        case "Recover":
          // Only something in the error channel is recoverable. Success passes through, and
          // so does Interrupted — interruption is control flow, not a domain error, so a
          // fallback must never convert a cancelled effect into a successful value.
          if (failureOf(exit)) exit = skipHandlerWhenCancelled(exit, cancelled()) ?? Exit.succeed(wrapper.fallback)
          break
        case "RecoverWith": {
          const channel = failureOf(exit)
          if (channel) {
            const skipped = skipHandlerWhenCancelled<unknown, unknown>(exit, cancelled())
            if (skipped) {
              exit = skipped
            } else {
              fx = _fx(callAlone1(wrapper.f, channel.value))
              ctx = wrapperContext
              exit = undefined
            }
          }
          break
        }
        case "CatchDefect": {
          const defect = defectOf(exit)
          if (defect) {
            const skipped = skipHandlerWhenCancelled<unknown, unknown>(exit, cancelled())
            if (skipped) {
              exit = skipped
            } else {
              fx = _fx(callAlone1(wrapper.f, defect.value))
              ctx = wrapperContext
              exit = undefined
            }
          }
          break
        }
        case "Fold": {
          const channel = failureOf(exit)
          if (channel) {
            exit =
              skipHandlerWhenCancelled(exit, cancelled()) ?? Exit.succeed(callAlone1(wrapper.onFailure, channel.value))
          } else if (exit._tag === "Success") {
            exit = cancelled() ? Exit.interrupted() : Exit.succeed(callAlone1(wrapper.onSuccess, exit.value))
          }
          break
        }
        case "GenNext":
          if (exit._tag === "Success") {
            if (cancelled()) {
              exit = Exit.interrupted()
            } else {
              const step = wrapper.iterator.next(exit.value)
              if (step.done === true) {
                exit = cancelled() ? Exit.interrupted() : Exit.succeed(step.value)
              } else {
                stack.push(wrapper, wrapperContext)
                fx = yieldedEffect(step.value)
                ctx = wrapperContext
                exit = undefined
              }
            }
          }
          break
      }
    } catch (e) {
      // A throw out of a `map` / `flatMap` / `mapError` function or a `Fold` handler, which the
      // type system said could not produce an `E`.
      exit = Exit.die(e)
    }
  }
}

/** A promise of an outcome, with a rejection turned into a `Die`. */
const orDie = (outcome: Promise<AnyExit>): Promise<AnyExit> => outcome.catch((e: unknown) => Exit.die(e))

/**
 * Starts a step that runs its inner effect in a nested loop (`bracket`, `race`, `timeout`,
 * `interruptOn`, `withSpan`, `all`) on a fresh call stack, one microtask later, and turns a
 * rejection into a `Die`. The loop awaits nothing else between synchronous steps, so without this
 * each nested level would add to the stack, and a few hundred levels of `withSpan` or `race`
 * would overflow it.
 */
const onFreshStack = (start: () => Promise<AnyExit>, interruption: AbortSignal | undefined): Promise<AnyExit> =>
  // The region may be cancelled in that microtask; check again, so a cancelled region starts no
  // new work, as the loop's own check before every step promises.
  orDie(Promise.resolve().then(() => (interruption?.aborted ? Exit.interrupted() : start())))

/**
 * Runs a step of {@link runEffect} that isn't a wrapper. A step that has to wait returns a promise
 * of its outcome, which never rejects; any other step returns its outcome.
 */
const runLeaf = (
  effect: AnyEffect,
  context: Context<Type>,
  interruption: AbortSignal | undefined,
  span: unknown,
): AnyExit | Promise<AnyExit> => {
  try {
    switch (effect._tag) {
      case "Succeed":
        return Exit.succeed(effect.value)
      case "Fail":
        return Exit.fail(effect.error)
      case "Die":
        return Exit.die(effect.defect)
      case "Sync":
        // `IO.sync` is `IO<never, never, A>` — a throw here cannot be an `E`, so it falls
        // to the outer catch and becomes a defect.
        return Exit.succeed(callAlone0(effect.thunk))
      case "Async":
        return runAsyncThunk(effect.thunk, interruption)
      case "Auto": {
        // Same reasoning as `Async` — the `IO(...)` constructor also declares `E = unknown`.
        try {
          const result = callAlone0(effect.thunk)
          return result instanceof Promise
            ? result.then(
                (value: unknown) => Exit.succeed(value),
                (e: unknown) => Exit.fail(e),
              )
            : Exit.succeed(result)
        } catch (e) {
          return Exit.fail(e)
        }
      }
      case "Service": {
        const service = context.get(effect.tag)
        return service.isNone() ? Exit.die(serviceNotFound(effect.tag)) : Exit.succeed(service.orThrow())
      }
      case "Interrupt":
        return Exit.interrupted()
      case "Sleep":
        return sleep(effect.duration, interruption)
      case "Bracket":
        return onFreshStack(() => runBracket(effect, context, interruption, span), interruption)
      case "BracketExit":
        return onFreshStack(() => runBracketExit(effect, context, interruption, span), interruption)
      case "Race":
        if (effect.effects.length === 0) return Exit.die(new Error("No effects to race"))
        return onFreshStack(() => runRace(effect.effects, context, interruption, span), interruption)
      case "Timeout":
        return onFreshStack(
          () => runTimeout(effect.effect, effect.duration, effect.fallback, context, interruption, span),
          interruption,
        )
      case "InterruptWhen":
        return onFreshStack(() => runRegion(effect, context, interruption, span), interruption)
      case "WithSpan":
        return onFreshStack(() => runWithSpan(effect, context, interruption, span), interruption)
      case "All":
        return onFreshStack(() => runAll(effect.effects, effect.concurrency, context, interruption, span), interruption)
      default:
        // The loop handles the wrappers and `ProvideContext` itself.
        return Exit.die(new Error(`Unexpected step: ${effect._tag}`))
    }
  } catch (e) {
    // A throw out of a `Sync` thunk, which the type system said could not produce an `E`.
    // `Async` and `Auto` rejections are caught at their own cases, because those constructors
    // *do* declare `E = unknown`.
    return Exit.die(e)
  }
}

/**
 * An `IO.async` thunk. `IO.async` is `IO<never, unknown, A>`: a rejection *is* the declared error
 * channel, not a defect. `IO.tryPromise` is `async(...).mapError(catch)`, and a `Die` would sail
 * past `MapError`'s error-channel branch, leaving the `catch` handler never invoked.
 */
const runAsyncThunk = async (
  thunk: (signal?: AbortSignal) => Promise<unknown>,
  interruption: AbortSignal | undefined,
): Promise<AnyExit> => {
  try {
    return Exit.succeed(await thunk(interruption))
  } catch (e) {
    return Exit.fail(e)
  }
}

type BracketEffect = Extract<IOEffect<Type, Type, Type>, { readonly _tag: "Bracket" }>
type BracketExitEffect = Extract<IOEffect<Type, Type, Type>, { readonly _tag: "BracketExit" }>
type InterruptWhenEffect = Extract<IOEffect<Type, Type, Type>, { readonly _tag: "InterruptWhen" }>

/**
 * A `bracket`'s use step: interrupted at once in a cancelled region, and a `Die` when `use` itself
 * throws, so the release still runs.
 */
const runUse = async (
  use: () => IO<Type, Type, Type>,
  context: Context<Type>,
  interruption: AbortSignal | undefined,
  span: unknown,
): Promise<AnyExit> => {
  if (interruption?.aborted) return Exit.interrupted()
  try {
    return await runEffect(_fx(use()), context, interruption, span)
  } catch (e) {
    return Exit.die(e)
  }
}

/** `bracket`. Acquire and release are masked (no `interruption`): see the runEffect doc. */
const runBracket = async (
  effect: BracketEffect,
  context: Context<Type>,
  interruption: AbortSignal | undefined,
  span: unknown,
): Promise<AnyExit> => {
  try {
    const acquireExit = await runEffect(_fx(effect.acquire), context, undefined, span)
    if (!acquireExit.isSuccess()) return acquireExit
    const resource = acquireExit.value
    const useExit = await runUse(() => callAlone1(effect.use, resource), context, interruption, span)
    // Release always runs, even if use fails or the region was cancelled. A failed release
    // replaces the outcome, as a throwing `finally` would, and as under `runSync`.
    const releaseExit = await runEffect(_fx(callAlone1(effect.release, resource)), context, undefined, span)
    return releaseExit.isSuccess() ? useExit : releaseExit
  } catch (e) {
    return Exit.die(e)
  }
}

/** `bracketExit`: like {@link runBracket}, and release receives the use step's Exit. */
const runBracketExit = async (
  effect: BracketExitEffect,
  context: Context<Type>,
  interruption: AbortSignal | undefined,
  span: unknown,
): Promise<AnyExit> => {
  try {
    const acquireExit = await runEffect(_fx(effect.acquire), context, undefined, span)
    if (!acquireExit.isSuccess()) return acquireExit
    const resource = acquireExit.value
    const useExit = await runUse(() => callAlone1(effect.use, resource), context, interruption, span)
    // Release always runs (masked, like acquire) and receives the use-step's Exit. A failed
    // release replaces the outcome, as in `bracket`.
    const releaseExit = await runEffect(_fx(callAlone2(effect.release, resource, useExit)), context, undefined, span)
    return releaseExit.isSuccess() ? useExit : releaseExit
  } catch (e) {
    return Exit.die(e)
  }
}

/** `interruptOn`: runs the effect under its own signal joined to the enclosing one. */
const runRegion = async (
  effect: InterruptWhenEffect,
  context: Context<Type>,
  interruption: AbortSignal | undefined,
  span: unknown,
): Promise<AnyExit> => {
  const { signal } = effect
  const region = anySignal([interruption, signal])
  try {
    const exit = await runEffect(_fx(effect.effect), context, region.signal, span)
    return regionOutcome(exit, signal, interruption?.aborted ?? false)
  } catch (e) {
    return Exit.die(e)
  } finally {
    region.dispose()
  }
}

/**
 * Runs a `withSpan` body inside its span.
 *
 * The span is the body's `span` argument, so a `withSpan` inside it nests under it. It travels
 * with the interpreter's arguments, never in the `Context`, which every run shares: two runs at
 * once can't see each other's span. The tracer's `run` makes it active for everything the body
 * runs, and `end` runs exactly once, when the body settles. `runEffect` never rejects, so only a
 * throw from the tracer itself can skip the body; that becomes a `Die`.
 */
const runWithSpan = async <R extends Type, E extends Type, A extends Type>(
  effect: WithSpanEffect<R, E, A>,
  context: Context<R>,
  interruption: AbortSignal | undefined,
  parent: unknown,
): Promise<ExitType<E, A>> => {
  const tracer = tracerIn(context)
  if (!tracer) return runEffect(_fx(effect.effect), context, interruption, parent)
  const span = tracer.start(effect.name, effect.attributes, parent)
  const exit = await settle(() => tracer.run(span, () => runEffect(_fx(effect.effect), context, interruption, span)))
  tracer.end(span, spanOutcome(exit, interruption))
  return exit
}

/** Awaits `run`, turning a throw or a rejection into a `Die`. */
const settle = async <E, A>(run: () => Promise<ExitType<E, A>>): Promise<ExitType<E, A>> => {
  try {
    return await run()
  } catch (e) {
    return Exit.die(e)
  }
}

/**
 * The outcome a span closes with. A failure after the run's signal aborted is the cancellation
 * surfacing, such as a `race` loser's aborted `fetch`, so it closes as interrupted. The body's
 * own result is unchanged.
 */
const spanOutcome = <E, A>(exit: ExitType<E, A>, interruption: AbortSignal | undefined): ExitType<E, A> =>
  exit.isFailure() && interruption?.aborted === true ? Exit.interrupted() : exit

/**
 * Waits `duration` ms, or forever for `Infinity`. An abort of `signal` ends the wait at once as
 * `Interrupted` and clears the timer; a wait that ends normally detaches from `signal`, so a
 * long-lived signal doesn't collect a listener per sleep. No timer is set for `Infinity`:
 * `setTimeout` fires an out-of-range delay almost at once.
 */
const sleep = (duration: number, signal: AbortSignal | undefined): Promise<ExitType<never, void>> =>
  new Promise((resolve) => {
    const timer =
      duration === Infinity
        ? undefined
        : setTimeout(() => {
            signal?.removeEventListener("abort", onAbort)
            resolve(Exit.succeed(undefined))
          }, duration)
    function onAbort(): void {
      clearTimeout(timer)
      resolve(Exit.interrupted())
    }
    signal?.addEventListener("abort", onAbort, { once: true })
  })

/**
 * Runs `effects` at once; the first to settle, success or failure, is the result.
 *
 * Each child gets its own abort signal, joined to the enclosing one. When the first child
 * settles, the others are aborted and `runRace` returns without waiting for them. The winner's
 * signal stays live, so a `fetch` body it returned can still be read. A loser's `bracket` release
 * runs when the loser settles; `runEffect` never rejects, so a detached loser can't become an
 * unhandled rejection.
 */
const runRace = <R extends Type, E extends Type, A extends Type>(
  effects: readonly IO<R, E, A>[],
  context: Context<R>,
  interruption: AbortSignal | undefined,
  span: unknown,
): Promise<ExitType<E, A>> => {
  const children = effects.map(() => {
    const own = new AbortController()
    return { own, scope: anySignal([interruption, own.signal]) }
  })
  const state = { settled: false }
  return new Promise((resolve) => {
    effects.forEach((child, index) => {
      void runEffect(_fx(child), context, children[index]!.scope.signal, span).then((exit) => {
        if (state.settled) return
        state.settled = true
        children.forEach(({ own, scope }, other) => {
          if (other !== index) own.abort()
          scope.dispose()
        })
        resolve(exit)
      })
    })
  })
}

/**
 * Runs `effect` against a deadline of `duration` ms.
 *
 * If the effect settles first, the timer is cleared and the effect's signal stays live. If the
 * deadline comes first, the effect is aborted and the result is a `TimeoutError` at once, or
 * `timeoutTo`'s fallback, without waiting for the effect to stop; its `bracket` release runs,
 * detached, when it settles.
 */
const runTimeout = <R extends Type, E extends Type, A extends Type>(
  effect: IO<R, E, A>,
  duration: number,
  fallback: { readonly value: A } | undefined,
  context: Context<R>,
  interruption: AbortSignal | undefined,
  span: unknown,
): Promise<ExitType<E | TimeoutError, A>> => {
  const own = new AbortController()
  const scope = anySignal([interruption, own.signal])
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      own.abort()
      scope.dispose()
      resolve(
        fallback === undefined
          ? Exit.fail(new TimeoutError(duration))
          : // A cancelled run doesn't take timeoutTo's fallback, as recover skips its handler then.
            interruption?.aborted === true
            ? Exit.interrupted()
            : Exit.succeed(fallback.value),
      )
    }, duration)
    void runEffect(_fx(effect), context, scope.signal, span).then((exit) => {
      clearTimeout(timer)
      scope.dispose()
      resolve(exit)
    })
  })
}

/**
 * Runs `effects` with at most `concurrency` in flight and collects the results in input order.
 *
 * Fail-fast: the first child that doesn't succeed is the result, at once. Its siblings are
 * interrupted (they start no new step, and an `IO.async` thunk sees its signal abort), but
 * `runAll` doesn't wait for them, so a promise that ignores its signal can't hold the result.
 * A sibling's `bracket` release still runs when it settles; `runEffect` never rejects, so a
 * detached sibling can't become an unhandled rejection.
 */
const runAll = <R extends Type, E extends Type>(
  effects: readonly IO<R, E, unknown>[],
  concurrency: Concurrency,
  context: Context<R>,
  interruption: AbortSignal | undefined,
  span: unknown,
): Promise<ExitType<E, readonly unknown[]>> => {
  if (effects.length === 0) return Promise.resolve(Exit.succeed([]))
  const siblings = new AbortController()
  const scope = anySignal([interruption, siblings.signal])
  const results: unknown[] = new Array(effects.length)
  const state = { next: 0, succeeded: 0, settled: false }
  return new Promise((resolve) => {
    // Only a failure aborts the siblings. After success the thunks' signal must stay live: a
    // `fetch` response body handed out as a result is still read through it.
    const finish = (exit: ExitType<E, readonly unknown[]>): void => {
      state.settled = true
      if (!exit.isSuccess()) siblings.abort()
      scope.dispose()
      resolve(exit)
    }
    const start = (): void => {
      if (state.settled || state.next >= effects.length) return
      const index = state.next
      state.next = index + 1
      void runEffect(_fx(effects[index]!), context, scope.signal, span).then((exit) => {
        if (state.settled) return
        if (!exit.isSuccess()) {
          finish(unsafeCoerce(exit))
          return
        }
        results[index] = exit.value
        state.succeeded = state.succeeded + 1
        if (state.succeeded === effects.length) finish(Exit.succeed(results))
        else start()
      })
    }
    Array.from({ length: workerCount(concurrency, effects.length) }).forEach(start)
  })
}

// ============================================
// Companion Object
// ============================================

/**
 * IO companion methods for constructing effects
 */
const IOCompanion = {
  // ============================================
  // Constructors
  // ============================================

  /**
   * Creates an IO from a synchronous thunk.
   * The function is not executed until the IO is run.
   */
  sync: <A extends Type>(f: () => A): IO<never, never, A> => createIO({ _tag: "Sync", thunk: f }),

  /**
   * Creates an IO that succeeds with the given value.
   */
  succeed: <A extends Type>(value: A): IO<never, never, A> => createIO({ _tag: "Succeed", value }),

  /**
   * Creates an IO that fails with the given error.
   */
  fail: <E extends Type>(error: E): IO<never, E, never> => createIO({ _tag: "Fail", error }),

  /**
   * Creates an IO that dies with an unrecoverable defect.
   */
  die: (defect: unknown): IO<never, never, never> => createIO({ _tag: "Die", defect }),

  /**
   * Creates an IO from an async thunk.
   * The Promise is not created until the IO is run.
   *
   * Inside an `interruptOn` region (or `runCancellable`, or `runExit({ signal })`), the thunk
   * receives the region's abort signal; pass it to `fetch` and the request stops when the run is
   * cancelled. Inside `race`, `timeout` or an `IO.all` with more than one effect in flight, it
   * always receives a signal, which aborts when the combinator stops it. Elsewhere it receives
   * `undefined`. A function whose first parameter
   * is for something else but accepts any value (`(input?: unknown) => load(input)`) compiles and
   * receives the signal there, so wrap it: `IO.async(() => load())`.
   */
  async: <A extends Type>(f: (signal?: AbortSignal) => Promise<A>): IO<never, unknown, A> =>
    createIO(unsafeCoerce({ _tag: "Async", thunk: f })),

  /**
   * Creates an IO from a Promise with error handling.
   * `try` receives the region's abort signal, as `IO.async`'s thunk does.
   */
  tryPromise: <A extends Type, E extends Type>(opts: {
    readonly try: (signal?: AbortSignal) => Promise<A>
    readonly catch: (error: unknown) => E
  }): IO<never, E, A> => createIO<never, unknown, A>({ _tag: "Async", thunk: opts.try }).mapError(opts.catch),

  /**
   * Creates an IO from a function that might throw.
   */
  tryCatch: <A extends Type, E extends Type>(f: () => A, onError: (error: unknown) => E): IO<never, E, A> =>
    IOCompanion.sync((): Either<E, A> => {
      try {
        return Right(f())
      } catch (e) {
        return Left(onError(e))
      }
    }).flatMap((either) => IOCompanion.fromEither(either)),

  // ============================================
  // Lifting Functions
  // ============================================

  /**
   * Lifts a synchronous function into an IO-returning function.
   */
  liftSync:
    <Args extends unknown[], A extends Type>(f: (...args: Args) => A) =>
    (...args: Args): IO<never, never, A> =>
      IOCompanion.sync(() => f(...args)),

  /**
   * Lifts a Promise-returning function into an IO-returning function.
   */
  liftPromise:
    <Args extends unknown[], A extends Type>(f: (...args: Args) => Promise<A>) =>
    (...args: Args): IO<never, unknown, A> =>
      IOCompanion.async(() => f(...args)),

  // ============================================
  // Integration with Other Types
  // ============================================

  /**
   * Creates an IO from an Either.
   */
  fromEither: <E extends Type, A extends Type>(either: Either<E, A>): IO<never, E, A> =>
    unsafeCoerce(either.isRight() ? IOCompanion.succeed(either.value as A) : IOCompanion.fail(either.value as E)),

  /**
   * Lifts an async function that returns `Either<E, A>` into `IO<never, E, A>`, keeping `E` typed.
   * The promise is not created until the IO is run. As with `IO.async`, the function receives the
   * run's abort signal when available. Pass it on to the request so cancellation stops the work.
   * A function whose first parameter is for something else but accepts any value
   * (`(input?: unknown) => load(input)`) compiles and receives the signal there, so wrap it:
   * `IO.fromPromiseEither(() => load())`.
   *
   * A Left becomes a failure in the E channel. A rejected promise is a defect by default (the function
   * is not expected to throw); pass `onReject` to map rejections into the error channel instead.
   *
   * @example
   * ```typescript
   * const save = (row: Row): Promise<Either<SaveError, Saved>> => ...
   *
   * IO.forEach(rows, (row) => IO.fromPromiseEither(() => save(row))).run()
   * // Promise<Either<SaveError, readonly Saved[]>>, in order, stopping at the first Left
   * ```
   */
  fromPromiseEither: <E extends Type, A extends Type, E2 extends Type = never>(
    f: (signal?: AbortSignal) => PromiseLike<Either<E, A>>,
    onReject?: (error: unknown) => E2,
  ): IO<never, E | E2, A> => {
    const lifted = IOCompanion.async(async (signal) => f(signal))
    const settled: IO<never, E2, Either<E, A>> = onReject
      ? lifted.mapError(onReject)
      : lifted.recoverWith((defect) => IOCompanion.die(defect))
    return settled.flatMap((either) => IOCompanion.fromEither(either))
  },

  /**
   * Creates an IO from an Option.
   */
  fromOption: <A extends Type>(option: Option<A>): IO<never, void, A> =>
    unsafeCoerce(option.isSome() ? IOCompanion.succeed(option.value) : IOCompanion.fail(undefined as void)),

  /**
   * Creates an IO from an Option with custom error.
   */
  fromOptionOrFail: <E extends Type, A extends Type>(option: Option<A>, onNone: () => E): IO<never, E, A> =>
    unsafeCoerce(option.isSome() ? IOCompanion.succeed(option.value) : IOCompanion.fail(onNone())),

  /**
   * Creates an IO from a Try.
   */
  fromTry: <A extends Type>(t: ReturnType<typeof Try<A>>): IO<never, Error, A> =>
    unsafeCoerce(t.isSuccess() ? IOCompanion.succeed(t.orThrow()) : IOCompanion.fail(t.error as Error)),

  /**
   * Creates an IO from a result object with data/error pattern.
   * If error is present (truthy), fails with the error.
   * Otherwise succeeds with Option-wrapped data (None if data is null/undefined).
   *
   * This handles the common `{ data, error }` response pattern used by
   * Supabase, many REST APIs, and similar libraries.
   *
   * @example
   * ```typescript
   * const response = { data: user, error: null }
   * const io = IO.fromResult(response) // IO<never, null, Option<User>> -> Some(user)
   *
   * const emptyResponse = { data: null, error: null }
   * const emptyIo = IO.fromResult(emptyResponse) // IO<never, null, Option<User>> -> None
   *
   * const errorResponse = { data: null, error: new Error("Not found") }
   * const failedIo = IO.fromResult(errorResponse) // IO<never, Error, Option<null>> -> fails
   * ```
   */
  fromResult: <D extends Type, E extends Type>(result: { data: D | null; error: E | null }): IO<never, E, Option<D>> =>
    unsafeCoerce(result.error ? IOCompanion.fail(result.error) : IOCompanion.succeed(OptionConstructor(result.data))),

  /**
   * Creates an IO from an async thunk with typed error handling.
   * Catches any thrown errors and maps them using the provided function.
   * Supports cancellation via AbortSignal.
   *
   * This is a simpler alternative to `tryPromise` that takes a direct
   * error mapper function instead of an options object.
   *
   * @param f - Async function to execute (receives optional AbortSignal)
   * @param onError - Function to map caught errors to typed error E
   * @param signal - Optional AbortSignal for cancellation support
   *
   * @example
   * ```typescript
   * const io = IO.tryAsync(
   *   () => fetch('/api/users').then(r => r.json()),
   *   (e) => new ApiError(e)
   * )
   *
   * // With cancellation:
   * const controller = new AbortController()
   * const io = IO.tryAsync(
   *   (signal) => fetch('/api/users', { signal }).then(r => r.json()),
   *   (e) => new ApiError(e),
   *   controller.signal
   * )
   * controller.abort() // Cancels the request
   * ```
   */
  tryAsync: <A extends Type, E extends Type>(
    f: (signal?: AbortSignal) => Promise<A>,
    onError: (error: unknown) => E,
    signal?: AbortSignal,
  ): IO<never, E, A> => {
    // Check if already aborted before starting
    if (signal?.aborted) {
      return unsafeCoerce(IOCompanion.fail(onError(signal.reason ?? new DOMException("Aborted", "AbortError"))))
    }
    return IOCompanion.async((region) => {
      if (!signal) return f(region)
      if (!region) return f(signal)
      // The combined signal lives as long as the call; detach it from both parents afterwards.
      const both = anySignal([signal, region])
      try {
        return f(both.signal).finally(both.dispose)
      } catch (e) {
        both.dispose()
        throw e
      }
    }).mapError(onError)
  },

  /**
   * Creates an IO from an async function that returns { data, error }.
   * Handles both:
   * - Thrown errors (mapped via onThrow)
   * - Returned errors in the result object
   * Supports cancellation via AbortSignal.
   *
   * This is the most ergonomic way to wrap Supabase and similar API calls.
   *
   * @param f - Async function returning { data, error } object (receives optional AbortSignal)
   * @param onThrow - Function to map thrown errors to typed error E
   * @param config - Optional configuration for custom field names and cancellation
   *
   * @example
   * ```typescript
   * // Supabase query in one line:
   * const getUser = (id: string): IO<never, Error, Option<User>> =>
   *   IO.asyncResult(
   *     () => supabase.from('users').select('*').eq('id', id).single(),
   *     toError
   *   )
   *
   * // With custom field names:
   * const result = IO.asyncResult(
   *   () => customApi.fetch(),
   *   toError,
   *   { dataKey: 'result', errorKey: 'err' }
   * )
   *
   * // With cancellation:
   * const controller = new AbortController()
   * const getUser = IO.asyncResult(
   *   (signal) => supabase.from('users').abortSignal(signal).select('*').single(),
   *   toError,
   *   { signal: controller.signal }
   * )
   * controller.abort() // Cancels the request
   * ```
   */
  asyncResult: <D extends Type, E extends Type>(
    f: (signal?: AbortSignal) => Promise<Record<string, unknown>>,
    onThrow: (error: unknown) => E,
    config?: { dataKey?: string; errorKey?: string; signal?: AbortSignal },
  ): IO<never, E, Option<D>> => {
    const dataKey = config?.dataKey ?? "data"
    const errorKey = config?.errorKey ?? "error"
    return IOCompanion.tryAsync((signal) => f(signal), onThrow, config?.signal).flatMap((result) =>
      IOCompanion.fromResult({
        data: result[dataKey] as D | null,
        error: result[errorKey] as E | null,
      }),
    )
  },

  // ============================================
  // Dependency Injection
  // ============================================

  /**
   * Creates an IO that requires a service identified by the tag.
   * The service must be provided before the effect can be run. If it reaches the interpreter
   * unprovided (through a cast), the run dies with a "Service not found" defect.
   *
   * @example
   * ```typescript
   * interface Logger {
   *   log(message: string): void
   * }
   * const Logger = Tag<Logger>("Logger")
   *
   * const program = IO.service(Logger).flatMap(logger =>
   *   IO.sync(() => logger.log("Hello!"))
   * )
   *
   * // Provide the service to run
   * program.provideService(Logger, consoleLogger).run()
   * ```
   */
  service: <S extends Type>(tag: Tag<S>): IO<S, never, S> => createIO({ _tag: "Service", tag }),

  /**
   * Accesses a service and applies a function to it.
   */
  serviceWith: <S extends Type, A extends Type>(tag: Tag<S>, f: (service: S) => A): IO<S, never, A> =>
    IOCompanion.service(tag).map(f),

  /**
   * Accesses a service and applies an effectful function to it.
   */
  serviceWithIO: <S extends Type, R extends Type, E extends Type, A extends Type>(
    tag: Tag<S>,
    f: (service: S) => IO<R, E, A>,
  ): IO<S | R, E, A> => IOCompanion.service(tag).flatMap(f),

  /**
   * Accesses multiple services and applies a function to them.
   * Provides a convenient way to work with multiple dependencies.
   *
   * @example
   * ```typescript
   * const program = IO.withServices(
   *   { logger: Logger, db: Database },
   *   ({ logger, db }) => {
   *     logger.log("Querying...")
   *     return db.query("SELECT * FROM users")
   *   }
   * )
   * ```
   */
  withServices: <Services extends Record<string, Tag<Type>>, A extends Type>(
    services: Services,
    f: (ctx: { [K in keyof Services]: TagService<Services[K]> }) => A | Promise<A>,
  ): IO<TagService<Services[keyof Services]>, unknown, A> => {
    const entries = Object.entries(services) as [string, Tag<Type>][]
    if (entries.length === 0) {
      return unsafeCoerce(
        createIO({ _tag: "Auto", thunk: () => f({} as { [K in keyof Services]: TagService<Services[K]> }) }),
      )
    }

    // Build up the context by fetching each service
    type Ctx = { [K in keyof Services]: TagService<Services[K]> }
    const initial: IO<TagService<Services[keyof Services]>, never, Partial<Ctx>> = unsafeCoerce(IOCompanion.succeed({}))
    const buildContext = entries.reduce(
      (acc: IO<TagService<Services[keyof Services]>, never, Partial<Ctx>>, [name, tag]) =>
        unsafeCoerce(
          acc.flatMap((ctx: Partial<Ctx>) =>
            IOCompanion.service(tag).map((service) => ({
              ...ctx,
              [name]: service,
            })),
          ),
        ),
      initial,
    )

    return unsafeCoerce(
      buildContext.flatMap((ctx: Partial<Ctx>) => createIO({ _tag: "Auto", thunk: () => f(ctx as Ctx) })),
    )
  },

  // ============================================
  // Combinators
  // ============================================

  /**
   * Runs all IOs and collects the results in input order. Stops at the first failure.
   *
   * By default they all start at once. Pass `{ concurrency: n }` to run at most `n` at once, or
   * `{ concurrency: 1 }` to run them one after another. With more than one in flight, the first
   * failure is the result at once and the others are interrupted: they start no new step, a sleep
   * in them wakes, and an `IO.async` thunk sees its signal abort. A promise that ignores its signal
   * keeps running, but the result doesn't wait; its `bracket` release runs when it settles. An
   * interruption of the run interrupts every effect.
   *
   * @example
   * ```typescript
   * const users = IO.all(ids.map(fetchUser), { concurrency: 4 })
   * ```
   */
  all: <R extends Type, E extends Type, A extends Type>(
    effects: readonly IO<R, E, A>[],
    options?: ConcurrencyOptions,
  ): IO<R, E, readonly A[]> => {
    const concurrency = options?.concurrency ?? "unbounded"
    workerCount(concurrency, 1) // a bad value throws RangeError here, not when the IO runs
    if (concurrency !== 1 && effects.length > 1) {
      return createIO(unsafeCoerce({ _tag: "All", effects, concurrency }))
    }
    if (effects.length === 0) {
      return unsafeCoerce(IOCompanion.succeed([]))
    }
    const initial: IO<R, E, A[]> = unsafeCoerce(IOCompanion.succeed([]))
    return unsafeCoerce(
      effects.reduce(
        (acc: IO<R, E, A[]>, effect) => acc.flatMap((results: A[]) => effect.map((a) => [...results, a])),
        initial,
      ),
    )
  },

  /**
   * Runs IOs in sequence, returning the first success or last failure.
   * An empty array is a defect (`Die`), since no effect can succeed.
   * To run them at once and take the first to finish, use `IO.race`.
   *
   * @example
   * ```typescript
   * const result = await IO.firstSuccessOf([
   *   IO.fail("error1"),
   *   IO.succeed("success"),
   *   IO.fail("error2")
   * ]).run() // Right("success")
   * ```
   */
  firstSuccessOf: <R extends Type, E extends Type, A extends Type>(effects: readonly IO<R, E, A>[]): IO<R, E, A> => {
    if (effects.length === 0) {
      return unsafeCoerce(IOCompanion.die(new Error("No effects provided")))
    }
    return effects.reduce((acc, effect) => acc.recoverWith(() => effect))
  },

  /**
   * Creates an IO that waits for the given number of milliseconds, then succeeds.
   *
   * An interruption (`interruptOn`, `runCancellable`, `runExit({ signal })`, or a `race`,
   * `timeout` or parallel `IO.all` stopping it) ends the wait at once and clears its timer.
   * `runSync` can't sleep: it throws {@link UnsupportedSyncOperationError}.
   */
  sleep: (ms: number): IO<never, never, void> => createIO(unsafeCoerce({ _tag: "Sleep", duration: ms })),

  /**
   * Effectful stateful loop — the value-driven dual of the retry family.
   *
   * Threads state `S` through an effectful `step` until `done(state)` holds, or
   * the `max` bound is reached. Semantics:
   *
   * - `done(seed)` is evaluated **before** the first `step` — an already-satisfied
   *   seed returns immediately without executing the effect.
   * - The first `E` failure short-circuits the loop and propagates.
   * - `max` defaults to `10_000` and caps total step invocations to keep every
   *   loop bounded by construction. Callers running larger iterations must set
   *   `max` explicitly.
   * - Stack-safe: recursion happens via IO's `flatMap` trampoline, not the JS
   *   call stack.
   *
   * @example
   * ```ts
   * // Poll for a completed job, threading the response through state.
   * const settled = await IO.iterate(
   *   { status: "pending" as JobStatus },
   *   (state) => fetchJob(state.id),
   *   (state) => state.status === "done" || state.status === "failed",
   *   { max: 30 },
   * ).run()
   * ```
   *
   * @param seed - Initial state.
   * @param step - Effect producing the next state from the current state.
   * @param done - Pure sync predicate over the state.
   * @param opts.max - Maximum step invocations (default `10_000`).
   * @returns The satisfying state, or `RepeatExhausted<S>` (carrying the last
   *   observed state) if the bound is reached first.
   */
  iterate: <R extends Type, E extends Type, S extends Type>(
    seed: S,
    step: (state: S) => IO<R, E, S>,
    done: (state: S) => boolean,
    opts?: { readonly max?: number },
  ): IO<R, E | RepeatExhausted<S>, S> => {
    const max = opts?.max ?? 10_000
    const go = (state: S, remaining: number): IO<R, E | RepeatExhausted<S>, S> => {
      if (done(state)) return unsafeCoerce(IOCompanion.succeed(state))
      if (remaining <= 0) return unsafeCoerce(IOCompanion.fail(new RepeatExhausted<S>(max, state)))
      return step(state).flatMap((next) => go(next, remaining - 1))
    }
    return go(seed, max)
  },

  /**
   * Creates an IO that never completes on its own. An interruption ends it, as it ends
   * {@link IO.sleep}; it sets no timer.
   */
  never: <A extends Type = never>(): IO<never, never, A> =>
    createIO(unsafeCoerce({ _tag: "Sleep", duration: Infinity })),

  /**
   * Creates a unit IO.
   */
  get unit(): IO<never, never, void> {
    return unsafeCoerce(createIO({ _tag: "Succeed", value: undefined }))
  },

  /**
   * Converts a nullable value to an IO.
   */
  fromNullable: <A extends Type>(value: A | null | undefined): IO<never, void, A> =>
    unsafeCoerce(
      value === null || value === undefined ? IOCompanion.fail(undefined as void) : IOCompanion.succeed(value),
    ),

  // ============================================
  // Structured Concurrency
  // ============================================

  /**
   * Creates an IO that is immediately interrupted.
   */
  interrupt: (): IO<never, never, never> => createIO({ _tag: "Interrupt" }),

  /**
   * Ensures a resource is properly released after use.
   * The release function always runs, even if use fails.
   *
   * @example
   * ```typescript
   * const withFile = IO.bracket(
   *   IO.sync(() => openFile("data.txt")),   // acquire
   *   file => IO.async(() => file.read()),    // use
   *   file => IO.sync(() => file.close())     // release
   * )
   * ```
   */
  bracket: <R extends Type, E extends Type, A extends Type, B extends Type>(
    acquire: IO<R, E, A>,
    use: (a: A) => IO<R, E, B>,
    release: (a: A) => IO<R, never, void>,
  ): IO<R, E, B> =>
    createIO({
      _tag: "Bracket",
      acquire: acquire as IO<R, E, unknown>,
      use: use as (a: unknown) => IO<R, E, B>,
      release: release as (a: unknown) => IO<R, never, void>,
    }),

  /**
   * Alias for bracket with a more descriptive name.
   */
  acquireRelease: <R extends Type, E extends Type, A extends Type, B extends Type>(
    acquire: IO<R, E, A>,
    use: (a: A) => IO<R, E, B>,
    release: (a: A) => IO<R, never, void>,
  ): IO<R, E, B> => IOCompanion.bracket(acquire, use, release),

  /**
   * Like `bracket`, but the release callback receives the Exit of the use-step.
   * Use this when cleanup needs to branch on whether `use` succeeded or failed —
   * e.g., emit a different audit event on `Success` vs `Failure`.
   *
   * The release effect always runs (whether use succeeded, failed, or was
   * interrupted). If `acquire` itself fails, release is not called.
   *
   * @example
   * ```typescript
   * IO.bracketExit(
   *   appendEvent({ event: "job_start" }),
   *   () => body,
   *   (_a, exit) =>
   *     exit.isSuccess()
   *       ? appendEvent({ event: "job_complete" })
   *       : appendEvent({ event: "job_failed", error: String(exit.toValue().value) })
   * )
   * ```
   */
  bracketExit: <R extends Type, E extends Type, A extends Type, B extends Type>(
    acquire: IO<R, E, A>,
    use: (a: A) => IO<R, E, B>,
    release: (a: A, exit: ExitType<E, B>) => IO<R, never, void>,
  ): IO<R, E, B> =>
    createIO({
      _tag: "BracketExit",
      acquire: acquire as IO<R, E, unknown>,
      use: use as (a: unknown) => IO<R, E, B>,
      release: release as (a: unknown, exit: ExitType<unknown, unknown>) => IO<R, never, void>,
    }),

  /**
   * Runs the effects at once and returns the first to settle, whether it succeeded or failed.
   *
   * The others are interrupted: they start no new step, a sleep in them wakes, and an
   * `IO.async` thunk sees its signal abort. `race` returns at once and doesn't wait for them, so
   * an effect that ignores cancellation may still be running; its `bracket` release runs when it
   * settles.
   *
   * First to *settle* wins, so a failure that comes first is the result. This differs from ZIO
   * and Effect, where `race` returns the first to *succeed*. An empty array is a defect (`Die`).
   *
   * @example
   * ```typescript
   * const result = await IO.race([
   *   IO.sleep(1000).map(() => "slow"),
   *   IO.sleep(100).map(() => "fast")
   * ]).run() // "fast"
   * ```
   */
  race: <R extends Type, E extends Type, A extends Type>(effects: readonly IO<R, E, A>[]): IO<R, E, A> =>
    createIO({ _tag: "Race", effects }),

  /**
   * Executes an effect for each element in the array, collecting results in input order.
   *
   * Runs them one after another by default, unlike `IO.all`. `{ concurrency }` works as it does
   * for `IO.all`.
   *
   * @example
   * ```typescript
   * const results = await IO.forEach([1, 2, 3], n =>
   *   IO.sync(() => n * 2)
   * ).run() // [2, 4, 6]
   * const pages = IO.forEach(urls, fetchPage, { concurrency: 4 })
   * ```
   */
  forEach: <R extends Type, E extends Type, A extends Type, B extends Type>(
    items: readonly A[],
    f: (a: A) => IO<R, E, B>,
    options?: ConcurrencyOptions,
  ): IO<R, E, readonly B[]> => {
    const concurrency = options?.concurrency ?? 1
    workerCount(concurrency, 1) // a bad value throws RangeError here, not when the IO runs
    if (concurrency !== 1) {
      // `f` runs when the IO runs, as it does in the sequential path.
      return IOCompanion.unit.flatMap(() => IOCompanion.all(items.map(f), { concurrency }))
    }
    if (items.length === 0) {
      return unsafeCoerce(IOCompanion.succeed([]))
    }
    const initial: IO<R, E, B[]> = unsafeCoerce(IOCompanion.succeed([]))
    return unsafeCoerce(
      items.reduce(
        (acc: IO<R, E, B[]>, item) => acc.flatMap((results: B[]) => f(item).map((b) => [...results, b])),
        initial,
      ),
    )
  },

  /**
   * Creates a timeout effect that fails with TimeoutError.
   */
  timeout: <R extends Type, E extends Type, A extends Type>(
    effect: IO<R, E, A>,
    ms: number,
  ): IO<R, E | TimeoutError, A> => createIO(unsafeCoerce({ _tag: "Timeout", effect, duration: ms })),

  // ============================================
  // Generator Syntax Support (Phase 2 preparation)
  // ============================================

  /**
   * Creates an IO from a generator function.
   * This enables do-notation style programming.
   *
   * @example
   * ```typescript
   * const program = IO.gen(function* () {
   *   const a = yield* IO.succeed(1)
   *   const b = yield* IO.succeed(2)
   *   return a + b
   * })
   * ```
   *
   * The result records what the body reads. Its `R` is the union of the services every
   * yielded IO needs, and its `E` is the union of their errors:
   *
   * ```typescript
   * const getUser = (id: string) =>
   *   IO.gen(function* () {
   *     const db = yield* IO.service(Database)
   *     return yield* IO.tryPromise({ try: () => db.find(id), catch: (e) => new DbError(e) })
   *   })
   * // IO<Database, DbError, User>
   * getUser("1").provideLayer(DatabaseLive)
   * ```
   */
  gen: <Y extends IOYieldable, A extends Type>(
    // `unknown` for what a bare `yield` gives back: use `yield*`, which gives the IO's value.
    f: () => Generator<Y, A, unknown>,
  ): IO<IOGenRequirements<Y>, IOGenErrors<Y>, A> =>
    // Each run calls `f` for a fresh generator; the interpreter loops step it, one `next` per yield.
    createIO(unsafeCoerce({ _tag: "Gen", start: f })),

  // ============================================
  // Do-Builder Pattern
  // ============================================

  /**
   * Starts a Do-builder context for binding values.
   * This enables do-notation style programming without generators.
   *
   * @example
   * ```typescript
   * const program = IO.Do
   *   .bind("user", () => getUser("123"))
   *   .bind("posts", ({ user }) => getPosts(user.id))
   *   .let("count", ({ posts }) => posts.length)
   *   .map(({ user, posts, count }) => ({ user, posts, count }))
   * ```
   */
  get Do(): DoBuilder<never, never, Record<never, never>> {
    return createDoBuilder(IOCompanion.succeed({} as Record<never, never>))
  },
}

/**
 * Do-builder interface for chaining binds and maps
 */
interface DoBuilder<R extends Type, E extends Type, Ctx extends Record<string, Type>> {
  /**
   * The underlying IO effect
   */
  readonly effect: IO<R, E, Ctx>

  /**
   * Binds the result of an effect to a named property in the context.
   * @param name - The property name to bind to
   * @param f - Function that returns an IO effect (receives current context)
   */
  bind<N extends string, R2 extends Type, E2 extends Type, A extends Type>(
    name: Exclude<N, keyof Ctx>,
    f: (ctx: Ctx) => IO<R2, E2, A>,
  ): DoBuilder<R | R2, E | E2, Ctx & Record<N, A>>

  /**
   * Binds a pure value to a named property in the context.
   * @param name - The property name to bind to
   * @param f - Function that returns a value (receives current context)
   */
  let<N extends string, A extends Type>(
    name: Exclude<N, keyof Ctx>,
    f: (ctx: Ctx) => A,
  ): DoBuilder<R, E, Ctx & Record<N, A>>

  /**
   * Transforms the final context value.
   * @param f - Function to transform the context
   */
  map<B extends Type>(f: (ctx: Ctx) => B): IO<R, E, B>

  /**
   * Chains to another IO based on the context.
   * @param f - Function that returns an IO effect
   */
  flatMap<R2 extends Type, E2 extends Type, B extends Type>(f: (ctx: Ctx) => IO<R2, E2, B>): IO<R | R2, E | E2, B>

  /**
   * Executes a side effect without changing the context.
   * @param f - Side effect function
   */
  tap(f: (ctx: Ctx) => void): DoBuilder<R, E, Ctx>

  /**
   * Executes an effectful side effect without changing the context.
   * @param f - Function returning an IO for the side effect
   */
  tapEffect<R2 extends Type, E2 extends Type, B extends Type>(
    f: (ctx: Ctx) => IO<R2, E2, B>,
  ): DoBuilder<R | R2, E | E2, Ctx>

  /**
   * Returns the final context as is.
   */
  done(): IO<R, E, Ctx>
}

/**
 * Creates a DoBuilder from an IO effect
 */
const createDoBuilder = <R extends Type, E extends Type, Ctx extends Record<string, Type>>(
  effect: IO<R, E, Ctx>,
): DoBuilder<R, E, Ctx> => ({
  effect,

  bind<N extends string, R2 extends Type, E2 extends Type, A extends Type>(
    name: Exclude<N, keyof Ctx>,
    f: (ctx: Ctx) => IO<R2, E2, A>,
  ): DoBuilder<R | R2, E | E2, Ctx & Record<N, A>> {
    const newEffect = effect.flatMap((ctx) => f(ctx).map((a) => ({ ...ctx, [name]: a }) as Ctx & Record<N, A>))
    return createDoBuilder(newEffect)
  },

  let<N extends string, A extends Type>(
    name: Exclude<N, keyof Ctx>,
    f: (ctx: Ctx) => A,
  ): DoBuilder<R, E, Ctx & Record<N, A>> {
    const newEffect = effect.map((ctx) => ({ ...ctx, [name]: f(ctx) }) as Ctx & Record<N, A>)
    return createDoBuilder(newEffect)
  },

  map<B extends Type>(f: (ctx: Ctx) => B): IO<R, E, B> {
    return effect.map(f)
  },

  flatMap<R2 extends Type, E2 extends Type, B extends Type>(f: (ctx: Ctx) => IO<R2, E2, B>): IO<R | R2, E | E2, B> {
    return effect.flatMap(f)
  },

  tap(f: (ctx: Ctx) => void): DoBuilder<R, E, Ctx> {
    return createDoBuilder(effect.tap(f))
  },

  tapEffect<R2 extends Type, E2 extends Type, B extends Type>(
    f: (ctx: Ctx) => IO<R2, E2, B>,
  ): DoBuilder<R | R2, E | E2, Ctx> {
    return createDoBuilder(effect.tapEffect(f))
  },

  done(): IO<R, E, Ctx> {
    return effect
  },
})

/**
 * IO constructor - creates an IO from a function.
 * Automatically detects if the function returns a Promise and handles it appropriately.
 *
 * @example
 * ```typescript
 * // Sync usage
 * const syncIO = IO(() => 42)
 *
 * // Async usage - auto-detected
 * const asyncIO = IO(() => fetch('/api/data'))
 * ```
 */
const IOConstructor = <A extends Type>(f: () => A | Promise<A>): IO<never, unknown, A> =>
  createIO(unsafeCoerce({ _tag: "Auto", thunk: f }))

// The statics under a second name: the .d.ts then declares no value called IOCompanion beside the interface
const IOStatics = IOCompanion

/**
 * IO effect type for lazy, composable effects with typed errors.
 *
 * @example
 * ```typescript
 * // Basic usage
 * const program = IO.sync(() => 42)
 *   .map(x => x * 2)
 *   .flatMap(x => IO.succeed(x + 1))
 *
 * const result = await program.run() // 85
 *
 * // Error handling
 * const safe = IO.tryPromise({
 *   try: () => fetch('/api/data'),
 *   catch: (e) => new NetworkError(e)
 * })
 *   .map(res => res.json())
 *   .recover({ fallback: 'default' })
 *
 * // Composition
 * const composed = IO.all([
 *   IO.succeed(1),
 *   IO.succeed(2),
 *   IO.succeed(3)
 * ]) // IO<never, never, [1, 2, 3]>
 * ```
 */
export const IO: IOCompanion = Companion(IOConstructor, IOStatics)

/** The type of `IO`: its constructor and its statics, named so that errors and hovers print `IOCompanion`. */
export interface IOCompanion extends IOConstructorType, IOStaticsType {}
type IOConstructorType = typeof IOConstructor
type IOStaticsType = typeof IOStatics

// ============================================
// Type Aliases for Common Cases
// ============================================

/**
 * An IO with no requirements and no error
 */
export type UIO<A extends Type> = IO<never, never, A>

/**
 * An IO with no requirements
 */
export type Task<E extends Type, A extends Type> = IO<never, E, A>

/**
 * An IO with no error
 */
export type RIO<R extends Type, A extends Type> = IO<R, never, A>
