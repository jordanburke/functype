import type { Either, IOType } from "functype"
import { InterruptedError, IO } from "functype"
import type { Context, TypedResponse } from "hono"
import type { StatusCode } from "hono/utils/http-status"

/**
 * Any body but a functype container, whose `toJSON()` sends an envelope marked with this key. It catches a
 * container that is the whole body, not one inside it: a deeper check refuses generic handlers.
 */
type PlainBody =
  | string
  | number
  | boolean
  | null
  | undefined
  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- `unknown` refuses a generic body, which has no index signature
  | { readonly "@functype"?: never; readonly [key: string]: any }

/**
 * A response Hono's RPC client can read the type of: what `c.json`, `c.text`, `c.body` and
 * `c.redirect` return. A plain `Response` in a handler's return type erases the types the client
 * sees, so {@link respond} doesn't accept one. Nor does it accept `c.json(option)`, which would send the
 * container's envelope.
 */
export type HonoResponse = Response & TypedResponse<PlainBody, StatusCode, string>

/** What {@link respond} turns each outcome of the IO into. */
export type RespondHandlers<E, A, ROk extends HonoResponse, RErr extends HonoResponse> = {
  /** The response for a success, such as `(user) => c.json(user, 200)`. */
  readonly ok: (value: A) => ROk | Promise<ROk>
  /** The response for a typed failure, such as `(e) => c.json({ error: e._tag }, 404)`. */
  readonly err: (error: E) => RErr | Promise<RErr>
}

/** Options for {@link respond}. */
export type RespondOptions = {
  /**
   * Cancels the IO when it aborts, such as `c.req.raw.signal`. Whether that signal aborts when the
   * client disconnects depends on the runtime adapter, so it is opt-in.
   */
  readonly signal?: AbortSignal
}

/**
 * Runs an IO and turns its outcome into a Hono response.
 *
 * - A success goes to `ok`, and a typed failure to `err`.
 * - A defect is rethrown as the original error, so `app.onError` handles it, as it would a throw in
 *   the handler.
 * - A cancel through `options.signal` throws an `InterruptedError`.
 *
 * The handler's return type is the union of what `ok` and `err` return, so Hono's RPC client still
 * sees each status's body. Both must return Hono's typed responses, such as `c.json(body, status)`:
 * a plain `Response` in the union would erase the types the client sees, so it doesn't compile.
 *
 * Provide the IO's services first, and compose several steps with `flatMap` or `IO.gen` before
 * responding once.
 *
 * @example
 * ```ts
 * app.get("/users/:id", (c) =>
 *   respond(findUser(c.req.param("id")).provideService(Db.tag, db), {
 *     ok: (user) => c.json(user, 200),
 *     err: (e) => c.json({ error: e._tag }, 404),
 *   }),
 * )
 * ```
 */
export const respond = async <E, A, ROk extends HonoResponse, RErr extends HonoResponse>(
  io: IOType<never, E, A>,
  handlers: RespondHandlers<E, A, ROk, RErr>,
  options: RespondOptions = {},
): Promise<ROk | RErr> => {
  const exit = await io.runExit(options.signal === undefined ? undefined : { signal: options.signal })
  return exit.fold<Promise<ROk | RErr>>(
    async (error) => handlers.err(error),
    async (value) => handlers.ok(value),
    () => Promise.reject(new InterruptedError()),
    (defect) => Promise.reject(defect),
  )
}

/**
 * Like {@link respond} for a service that returns a promise of an Either. Pass a function so the
 * service starts inside the run and can forward its abort signal to the request. A function whose
 * first parameter is for something else but accepts any value, such as `unknown`, compiles and receives
 * the signal there, so wrap it: `() => load()`.
 *
 * A Left goes to `err`. A rejected promise is rethrown as a defect.
 */
export const respondEither = <E, A, ROk extends HonoResponse, RErr extends HonoResponse>(
  service: (signal?: AbortSignal) => PromiseLike<Either<E, A>>,
  handlers: RespondHandlers<E, A, ROk, RErr>,
  options?: RespondOptions,
): Promise<ROk | RErr> => respond(IO.fromPromiseEither(service), handlers, options)

/** {@link respond} and {@link respondEither} with their error mapper already set. */
export type Responder<C extends Context, E, RErr extends HonoResponse> = {
  /** {@link respond}, given the request's context, the IO and the success handler. */
  readonly respond: <A, ROk extends HonoResponse>(
    c: C,
    io: IOType<never, E, A>,
    ok: (value: A) => ROk | Promise<ROk>,
    options?: RespondOptions,
  ) => Promise<ROk | RErr>
  /** {@link respondEither}, given the request's context, the service and the success handler. */
  readonly respondEither: <A, ROk extends HonoResponse>(
    c: C,
    service: (signal?: AbortSignal) => PromiseLike<Either<E, A>>,
    ok: (value: A) => ROk | Promise<ROk>,
    options?: RespondOptions,
  ) => Promise<ROk | RErr>
}

/**
 * Shares one error mapper across routes. Each route passes its own context, work and success
 * handler, and Hono's RPC client still sees each status's body.
 *
 * Annotate the mapper's error parameter: it sets which errors the routes may fail with. Without the
 * annotation it is `unknown`, and a route with an error the mapper doesn't handle still compiles.
 *
 * @example
 * ```ts
 * const api = createResponder((c, e: AppError) => c.json({ error: e._tag }, 404))
 *
 * app.get("/users/:id", (c) => api.respond(c, findUser(c.req.param("id")), (user) => c.json(user, 200)))
 * ```
 */
export const createResponder = <C extends Context, E, RErr extends HonoResponse>(
  err: (c: C, error: E) => RErr | Promise<RErr>,
): Responder<C, E, RErr> => ({
  respond: (c, io, ok, options) => respond(io, { ok, err: (error) => err(c, error) }, options),
  respondEither: (c, service, ok, options) => respondEither(service, { ok, err: (error) => err(c, error) }, options),
})
