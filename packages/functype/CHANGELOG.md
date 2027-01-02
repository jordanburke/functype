# Changelog

This CHANGELOG covers the 8-package functype family (`functype`, `functype-os`, `functype-log`, `functype-react`, `functype-eval`, `functype-kysely`, `functype-hono`, `functype-mcp-server`) — all bumped together. The eslint pair (`eslint-config-functype`, `eslint-plugin-functype`) mirrors functype's version line per the encoding in `docs/RELEASE.md` and ships in lockstep.

Entries follow [Keep a Changelog](https://keepachangelog.com/) conventions: write notes under `## Unreleased` as you land changes, and `pnpm release patch|minor|major` cuts that section into a dated version header when you cut a release.

## Unreleased

## 2.8.0 - 2027-01-02

- **Fixed: a `LazyList` can be read more than once.** Every list from `map`, `filter`, `take` and the other lazy operations, and from `LazyList.range`, `iterate`, `generate`, `repeat` and `cycle`, could be read only once: `LazyList([1, 2, 3]).map(f)` gave `[]` on its second `toArray()`, and `head()` on `LazyList.range(0, 4)` used up the first element. Now each traversal starts again from the source. **What needs a change:** nothing is cached, so the callbacks run again on a second traversal, where before they saw no elements. If they have side effects or cost much, keep the result with `toList()`. A list over something that can itself be read only once, such as a generator object, still can be read once. In tests, compare `list.toArray()`: `expect(a).toEqual(b)` no longer passes for two derived lists with the same elements, because each holds its own function.
- **Fixed: `LazyList.take(n)` pulls `n` elements from its source, not `n + 1`.** A source with side effects, such as `LazyList.generate(readLine).take(3)`, no longer runs one extra time.
- **New: `LazyList.unfold(seed, f)`** builds a list from a state: `f` returns `Some([element, nextState])` to go on, or `None` to end, as in Scala, Effect and fp-ts. `LazyList.unfold(1, (n) => Option(n <= 100 ? [n, n * 2] : undefined))` gives the powers of two up to 64. For async steps, such as reading pages until the last one, use `IO.iterate`.
- **New: `tap`, `tapError` and `mapError` on `Try`, and `tap` on `Option`,** with the names IO and Lazy already use. `Try(() => fill(file)).tapError(() => remove(file)).orThrow()` cleans up after a failure and throws the original error. On `Try`, a throw inside the callback becomes the Failure. For clean-up that always runs, use `IO.bracket(acquire, use, release).runSync()`.
- **New: `Tagged<NotFound>("NotFound")` makes a constructor and a type guard for a tagged value,** with no class: `NotFound({ id })`, `NotFound.is(value)`, and `NotFound.tag` for `catchTag`. The values are plain objects, as `HttpError`'s are, so they have no stack and survive JSON. This is Effect's `Data.tagged`; it isn't `Data.TaggedError`, which is a class to extend.
- **New: `npx functype upgrade --from <version> [dir]` lists what to check after an upgrade.** It separates the changes `tsc` reports from those that still compile, and for the second kind gives the fix and the lines to look at. It searches text, so some lines will be fine and a few cases can be missed, and it edits nothing. At a monorepo's root it reads every package. `--json` lists every line for an agent or a script.
- **Changed: a bare `None()` or `Option.none()` is an `Option<never>`, which fits any Option.** It was an `Option<unknown>`, so `const x = ok ? Some(1) : None()` lost its type, and `const none = None()` couldn't be passed where an `Option<number>` was wanted. Now the first is an `Option<number>` and the second works. Nothing changes at run time. **What needs a change:** a `None()` in a place that later takes a `Some`: name its type, `None<number>()`.
  - **Where it turns up:** a `let`, a fold's or reduce's seed, a class field, a parameter's default, an array or object filled later, a `Ref`, a native `Map`, React state (`useState(None())`, `useRef`, `createContext`, `useReducer`), or a mock such as `vi.fn(() => None())`. Its values were `unknown` before, so that code had already lost its types.
  - **`tsc` reports it where the `Some` arrives,** as "`Option<number>` is not assignable to `Option<never>`". The fix goes at the `None()`.
  - **`contains` takes no value on a bare `None()`,** nor on a `fold` or `match` result whose branches give `Some(n)` and `None()`. The same fix works.
  - **A write `tsc` can't see,** such as `Object.assign(cache, { user: Some("bob") })` over `{ user: None() }`, isn't reported, and the field keeps the type `Option<never>`.
  - **`None<never>()`** can now be written `None()`.
- **New: `Tuple.with(index, value)`** returns a Tuple with one element replaced, and its type with it: `Tuple.of("x", 10).with(1, true)` is a `Tuple<[string, boolean]>`. An index outside the Tuple doesn't compile where the length is known, and throws a `RangeError`. Unlike the native `Array.prototype.with`, it doesn't take a negative index.
- **functype-hono: `respond` refuses a functype container as the whole body.** `ok: (option) => c.json(option, 200)` compiled and sent `{ "@functype": "Option", … }`; now it doesn't compile, and the error ends by naming the `"@functype"` property. It covers `respondEither` and `createResponder` too. **What needs a change:** unwrap the container first, with `fold`, `getOrElse`, `orNull` or a List's `toArray()`. A response you typed by hand with an `unknown` body, such as `Response & TypedResponse`, needs its body typed. It now requires Hono 4.10.0 or later, up from 4.7.0, because older versions type some bodies as `unknown`. A container inside the body, such as `c.json({ plan: option })`, still compiles, and `no-serialize-container` reports it.
- **Faster: `Stack.push` and `Stack.pop` no longer copy the whole Stack.** Each copies at most 32 items at almost any size. Pushing 10,000 items took about 150 ms and takes about 1 ms; 50,000 took 20 s and take about 8 ms. The API and the JSON form are unchanged. In exchange, work on a whole Stack of more than 32 items is slower. At 1,000 items, `toArray` and `fold` take 1 to 2 microseconds longer, `Stack(array)` about 3, and `map` about 10. In a debugger, such a Stack shows the top items under `value` and the rest under `below`; `toArray()` gives them all.
- **New: `Obj.fromKeys(keys, f)`** builds a complete typed record from a list of keys, with no cast: `Obj.fromKeys(["todo", "done"], () => 0).value()` is a `Record<"todo" | "done", number>`.
- **New: `validate_code` in `functype-mcp-server` names the right method when a snippet uses another library's name.** `option.unwrap()` now says "Use orThrow() or getOrElse(() => fallback)", where TypeScript alone suggested the internal `doUnwrap`. The names are in `ALIASES`, exported from `functype/cli` for other tools.
- **New: `npx functype doctor [dir]` checks that functype's safety rules are running.** It asks the project's own ESLint or Oxlint for its config, and works out presets, overrides and nested configs for every source file (`src`, or the whole package without one; tests left out). It exits 1 when `no-floating-result`, `no-floating-io`, `no-serialize-container`, `no-uncalled-method`, `no-array-mutation` or `no-container-mutation` is off, only a warning, or missing in any of them, or when type information isn't set up, without which those rules report nothing. Each problem comes with its fix. Other recommended rules that aren't errors, an older `eslint-plugin-functype`, and a second copy of functype are notes, and don't fail it. It doesn't run the linter, so it can't see `eslint-disable` comments, suppression files, or a file TypeScript fails to open. `--json` prints the findings for a script. In a monorepo, name the package: `npx functype doctor packages/api`.
- **New: the package ships `AGENTS.md`, a guide for agents writing functype code.** It is the `functype` Claude skill's guide, in the version you installed. Point your project's `AGENTS.md` or `CLAUDE.md` at `node_modules/functype/AGENTS.md`; `npx functype doctor` notes when a project has one and it doesn't.
- **Changed: eslint-plugin-functype's `no-get-unsafe` no longer reports a value the code already checked.** In `if (read.isLeft()) return Left(read.value); const row = read.orThrow()` the `orThrow()` can't throw, and `recommended`'s `prefer-fold` already reports the guard, so the same code was reported twice. The check must cover every path to the call, on a variable that is never reassigned; `this.x.orThrow()` and `find().orThrow()` are still reported. On a private app monorepo, 343 reports became 18. **What may need a change:** an `eslint-disable` for one of these calls is now unused, so delete it if your config reports unused directives.
- **Fixed: eslint-plugin-functype's `no-getOrThrow-in-render` reports an `Exit` checked only with `isFailure()`.** An `Exit` can also have died or been interrupted, and `orThrow()` throws for both, so `if (exit.isFailure()) return …` doesn't make it safe. Needs type information. **One-line fix:** check `if (!exit.isSuccess()) return …` instead.

## 2.7.0 - 2026-12-30

- **Fixed: `functype-react` type-checks with React Query 5.108.9.** `useIOInfiniteQuery` now reads its options from the public types for queries with and without initial data. Both keep the result type inferred from `select`.
- **Fixed: `eslint-plugin-functype` recognizes `test` and `tests` directories on Windows.** Rules that allow exceptions in tests now respect those options for paths with either slash direction, including helpers without a `.test` or `.spec` suffix.
- **Changed: `IO.fromPromiseEither` passes the run's abort signal to its function** (#669). Forward it with `IO.fromPromiseEither((signal) => save(row, signal))` so cancelling the run can stop the request. Zero-argument functions still work. If the function takes an unrelated optional argument, wrap it in `() => save()`.
- **New in `functype-hono`** (#669). `respondEither` runs a function returning a promise of an `Either` with the request's signal. `createResponder(failure)` shares one error mapper across routes: it returns `respond` and `respondEither` with the mapper set, and keeps each status's body type for Hono's RPC client.

## 2.6.1 - 2026-12-25

- **New: `eslint-plugin-functype` runs in Oxlint, type-aware rules included.** Load `{ "name": "functype", "specifier": "eslint-plugin-functype/oxlint" }` under `jsPlugins`. Oxlint gives JS plugins no type information, so this entry gets it from TypeScript 7.1's API, using the project's own `@typescript/native` or `typescript`. It needs TypeScript 7.1 or later; without it, Oxlint stops with an error that says so. The ESLint entry works as before, and `eslint` is now an optional peer dependency. Setup is in the plugin's README.

## 2.6.0 - 2026-12-03

- **Docs: the 2.4.0 rule for sibling typing holds for `fold`, not `match`.** The 2.4.0 entry says a branch takes its type from a sibling "when the sibling is checked first: a handler with no parameter, or the first handler". In `fold`, annotating the first handler is enough. In `match`, key order doesn't help: `ei.match({ Left: (e) => Left<string, number>(e.message), Right: (v) => Right(v) })` gives `Right(v)` an `unknown` left. Annotate both handlers, or pass `match<Either<string, number>>(...)`. Typing the annotated handler's parameter (`Left: (e: Error) => …`) also works when the other handler takes an untyped parameter; on Option, List, Map and Stack, where `None` or `Empty` takes none, annotate that handler instead. The behavior hasn't changed; `Either.match`'s JSDoc, the feature matrix and the developer skill now say this.
- **Fixed: `Http` sends `fetch`'s own body types as they are** (#686). Before, every object body went out as JSON, so `body: new URLSearchParams({ grant_type: "refresh_token" })` sent `{}` as `application/json`, a `Uint8Array` sent `{"0":1,"1":2}`, and a Node `Buffer` sent `{"type":"Buffer","data":[...]}`. Now `URLSearchParams`, `FormData`, `Blob`, `ArrayBuffer`, typed arrays (Node's `Buffer` included), `DataView` and `ReadableStream` pass through untouched, and `fetch` sets their Content-Type: form-urlencoded for `URLSearchParams`, multipart with its boundary for `FormData`, the `Blob`'s own type for a `Blob`. A `ReadableStream` body goes out with `duplex: "half"`, which Node's `fetch` requires. Plain objects, arrays and functype ADTs serialize to JSON as before.
- **Changed: a `Content-Type` you set wins** (#686). Before, `Http` added `Content-Type: application/json` after your headers, so `headers: { "Content-Type": "application/vnd.api+json" }` was replaced, and a lowercase `"content-type"` went out joined with it as `application/vnd.api+json, application/json`. Now `Http` adds its JSON Content-Type only when no header sets one, and that includes bodies built with `encode`. Header names from `defaultHeaders` and the call now match in any spelling, so the call's `content-type` replaces a default `Content-Type` instead of going out beside it, and two spellings of one header inside `defaultHeaders`, one call, or the headers `beforeRequest` returns keep the last instead of going out joined. When the body sent carries its own type (a `URLSearchParams`, a `FormData`, or a `Blob` with a `type`), a Content-Type from `defaultHeaders` is dropped, so a client-wide `application/json` no longer mislabels a form, breaks multipart's boundary, or overrides a `Blob`'s type. The check uses the body after `beforeRequest`, and still finds the inherited type when the hook renames headers (say, to lowercase); a Content-Type set on the call, or changed by the hook, still wins. **What needs a change:** a client whose `defaultHeaders` set a non-JSON Content-Type, such as form-urlencoded, now sends its object bodies with that type instead of `application/json`. Set `"Content-Type": "application/json"` on those calls.

## 2.5.1 - 2026-11-30

- **Fixed: `fold` and `match` accept an async handler again when returned from an async function** (#681). Since 2.4.0, `async (): Promise<void> => t.fold(async (e) => Promise.reject(e), (n) => Promise.resolve())` failed with "Type 'void | NoInfer<void | PromiseLike<void>>' is not assignable to type 'void'", on every `fold` and `match`. A TypeScript bug causes it: `NoInfer` wrapping a value-or-promise union doesn't check like the union (TypeScript #65742). `fold` and `match` now block inference with an indexed-access type instead, so the handler compiles without a type argument, and the sibling typing and declared-target behavior from 2.4.0 are unchanged. The 2.4.0 note that `fold` needs TypeScript 5.4 for `NoInfer` no longer applies.

## 2.5.0 - 2026-11-29

- **A defect passes the typed error operators unchanged** (#659). `mapError`, `recover`, `recoverWith`, `fold`, `match`, and `catchTag`, `catchAll`, `tapError` and `retry` on top of them, now see only a `Failure`. Before, a `Die` reached them as if it were an `E`: `IO.die(e).mapError(toAppError)` gave a typed `Failure`, so a wrapper such as `Db.transaction(program).mapError(toAppError)` turned every crash inside `program` into an ordinary failure, and code that treats a `Die` as a crash (log it, answer 500) never saw it. This matches Effect.
  - **New: `io.catchDefect((defect) => ...)`** handles a defect, on both interpreters, as Effect's `catchDefect` does. A typed failure, a success and an interruption pass it unchanged, and in a cancelled `interruptOn` region it doesn't run. Under `runSync()` it also catches the "Cannot run async effect synchronously" defect, so don't put it around an effect you mean to run synchronously unless that's what you want.
  - **What needs a change:** code that relied on catching a throw from `IO.sync`, a `map` or `flatMap` callback, an `IO.gen` body, or `IO.die`. This change is silent at compile time, so search for it: `IO.sync(() => { ... throw ... }).retry(3)` no longer retries, and `.recover(x)` after one no longer recovers. Build an effect whose throw you mean to handle with `IO(() => ...)` or `IO.tryCatch(f, onError)`, whose throws are typed failures, or add `.catchDefect(...)`. `IO.async` and `IO(...)` rejections were always typed failures and still are. Three more cases follow from it: `IO.firstSuccessOf([dying, fallback])` now dies instead of trying the next effect; a missing service (a defect) no longer reaches `recover`; and `IO.async(...).recover(x).runSync()` now throws "Cannot run async effect synchronously" instead of returning `x`.
  - `runTry()` still turns a defect into a `Failure` `Try`, and `Exit`'s `fold` and `match` still take an optional `onDie`.
- **`Db.transaction(program, options)` in functype-kysely sets the isolation level and access mode** of a top-level transaction, in Kysely's own types: `Db.transaction(program, { isolationLevel: "repeatable read", accessMode: "read only" })` on Postgres reads one snapshot and refuses writes (SQLSTATE `25006`, as a `DbError`). A savepoint can't change either setting, so options on a nested transaction, or on one inside a transaction opened with Kysely, fail as a `DbError` with the exported `NESTED_TRANSACTION_OPTIONS` message, before the savepoint opens. `TransactionOptions` is exported. Omitting the options behaves as before, except that passing `Db.transaction` point-free to `map`, as in `programs.map(Db.transaction)`, no longer compiles, because `map` passes the index as the second argument: write `programs.map((p) => Db.transaction(p))`. The dialect's driver applies the settings: Kysely's Postgres and MySQL drivers apply both, its MSSQL driver only `isolationLevel`, its SQLite driver neither, and kysely-pglite-dialect 1.4.0 only `isolationLevel`.

## 2.4.0 - 2026-11-29

- **`fold` and `match` take branches of different types** (#653). Before, both branches had to return one type, inferred from the first, so `Option(row).fold(() => IO.fail(err), (r) => IO.succeed(r.name))` failed with "Type 'IO<never, never, string>' is not assignable to type 'IO<never, Forbidden, never>'" until the call had a type argument. Now the result is the union of the branch types, as in Effect's `Option.match`: `IO<never, Forbidden, never> | IO<never, never, string>`, which assigns to `IO<never, Forbidden, string>` and works with `flatMap` and `yield*`.
  - **Covers** `fold` and `match` on `Option`, `Either`, `Try`, `Exit` (every handler) and `IO`, `fold` on `Obj` and `TracedOption`, and `match` on `List`, `Map` and `Stack`. The reduce-style `fold(initial, fn)` on collections is unchanged.
  - **A branch can still take its type from its sibling** when the sibling is checked first: a handler with no parameter, or the first handler. So `o.fold(() => Left<string, number>("x"), (v) => Right(v))` is still a `string`-left `Either`, and `mapLeft((l) => l.length)` compiles. When the annotated handler comes later and takes a parameter, `Right(v)` gets an `unknown` left, as in 2.3.
  - **`run()` and the other runners work on a union of IOs**, so `opt.fold(() => IO.fail(err), (r) => IO.succeed(r.name)).run()` compiles, and a union whose errors or values differ runs with their unions: `IO<never, E1, A1> | IO<never, E2, A2>` gives `Either<E1 | E2, A1 | A2>`. A union where any IO still needs a service is rejected, as a single IO is. Each runner is now generic in its own `this`, so three things that named the runner's type stop working: `ReturnType<IO<R, E, A>["run"]>`, which no longer gives the result (name it directly, `Promise<Either<E, A>>`), `io.run.bind(io)` (write `() => io.run()`), and a caller generic over the IO itself, `<T extends IO<never, E, A>>(io: T) => io.run()` (take `io: IO<never, E, A>` instead).
  - **What needs a change:** a branch that relied on the other's type to widen. `fold(() => [], (v) => [v])` is now `never[] | number[]`, so `.push(1)`, `.includes(1)`, `.indexOf(1)` and `.concat([1])` fail, nested too (`{ items: [] }` against `{ items: [v] }`). A void branch against a non-void one fails under a `void` or `Promise<void>` return type with "Type 'number | void' is not assignable to type 'void'". One type argument restores the old behavior for both branches: `fold<number[]>(...)`, `fold<void>(...)`.
  - **Needs TypeScript 5.4 or later,** for `NoInfer`.
  - **Branches that need different services combine too,** such as `IO.fail(err)` against a `Db.query(...)`, now that IO is covariant in `R` (#654).
- **`Match` keeps a literal result's literal type** (#647). `Match(status).caseValue("ok", "healthy").default("unknown")` is now `"healthy" | "unknown"`, not `string`, so a match into a union such as `Grade` needs no `as const`, and a misspelled result fails to compile. It covers `case`, `caseValue`, `caseValues`, `when`, `caseAny` and `default`, for a value or a thunk. Arrays and objects are inferred as before: `[1, 2]` is `number[]`, not a readonly tuple, and `{ status: "ok" }` is `{ status: string }`.
  - **What needs a change:** code that relied on the wider type. A match whose results are `100`, `50` and `0` is now `100 | 50 | 0`. Assigning it to `number` still works, but anywhere the result type is captured by inference keeps the literals: a `let` declared from it rejects `42`, and so do an array or object built from it, a `useState` setter, a reassigned chain, and an exact type assertion. A template-literal thunk such as ``(u) => `User: ${u.name}` `` gives `` `User: ${string}` ``. The static helpers (`Match.exhaustive`, `partial`, `withGuards`) are unchanged. Annotate the target (`let n: number = Match(...)...`), or give the first case a type argument: `.caseValue<number>(1, 100)` makes the whole match `number`.
- **`IO` is covariant in `R`, the services it needs** (#654), as it already was in its error and value types, and as Effect's `Effect` is. An IO that needs fewer services now fits where one needing more is expected: `IO<never, E, A>` assigns to `IO<Db, E, A>`, `IO<Db, E, A>` to `IO<Db | Log, E, A>`, and `flag ? IO.fail(err) : Db.query(...)` is one IO. An IO that needs a service still can't pass as one that needs none, so `run()` still demands every service be provided.
  - functype-kysely drops its internal `widen` helper, which existed only to work around this.

## 2.3.0 - 2026-11-28

- **New package: `functype-hono`.** Hono for functype, on both sides of the wire.
  - `respond(io, { ok, err }, { signal? })` turns an `IO` into a Hono response: a success goes to `ok`, a typed failure to `err`, and a defect is rethrown to `app.onError`. The handler returns the union of both, so Hono's RPC client still types every status's body. `ok` and `err` must return Hono's typed responses (`c.json`, `c.text`, `c.body`, `c.redirect`); a plain `Response` would erase the client's types, so it doesn't compile.
  - `call(request, toError?)` from `functype-hono/client` runs an RPC client call as an `IO`. A 2xx gives the route's typed body for `c.json` and `c.text` routes (`null` for 204 and 205, and `unknown` for a non-null `c.body`, a plain `Response` or a proxied `fetch`, whose content type is up to the route, and for a route with a redirect, since `fetch` follows it), and anything else a `CallError`: `Unreachable`, `HttpError` with the status and body, or `InvalidBody`. A cancelled run aborts the fetch and ends interrupted.
- **`functype-react/router`, a new subpath for TanStack Router** (optional peer `@tanstack/react-router >=1.60.0`).
  - `exitRoute(either)` ends `beforeLoad` or `loader` from an `Either`: a `Left` `redirect()` or `notFound()` is thrown the way the router expects, and a `Right` is returned, so in `beforeLoad` it becomes route context.
  - `searchParams({ key: parser })` builds a typed `validateSearch` from one `Option` parser per key, with `SearchParam.string`, `number`, `integer`, `boolean` and `oneOf`. A rejected value is `undefined`, because TanStack merges the result over the raw search, and the same type works for `navigate`'s `search`.
- **`useIOInfiniteQuery` in `functype-react/query`.** `useInfiniteQuery` for effects: each page is an `IO<never, E, A>`, and a failure on any page reaches `error` as an `IOQueryError<E>`, as with `useIOQuery`. The page param is an `Option`: the first page gets `None`, and `getNextPageParam` (and `getPreviousPageParam`) return `None` when there are no more pages. React Query still stores plain values, `P` or `null` for the first page, so its cache stays JSON. Every other `useInfiniteQuery` option passes through, and `toQueryState` projects the result.
- **New package: `functype-kysely`.** Kysely for functype. `KyselyDb<DB>()` makes a database service with a tag to provide a `Kysely` instance under, and three functions:
  - `Db.query(f)` runs one Kysely call as an `IO`. A throw becomes a `DbError` with the driver's code (the SQLSTATE on Postgres), or your own error with `Db.query(f, toError)`. `f` gets the run's abort signal to pass to `execute`.
  - `Db.queryOption(f)` is `Db.query` for a row that may be missing: `Some` for a row, `None` for `undefined` or `null`. Pair it with `executeTakeFirst`.
  - `Db.transaction(program)` runs an IO program in a transaction. It commits on success, and rolls back on a typed failure, a defect or a cancel; the failure passes through with its type unchanged. A failed begin or commit is a `DbError`. Other services the program needs stay in `R`. A nested `Db.transaction` opens a savepoint, so an inner failure rolls back only its own writes and the outer one can recover, even after a SQL error. A transaction's steps run one at a time, even under `IO.all`, and a nested transaction that a `timeout` gave up on finishes its rollback before the next step. When a query fails, or a `timeout` gives up on it, and the program carries on without a nested transaction, the commit fails with a `DbError`: Postgres has already aborted the transaction, or the abandoned write may still land. Any rejection of a `Db.query` callback counts, `executeTakeFirstOrThrow`'s not-found error included; use `Db.queryOption` with `executeTakeFirst` for a row that may be missing. A nested transaction that a timeout gave up on after its savepoint was released also refuses the outer commit.
  - `isUniqueViolation(error)` checks for a unique-constraint violation on Postgres, MySQL or SQLite.
- **`HttpMethods`, the type `Http.client` returns, is exported** (#644). Code that passes a client around had no name for it and wrote `ReturnType<typeof Http.client>`. Now `(http: HttpMethods) => http.get("/health")` works, from `functype` and `functype/fetch`. Don't confuse it with `HttpMethod`, the verb union, or `HttpClient`, the `Tag` for a client config.
- **`DecoderError.formatPath(path)` renders one path the way `format` does** (#646): `["endpoints", "[1]", "name"]` becomes `endpoints[1].name`, and an empty path `(root)`. With `flatten`, it reports each failure's path without its message, where code copied the private helper before.
- **`Match`'s docs say to mark literal results `as const`.** A string-literal result widens to `string`, so a match into a union such as `"healthy" | "degraded"` fails with `Type 'string' is not assignable` until each result is `as const`. The JSDoc and functype.org's Match page now show it (#647, which proposes inferring literals without it).
- **eslint-config-functype: `recommended` and `strict` are complete configs** (#645). The README's `export default [recommended, testOverrides]` linted no `.ts` file on ESLint 10: the presets set only rules, with no `files`, parser or plugins, so `eslint src` reported every file ignored, and with a test file present ESLint stopped with `could not find plugin "@typescript-eslint"`. Each preset now lints `**/*.{ts,tsx,mts,cts}`, uses `@typescript-eslint/parser` with `projectService: true`, so the type-aware rules get type information, and registers the `@typescript-eslint`, `prettier` and `simple-import-sort` plugins, the last two when installed. `test-overrides` is unchanged. What changes for a config that already worked:
  - A config that reads `configs.recommended.rules` into its own block, as `ts-builds` does, is unaffected.
  - A config that puts the whole preset beside its own registration of the same plugins still works when one copy of each plugin is installed. With two copies, such as a direct `@typescript-eslint/eslint-plugin` at a different version from `typescript-eslint`'s, ESLint stops with `Cannot redefine plugin`. A block that also sets `parserOptions.project` for the same files fails with `Enabling "project" does nothing when "projectService" is enabled`. In both cases, use the preset's rules in your own block; the README shows how. functype's own lint config moved from `project` to `projectService` for this reason.
  - The rules no longer reach `.js` files: the type-aware ones need a TypeScript program.
  - The presets lint TypeScript files that a `tsconfig.json` includes. `eslint .` stops at a root `vitest.config.ts` that none includes; the README lists the fixes.

## 2.2.2 - 2026-11-26

- **`timeoutTo` returns its fallback only when its deadline passes.** It was `timeout(ms).recover(fallback)`, and `recover` replaces every failure, so an effect that failed fast with its own error, or died, came back as the fallback, though the type `IO<R, E, A | B>` says `E` passes through. Now the effect's own failures, including a `TimeoutError` from a timeout inside it, its defects and its interruption pass through unchanged. If you relied on `timeoutTo` to also swallow failures, add `.recover(fallback)` after it.
- **eslint-plugin-functype: `prefer-option` names `@interop` as the way out for a host API's nullable.** A value a host API hands over, such as `Element | null` from `closest()` or `querySelector()`, isn't a row or payload, so the message's only suggestion, `Wire<…>`, didn't fit, and wrapping every DOM result in `Option` was the only way through. The message now also says to tag the declaration `@interop <reason>`, which the rule has always honoured.
- **eslint-plugin-functype: `no-floating-io` explains a dropped logger call.** A dropped `log.warn(…)` from functype-log is an `IO`, so it logs nothing. When the dropped IO is a call to a log-level method (`trace`, `debug`, `info`, `warn`, `error`, `fatal`), the message now says that it logs nothing until run, and names `yield*`, `.run()`, and the eager `DirectLogger` from `toDirectLogger(log)`. functype-log's README says the same at the top.
- **functype-react: the `useIOMutation` `onError` sample checks `defect` before reading `e.error._tag`.** The sample read the typed error unguarded, though on a defect `.error` isn't an `E`. The README also shows how to get the typed error as an `Option`.

## 2.2.1 - 2026-11-24

- **functype-react: `isFailure`, `isSuccess`, `isPending` and `isIdle` now narrow the state** (#633). `useIO`, `useIOQueryState` and `useIOMutationState` typed every flag as `boolean`, so after `if (state.isFailure)` TypeScript still didn't know which case it had, and `state.error` didn't type-check. Each flag is now the literal `true` on its own case and `false` on the others, so a flag narrows the way `_tag` does. Two kinds of code stop compiling, both at compile time only. Code that builds one of these results by hand with `boolean` flags, such as a test mock, needs literal flags. Code that checks a flag and then handles that same case again, such as `if (s.isIdle) return null` followed by a `<Match>` with an `Idle` case or a later `s._tag === "Idle"` check, now gets an error, because TypeScript knows that case can't happen there; delete the dead branch.

## 2.2.0 - 2026-11-23

- **`functype/core`: the names most code needs, in one import** (#141). It exports 17 names: `Option`, `Some`, `None`, `Either`, `Left`, `Right`, `Try`, `IO`, `Tag`, `List`, `Set`, `Map`, `Tuple`, `tryCatch`, `tryCatchAsync`, `isLeft` and `isRight`. Each is the same value as its root export. It's for finding your way among the root import's hundred-plus values, not for size: an Option-only program bundles to 5.8 KB gzipped from `functype/core`, `functype/option` or `functype` alike, and the size check now measures it too.
- **The cheatsheet compares against Effect instead of fp-ts.** fp-ts is merging into Effect, which Effect's docs call its successor, so `CHEATSHEET.md` now has a Scala, Effect and functype column. Every Effect call in it was run against Effect 4.1.5.

- **Collections are cheaper to build, because they no longer freeze each value.** `List`, `Set`, `Map`, `Stack`, `LazyList` and `Obj` froze every value they built, since 1.27.0. In 1.27 that kept stored fields such as `size` from going stale; in 2.0 those became getters that read the data, so nothing could go stale any more, and the freeze was most of what building a collection cost. The bench measures one collection case, a List built, mapped and filtered over 10 items: 76.8 ns → 30.4 ns on an Apple M5 Max (2.5×), against 23.5 ns for Effect's `Array` functions on a plain array; and 139 ns → 69.1 ns on a GitHub runner (2.05×), against 49.3 ns. The bench has no Set, Map, Stack or Obj case. The prototypes stay frozen, and so does `List.empty()`, the one value every caller shares, with its array. What changes at run time, in production, which is now the default:
  - `Object.isFrozen(list)` is `false`, except for `List.empty()`.
  - Writing a field or adding a property through a cast, such as `(list as any).extra = 1`, no longer throws. The types still mark every field read-only, and the new `no-container-mutation` lint rule reports the write. It can't see a value passed to an `any` parameter and written there, or plain JavaScript.
  - Assigning over a method, such as `(list as any).map = f`, still throws in strict mode, because the method lives on the frozen prototype.
  - `vi.spyOn(list, "map")` works again: it threw on a frozen value.
  - **Development still freezes.** Under `NODE_ENV=development`, collections freeze each value as before, so a write from code the lint rule can't see, such as a value passed to an `any` parameter or plain JavaScript, throws a `TypeError` where someone will see it. `FUNCTYPE_FREEZE=1` (or `true`) turns freezing on anywhere, including a test suite, and `FUNCTYPE_FREEZE=0` (or `false`) turns it off; it wins over `NODE_ENV`. Test runs don't freeze unless asked to, because Vitest sets `NODE_ENV=test` and `vi.spyOn` throws on a frozen value. Without a `process`, as in a browser or a Worker, it's production. That includes a browser app's dev build: bundlers don't fill in how functype reads the environment, so a Vite or webpack dev server doesn't freeze; set `FUNCTYPE_FREEZE` in Node-based tests to catch those writes. The setting is read once, when functype loads.
- **eslint-plugin-functype: `no-container-mutation`**, `error` in `recommended`. It reports a write to a functype value that TypeScript can't see: an assignment, `++`/`--`, `delete`, a destructuring or loop target, or a mutating method such as `push`, through an `as` cast or a variable holding one (`const o = list as any; o.x = 1`), and `Object.assign`, `Object.defineProperty`, `Reflect.set` and similar calls aimed at one, cast or not. A write that compiles without a cast, to an Option's payload or a field of your own subtype, is left alone. Only values whose `fold` functype declares count. Type-aware only. It found nothing in 1,128 files of seven codebases, 343 of them tests.

- **functype-eval: `baseline` and `check` gate each file, not the whole codebase.** `score --threshold` gates on one number, so a new finding can hide behind a cleanup elsewhere. `functype-eval baseline ./src` writes `.functype-baseline.json`, with each file's count for each tracked rule. `functype-eval check ./src` exits 1 when a count rose, or when a file missing from the baseline has findings, and prints each as `path  rule  old → new`. `check --update` writes the lower counts, and refuses while anything regressed. Paths are relative and use `/`, and keys are sorted, so the file is the same on every machine. Both take one or more directories and lint the same files as `score`. Unlike `score`, they count findings under `eslint-disable` comments, so a new disable can't hide a rise; like `score`, they ignore the project's own ESLint config. The tracked rules default to `no-imperative-loops`, `prefer-functype-map`, `prefer-functype-set`, `prefer-map`, `prefer-fold`, `no-let`, `prefer-flatmap` and `prefer-do-notation`, and `{ "trackedRules": [...] }` in `functype-eval.config.json` overrides them. `prefer-option`, `prefer-either` and `prefer-try` are left out by default because they still fire on correct boundary code (#326).

## 2.1.0 - 2026-11-22

- **`IO.mapTry(f, onError)` and `Either.mapTry(f, onError)`: map with a callback that may throw.** In 2.0 a throw inside `IO.map` is a defect, so `run()` rejects, and `Either.map` lets a throw escape. `mapTry` catches the throw into the error channel instead, as a typed error built by `onError`: `IO<R, E | E2, B>` and `Either<L | L2, U>`. Use it where you map over a callback you don't own, such as a caller's mapper inside a library. It replaces `io.flatMap((a) => IO.tryCatch(() => f(a), onError))`, which is exactly what it does. Only a synchronous throw is caught, and a throw from `onError` itself stays a defect. Because the failure is typed, `retry` re-runs a step whose `f` threw, where a `map` throw is a defect and never retried. `Try.map` already catches, so Try has no `mapTry` (#605).

- **eslint-plugin-functype: `no-uncalled-method`**, `error` in `recommended`. It reports a functype method read as a value instead of called: `list.head` without `()`, `if (opt.isSome)`, `Option(list.head)`, `expect(list.head)`, `const { head } = list`. Each compiles on 2.0 and yields the function itself. Getters and function-valued data are never reported. Type-aware only (#603). **It can add lint errors on upgrade:** each one is a real bug, a method read where its value was meant, and the fix is to call it (`list.head()`).

## 2.0.0 - 2026-11-22

**Upgrading from 1.x:** [functype.org/upgrading-to-2](https://functype.org/upgrading-to-2) collects what to change: what the compiler reports, what it can't see, and each package's changes. The entries below have the details.

**2.0: apps ship a quarter of the functype code they did.** An Option-only program bundles to 5.7 KB gzipped instead of 23.0 KB, and a small program using `IO.gen`, Either, Option and List to 11.5 KB instead of 23.1 KB. Effect 4.1.5's figures for the same two programs are 7.0 KB and 37.3 KB.

- `dist` now holds one file per source module. Before, every core type sat in one shared, minified chunk, so an app's bundler couldn't drop the types it didn't use. The source graph was never the problem: Option reaches Either, List, Set and Try, and those modules come to 5.7 KB.
- Every public import path and export is unchanged. Only the internal chunk files, such as `dist/src-<hash>.js`, are gone; no `exports` entry pointed at them.
- `pnpm validate` now bundles three small programs against `dist` and fails when one goes over its gzipped ceiling (`scripts/check-bundle-size.ts`). The CI bundle-size comment shows the same table.

**2.0: functype-os and functype-react need functype 2.0.** Their peer range on `functype` was `>=1.13.0` and `>=1.14.0`, but their code now calls 2.0 methods, such as `getOrElse`, so it fails against 1.x. Both peer ranges are now `>=2.0.0`. functype-log's code still compiles against 1.27.2, so its range is unchanged.

**2.0 (types only): companions have names, so a wrong call prints a short message.**

- Each companion's type is now a named, exported interface: `OptionCompanion`, `ListCompanion`, `IOCompanion`, and so on for all 21 (`Cond`, `Match`, `Decoder`, `DecoderError`, `Either`, `Http`, `HttpError`, `Identity`, `Exit`, `IO`, `Lazy`, `LazyList`, `List`, `Map`, `Obj`, `Option`, `Ref`, `Set`, `Stack`, `Try`, `Tuple`). Errors and hovers print that name instead of the whole type.
- `Option.map(Some(1), f)` before:
  ```
  error TS2339: Property 'map' does not exist on type '(<T extends Type>(value: T | null | undefined) => Option<T>) & { from: <T>(value: T) => Option<T>; none: <T>() => Option<T>; isSome: <T>(option: Option<T>) => option is SomeOf<...>; ... 4 more ...; traverse: ...'.
  ```
  and after:
  ```
  error TS2339: Property 'map' does not exist on type 'OptionCompanion'.
  ```
- The constructors keep their generic signatures, every static keeps its type, and `typeof Option`, `ReturnType<typeof Try<A>>` and `Option<number>` instantiation expressions work as before. `Http`, `HttpError`, `Decoder` and `DecoderError`, which are `{ _tag }` objects, are named with type aliases, so they still assign to `Record<string, unknown>`.
- **A companion passed as a callback now keeps its generic.** `[1, null, 3].map(Option)` was `Option<unknown>[]` and is `Option<number>[]`. The same holds for `.then(List)`, `Some(1).flatMap(Option)` and `[() => 1].map(Try)`.
- **Upgrade:** nothing to change, unless code relied on the `unknown` a companion passed as a callback used to give, such as pushing an `Option<string>` onto `arr.map(Option)` built from numbers. Annotate the array with the wider type.

**2.0 (breaking, types only): `getOrElse` keeps a literal union.**

- `getOrElse` now takes `() => T | T2` instead of `() => T2`, with `T2` defaulting to `never`. The default is checked against the container's own type first, so `Option<"light" | "dark">.getOrElse(() => "light")` is `"light" | "dark"`. Before, it was `string`.
- A default of another type still widens: `Option<number>.getOrElse(() => "x")` is `number | string`. A bare value, `getOrElse(42)`, still fails to compile.
- Applies to `Option`, `Either`, `Try`, `Lazy`, `TracedOption`, and the `Extractable` interface (so `Obj` too). `Exit` and `Map` already took `() => A` / `() => V`, so they never widened.
- **Upgrade:** nothing to change unless code relied on the wider type, such as `let theme = o.getOrElse(() => "light")` later reassigned to any string. Annotate the variable, e.g. `let theme: string = ...`.

**2.0 (breaking): functype-os's async methods return a lazy `IO` instead of `TaskResult`.** Part of removing `Task` from functype.

- `Fs.exists` / `readFile` / `readFileOpt` / `stat` / `copyFile` / `rename` / `readdir` / `glob` / `writeFile` / `appendFile` / `mkdir` / `unlink`, `Process.exec` and `ConfigResolver.resolve` / `resolveRequired` / `resolveAll` now return `IO<never, E, T>`. Nothing runs until `.run()`, and the result is `Either<E, T>`.
- The error type is the real one (`FsError`, `ProcessError`, `ConfigError`) rather than a wrapped `Throwable`. `Fs.exists`, `ConfigResolver.resolve` and `resolveAll` can't fail, so their `E` is `never`.
- **Upgrade:** `await Fs.readFile(p)` becomes `await Fs.readFile(p).run()`. On the result, `isOk()` → `isRight()`, `isErr()` → `isLeft()`, `.error` → `.value`. A forgotten `.run()` compiles and does nothing; `@typescript-eslint/await-thenable` (on in ts-builds' functype preset) flags it.
- `ConfigResolver.resolveAll` now checks candidates one at a time rather than all at once. Results are the same, in candidate order.
- The `*Sync` methods are unchanged. functype-os's `functype` peer range is now `>=2.0.0` (see the peer-range entry above).

**2.0 (breaking): functype-react's async hooks run `IO` instead of `Task`.** Part of removing `Task` from functype.

- `useTask` → `useIO`, `useTaskPromise` → `useIOPromise`, `useTaskValue` → `useIOValue`, `<TaskBoundary>` → `<AsyncBoundary>`, `TaskState` → `AsyncState`, `UseTaskResult` → `UseIOResult`. The factory now returns an `IO<never, E, A>` instead of a promise: `useIO((signal) => Http.get(url, { signal }), [id])`.
- `useIO`'s `Failure` carries the effect's typed `E` instead of a `Throwable`. A defect is rethrown during render to the nearest error boundary. On unmount or a `deps` change the effect is cancelled and stops at its next step.
- `useIOPromise` resolves to an `Exit<E, A>`, so success, failure and defect stay apart. `useIOValue` throws the typed error, the defect, or an `InterruptedError`.
- `ioQueryFn` / `useIOQuery` now run the effect with React Query's `signal`: a cancelled, unmounted or superseded query stops instead of running on with its result discarded. The query hooks' `TaskState` projections now return `AsyncState` (same shape).
- functype-react's `functype` peer range is now `>=2.0.0` (see the peer-range entry above).

**2.0 (breaking): `IO.sleep`, `IO.never` and `.delay` wake when the run is interrupted.**

- All three are now one sleep effect. When the run is cancelled (`interruptOn`, `runCancellable`, `runExit({ signal })`), the wait ends at once and its timer is cleared. Before, the sleep ran its full length, and `IO.never()` never ended.
- The waits inside `retryWithDelay`, `retryWhile`, `retryWithBackoff`, `repeatUntil` and `repeatWhile` are sleeps, so they wake too.
- `runSync` can't sleep. `IO.sleep`, `IO.never` and `.delay` now throw `UnsupportedSyncOperationError` with `operation: "sleep"` there, and `recover` can't catch it. Before, they failed with a plain `Error` that `recover` could turn into a fallback. `UnsupportedSyncOperationError.operation` gains `"sleep"`.
- **Upgrade:** nothing to change unless code relied on a sleep outlasting a cancellation, or ran a sleep under `runSync`. Use `run()` or `runExit()` for an effect that sleeps.

**2.0 (breaking): `race` and `timeout` stop the effects they no longer need.**

- `IO.race` returns as soon as the first effect settles, and interrupts the others. `timeout` returns its `TimeoutError` at the deadline, and interrupts the effect. Before, both used a bare `Promise.race`, so the loser ran on to completion with its timers, requests and resources.
- An interrupted effect starts no new step, a sleep in it wakes, and an `IO.async` / `IO.tryPromise` thunk sees its signal abort. Pass that signal to `fetch` to stop the request.
- The winner's signal stays live, so a response body it returned can still be read.
- `race` and `timeout` don't wait for an effect that ignores cancellation. Returning doesn't mean such an effect has stopped. Its `bracket` release runs when it settles, and it never becomes an unhandled rejection.
- `race` still returns the first effect to _settle_, so a failure that comes first is the result. ZIO and Effect return the first to _succeed_; functype does not.
- `IO.async` thunks inside `race` or `timeout` now receive a signal even when the run has none.
- **Upgrade:** nothing to change unless code relied on a losing effect finishing its work. Move work that must finish out of the race, or run it with its own `run()`.

**2.0 (breaking): `IO.all` starts its effects at once by default.**

- `IO.all(effects)` now means `IO.all(effects, { concurrency: "unbounded" })`. Before, it ran them one after another.
- It is fail-fast: the first failure is the result at once, and the other effects are interrupted. It doesn't wait for one that ignores cancellation; that effect's `bracket` release runs when it settles. Results keep input order.
- `IO.forEach` still runs one at a time by default.
- An `IO.async` / `IO.tryPromise` thunk inside a default `IO.all` now receives an `AbortSignal` as its first argument, even when the run has none. A function whose first parameter is something else (`(page = 1) => load(page)`) gets the signal there; wrap it: `IO.async(() => load())`.
- **Upgrade:** where order or "later effects don't start after a failure" matters, pass `{ concurrency: 1 }` to keep the old behaviour. The compiler can't see this change.

**2.0 (breaking): `run()` rejects on a defect or an interruption, so its `Either<E, A>` holds only typed errors.**

- `run()` used to put a defect (a bug: a throw from `IO.sync`, a `map` callback, `IO.die`) and an interruption in the `Left`, typed as `E`. Now a defect rejects the promise with the thrown value, and an interruption rejects it with an `InterruptedError`.
- `runSync()` follows the same rule: a typed failure is a `Left`, and a defect or an interruption is thrown. The sync interpreter now tells typed failures from defects, as the async one does. An effect it can't run (`IO.async`, `timeout`, `race`, `sleep`) is a defect, so it is thrown too.
- `runExit()` is unchanged. It never rejects and reports all four outcomes.
- An `interruptOn` region still turns its cancellation into a typed `InterruptedError`, so `interruptOn(signal).run()` and `runCancellable()` still resolve `Left(InterruptedError)` when cancelled.
- Values the interpreter used to put in `E` are now defects (`Die`): `IO.race([])`, `IO.any([])`, `IO.firstSuccessOf([])`, and an `IO.service` whose service was never provided.
- A `throw` inside an `IO.gen` body is a defect, so `run()` now rejects with it. Use `yield* IO.fail(e)` for a typed failure.
- `IO.tryCatch`'s mapped error is now a typed failure. It used to be a defect that happened to land in the `Left`, so after this change it would have rejected `run()`.
- A `bracketExit` release under `runSync()` now sees `Die` for a defect in `use`, as it does under `run()`. Before, it saw `Failure`.
- **Upgrade:** a `run()` caller that relied on reading a defect or an interruption from the `Left` must handle the rejection, or switch to `runExit()`. A `runSync()` caller must catch the throw. A `.run()` with no rejection handler becomes an unhandled rejection on a defect. So does `runCancellable().result`: a caller that keeps only `cancel` and drops `result` now gets an unhandled rejection on a defect, so attach a handler to `result`. The compiler can't see this change.

**2.0 (breaking): Option, Either and Try share their methods instead of copying them onto every value.** From #539 (every method copied onto every value); the design is §14 of #276 (the 2.0 release plan).

- Each value used to be an object literal of about 40 closures. `Some`, `None`, `Right`, `Left`, `Success` and `Failure` now each have one frozen prototype that holds the methods, and a value keeps only its data. Building a value and calling `map` once costs about the same as a plain object: 26–28 ns against 27 ns, down from 219 ns for `Some` and 440 ns for `Right`, in the repo's benchmark on Node 24.20.0. A `Some` uses about 65 bytes instead of 2.5 KB.
- **A detached method call throws.** `const { getOrElse } = opt`, `xs.filter(opt.contains)` and `xs.map(either.getOrElse)` call the method without its value, so `this` is undefined. Call it on the value, or wrap it: `xs.map((x) => opt.getOrElse(() => x))`. ts-builds' functype preset warns on these from ts-builds 4.8.0, through `@typescript-eslint/unbound-method`. It only sees members declared with method syntax.
- **Own keys are only the data.** `Object.keys`, spread and `for…in` see `_tag` and `value` (plus `error` on a Try). A spread copy has no methods. Snapshots of a value need re-recording.
- **A Success keeps its value as data.** It was reachable only through methods; `Object.keys(Try(() => 1))` is now `["_tag", "value", "error"]`.
- Assigning over a method on a value throws in strict mode, because the prototype is frozen. `structuredClone(opt)` returns a copy with the data and no methods, where it threw `DataCloneError` before. A plain-object check such as `Object.getPrototypeOf(v) === Object.prototype` is now false.
- Also better: `expect(Some(1)).toEqual(Some(1))` passes, where it failed before, and `console.log` prints `Some [Option] { _tag: 'Some', value: 1 }` instead of 40 functions.
- **Some methods return the same value instead of a copy:** `orElse` (1.x's `or`), `filter`, `find`, `toOption`, `tap`, `tapLeft`, `filterOrElse`, `recover`, `recoverWith` and `toTry`, when the result would hold the same data. Code that compared results with `===` sees `true` where it saw `false`.
- **Methods read the value's own fields.** Writing over `value` through a cast now changes what the methods return. Before, each method kept the value it was built with. The types mark these fields `readonly`.
- **functype-react's `structuralEq` compares `Date` and `Error` by content, and never calls objects with different prototypes equal.** It compared own keys only. That used to work for functype values by accident, because their per-value methods never compared equal. With methods shared, `Left(new Error("a"))` and `Left(new Error("b"))` would have looked equal, so `useStableState` would have kept a stale error.

**2.0 (breaking): Option and Try are discriminated unions, like Either.** From §9a of #276 (the 2.0 release plan).

- `Option<T>` is now `SomeOf<T> | NoneOf<T>`, and `Try<T>` is `SuccessOf<T> | FailureOf<T>`. The methods live on `OptionBase<T>` and `TryBase<T>`. So `if (o.isNone()) return; o.value` gives `T`, not `T | undefined`, and the same holds for `isSome()`, `isSuccess()`, `isFailure()`, `_tag` checks and the companion guards.
- A Success has a typed `value`; a Failure's `value` is `undefined`.
- **Upgrade:** `interface X extends Option<T>` or `class X implements Option<T>` must use `OptionBase<T>`, because an interface can't extend a union. The same goes for `Try<T>` and `TryBase<T>`. The compiler reports each one.
- The API docs move Option and Try from `api-docs/interfaces/` to `api-docs/types/`.

**2.0: a `Do` block that yields nothing is typed `List`.** `Do(function* () { return 5 })` returned `List([5])` but was typed `Option<number>`, because a generator that yields nothing yields `never`, which the Option overload accepted. It's now typed `List<number>`, and `DoAsync` likewise. Nothing changes at runtime.

**2.0 (breaking): Exit is a discriminated union, like Either.** From §9 of #276 (the 2.0 release plan).

- `Exit<E, A>` is now `SuccessExitOf<E, A> | FailureExitOf<E, A> | DieExitOf<E, A> | InterruptedExitOf<E, A>`. The methods live on `ExitBase<E, A>`. Each variant holds its own field: `value`, `error`, `defect` or `fiberId`.
- `isSuccess()`, `isFailure()`, `isDie()`, `isInterrupted()`, the companion guards and a `_tag` check narrow to the variant, and the else branch keeps the other three. A `switch` on `_tag` is exhaustive.
- **Upgrade:** `interface X extends Exit<E, A>` or `class X implements Exit<E, A>` must use `ExitBase<E, A>`, because an interface can't extend a union. Code that named the old intersections, such as `Exit<E, A> & { value: A }`, can use the variant types instead. The compiler reports each one.
- The API docs move Exit from `api-docs/interfaces/` to `api-docs/types/`.

**2.0 (breaking): IO and Exit share their methods instead of copying them onto every value.** The design is §14 of #276 (the 2.0 release plan), as #540 (Option, Either and Try share their methods) did for Option, Either and Try. None of this is a type error.

- Every `.map` or `.flatMap` on an IO builds a new IO, and every step the interpreter runs builds an Exit. Both used to be object literals of closures: about 40 for an IO, 17 for an Exit. Now all IOs share one frozen prototype, and each Exit variant has its own. An IO keeps only its effect, under `effect`. An Exit keeps `_tag` and its one field.
- On Node 24.20.0, against `main` before this change: building `IO.succeed(i).map(inc)` drops from about 430 ns to 13 ns, and `Exit.succeed(i)` from 44 ns to 6 ns. Running a 50-step `map` chain with `runSync` drops from about 2,700 ns to 320 ns, and one `IO.succeed(1).runSyncOrThrow()` from about 260 ns to 9 ns. Most of the last came from building a new empty `Context` for every run, which the interpreter now shares.
- **A detached method call fails.** On an Exit, a method that reads the value's field throws: a detached `getOrElse` throws on a Success, while on a Failure, Die or Interrupted it calls the default, as it would attached. On an IO, a method that calls another method on the IO, such as `tap`, `match`, `catchAll` or `timeoutTo`, throws at once. A detached `map`, `flatMap`, `mapError` or other builder stores `undefined` instead of the IO, so the IO it returns dies with a `TypeError` when run. A later recovery can swallow that defect: `const { map } = io; map(f).recover(0).runSync()` gives `Right(0)`. TypeScript rejects a direct detached call to a runner, such as `const { runSync } = io; runSync()`, because the runners declare `this`. It doesn't catch one passed as a callback, such as `[1].map(io.runSync)`, which throws. Call methods on the value, or wrap them: `xs.map((x) => exit.getOrElse(() => x))`.
- **Own keys are only the data.** `Object.keys(exit)` is `["_tag", "value"]` for a Success, and `["_tag", "error"]`, `["_tag", "defect"]` or `["_tag", "fiberId"]` for the others. `Object.keys(io)` is `["effect"]`; before, the effect was under a symbol. A spread copy has no methods. Snapshots of either need re-recording.
- **Test matchers compare IOs by their effect.** `toEqual`, `toStrictEqual`, `toMatchObject` and `toHaveBeenCalledWith` see an IO's `effect` field, so two IOs built the same way from the same values and functions are equal, and IOs with different effects are not. Before, any two distinct IOs were unequal, because each had its own copies of the methods. Two IOs built from different but equivalent closures, such as two `(x) => x + 1` literals, are still unequal. Exits compare by data too: `expect(Exit.succeed(1)).toEqual(Exit.succeed(1))` passes, where it failed before.
- Assigning over a method throws in strict mode, because the prototypes are frozen. `structuredClone(exit)` returns a copy with the data and no methods. `console.log` prints `Success [Exit] { _tag: 'Success', value: 1 }` and `IO { effect: { _tag: 'Succeed', value: 1 } }`.
- functype-react's `structuralEq` now calls two Exits with the same data equal, and two IOs with the same effect equal.

**2.0 (breaking): `Task` is deleted. Use `IO`.** From §1 of #276 (the 2.0 release plan).

- `Task`, `TaskOutcome`, `TaskResult`, `Ok`, `Err`, `TaskParams`, `TaskMetadata`, `TaskSuccess`, `TaskFailure`, the `Sync` / `Async` type aliases, `CancellationToken`, `CancellationTokenSource`, `createCancellationTokenSource` and the `functype/task` entry point are gone. That is about 1,060 lines of source and 2,600 lines of tests.
- `getErrorChain` and `formatErrorChain` move to the error module and keep their behaviour. Import them from `functype`: `Task.getErrorChain(e)` becomes `getErrorChain(e)`. `TaggedThrowable` and `isTaggedThrowable` move with them. `formatError` and `createErrorSerializer` work as before.
- **Upgrade:** each Task call has an IO equivalent.
  - `Task(params).Sync(f, onError)` → `IO.tryCatch(f, onError).runSync()`, an `Either<E, A>`.
  - `await Task(params).Async(f, onError)` → `await IO.tryPromise({ try: f, catch: onError }).run()`. `IO.async(f)` works when the error can stay `unknown`. A `finally` callback becomes `IO.bracket` or `acquireRelease`.
  - `Task.ok(v)` / `Task.err(e)`, `Task.success` / `Task.fail`, and `Ok(v)` / `Err(e)` → `IO.succeed(v)` / `IO.fail(e)`, or `Right(v)` / `Left(e)` for a plain value.
  - A `TaskOutcome` → the `Either` that `run()` returns, or the `Exit` from `runExit()`. `isOk()` → `isRight()`, `isErr()` → `isLeft()`.
  - `Task.fromEither` / `Task.fromTry` → `IO.fromEither` / `IO.fromTry`. `Task.fromPromise(fn)` → `(...args) => IO.tryPromise({ try: () => fn(...args), catch })`. `Task.toPromise(outcome)` → `effect.runOrThrow()`. `Task.fromNodeCallback(fn)` → `IO.tryPromise` around `util.promisify(fn)`.
  - `Task.race(tasks, ms)` → `IO.race(effects).timeout(ms)`, which also stops the losers.
  - `Task.cancellable(fn)` and `CancellationToken` → `effect.runCancellable()` for a `{ result, cancel }` handle, `runExit({ signal })` with your own `AbortController`, or `interruptOn(signal)`. `IO.async` and `IO.tryPromise` thunks receive the run's signal; pass it to `fetch` to stop the request.
  - `Task.withProgress`, `AsyncWithProgress` and task names (`_meta`) have no replacement, because nothing used them. Call your own progress callback inside the effect.
- **Stored Task JSON no longer deserializes.** `Serialization.deserialize` of a `{ "@functype": "Task", "_tag": "Ok" | "Err", … }` envelope, at the top level or nested, now returns a `Failure` for an unknown `@functype` marker. `Task.fromJSON` is gone with it. Convert stored Task values before upgrading. The compiler can't see this change.
- eslint-plugin-functype no longer treats `Task`, `Ok` or `Err` as functype types. `prefer-do-notation` no longer reads a receiver named `task` or `…Task` as a monad, so it reports less.
- The MCP server's `search_docs` no longer lists Task, and `validate_code`'s automatic import no longer names `Task`, `Ok` or `Err`. The site's Task page is replaced by a "Moving from Task" table on the IO page.

**2.0 (breaking): `head`, `last`, `tail`, `init`, `headOption` and `lastOption` are methods on List, Set and LazyList.** From §13 of #276 (the 2.0 release plan).

- Call them: `list.tail()`, `set.head()`, `lazy.lastOption()`. `size`, `length` and `isEmpty` stay properties, and so do Obj's `size` and `isEmpty`.
- The getters hid real work. `tail` and `init` copy the rest of a List or Set, so `while (!l.isEmpty) l = l.tail()` still copies on every step. And a spread, a deep-equality check or a logger that walked a collection's keys ran them: `{ ...lazyList }` read a 1,000,000-item source three times, and never returned on an infinite one.
- **Compile errors:** most reads without the call fail to compile, such as `list.tail.map(f)` or `const x: number = list.head`.
- **No type error:** a read of `head` or `last` without the call in a truthiness check (`if (list.head)`), before `??` (`list.head ?? 0`), in a template string, or passed to something that takes `unknown`, such as `expect(list.head).toBe(1)`, compiles and gets the method itself, which is always truthy. Search for these: the upgrade tool (§6), planned for after 2.0.0, will rewrite every such read on a List, Set or LazyList. A plain text replace is unsafe, because `Http.head` and other libraries' `.head` are already methods.
- **Upgrade:** add `()` at every read of the six accessors on a List, Set or LazyList.

**2.0 (breaking): List, Set, Map, Stack, LazyList and Obj share their methods instead of copying them onto every value.** §14 of #276 (the 2.0 release plan), PR 3, after #540 (Option, Either and Try share their methods) and #542 (IO and Exit share their methods). None of this is a type error.

- Each collection used to be an object literal of 25 to 70 closures. Now each type has one frozen prototype that holds the methods, and a value keeps only its data: `_tag` plus `value` (the array for a List or Stack, the native Set or Map for a Set or Map), `source` (the iterable a LazyList reads) or `data` (an Obj's object). `size`, `length` and `isEmpty` are getters on the prototype that read the data. The 1.27 lazy getters are gone.
- Collections stay frozen per value, as since 1.27.0. Freezing is now most of what a collection costs to build: about 14 ns.
- On Node 24.20.0, against `main` before this change, building each collection and mapping it once takes about: List 1,160 → 43 ns, Set 1,320 → 113 ns, Map 445 → 170 ns, Stack 118 → 42 ns, LazyList 1,600 → 153 ns, Obj 505 → 34 ns (medians of a plain Node script over the built package). Walking a 5,000-item List with `tail()` drops from 7.3 ms to 2.1 ms.
- **A detached method call throws**, because `this` is undefined: `xs.filter(set.has)`, `const { tail } = list`, `ys.map(list.concat)`. Call it on the value, or wrap it: `xs.filter((x) => set.has(x))`. A detached `LazyList.pipe(f)` doesn't throw; it calls `f(undefined)`. List and Set now declare their members with method syntax, so `@typescript-eslint/unbound-method` sees them, and so does Stack's `toValue`.
- **Own keys are only the data.** `Object.keys(List([1]))` is `["_tag", "value"]`. A spread copy has no methods, and spreading a LazyList reads nothing from its source. Snapshots of a collection need re-recording. `structuredClone(list)` returns a copy with the data and no methods, where it threw `DataCloneError` before.
- **The data is reachable.** The array or native Set or Map that a value holds is an own property, typed as read-only only inside functype. Changing it through a cast changes the collection, and `Object.freeze` on the value doesn't stop `set.value.add(x)`. Before, it was hidden in a closure.
- **Test matchers compare collections by their data.** `expect(List([1, 2])).toEqual(List([1, 2]))` passes, and `List([1, 2])` and `List([1, 3])` are unequal, also nested in an object, an array or a Some, and under `toStrictEqual`, `toMatchObject` and `toHaveBeenCalledWith`. Before, two Lists that differed blew the stack inside vitest's comparison, which walked the 1.27 getters, and two equal Stacks, Maps or Objs compared unequal. A List and a Set holding the same elements stay unequal.
- Assigning over a method or a property throws in strict mode, as before. `console.log` prints `List { _tag: 'List', value: [ 1, 2 ] }` instead of 70 functions. A plain-object check such as `Object.getPrototypeOf(v) === Object.prototype` is now false.
- **Some methods return the same value instead of a copy**, when the result would hold the same data: List's `dropRight(0)`, and `span` when every element matches; Set's `dropRight(0)`; Map's `remove` of a missing key; Stack's `pop` on an empty Stack. Code that compared results with `===` sees `true` where it saw `false`.
- functype-react's `structuralEq` now calls two collections with the same data equal. List, Stack and Obj compare element by element. Set and Map compare as the native Set or Map they hold. A LazyList compares its source by reference.

**2.0 (breaking): functype-log drops `loglayer`.** From §12 of #276 (the 2.0 release plan).

- `logLayerAdapter` and `LoggerLive.fromLogLayer` are deleted. functype-log has no runtime dependencies now; `loglayer` is gone from its `dependencies`.
- `createConsoleLogger`, `LoggerLive.console` and `createDirectConsoleLogger` write to the console themselves. The arguments are the same as before: the message alone, or a data object then the message. The data object holds the context, the metadata and the `withError` error under `err`. `fatal` writes with `console.error`. A test that pins this passes unchanged.
- Three cases differ, and the compiler can't see them. A `Promise` in metadata is written as it is, at once, where loglayer waited for it and wrote the result later. An empty `withContext({})` adds nothing, where loglayer wrote `{}` before the message; `child({})` and `withContext({}).child()` also write nothing now, where loglayer wrote `{}`. A `level` that isn't a level name, such as `"WARN"`, now lets every level through with the `sink` option too, as the console already did; before, the sink got nothing.
- **Upgrade:** a consumer that passed a LogLayer instance to `LoggerLive.fromLogLayer` writes a `sink` for the library behind it:

  ```typescript
  const pinoLog = pino()
  const sink: LogSink = ({ level, message, metadata, error }) =>
    pinoLog[level]({ ...metadata, ...(error ? { err: error } : {}) }, message)
  LoggerLive.console({ sink })
  ```

  For trace IDs in logs, read OpenTelemetry's active span in the sink instead of using `@loglayer/plugin-opentelemetry`. functype-log's README shows how, with the same `trace_id`, `span_id` and `trace_flags` field names.

**2.0 (breaking): deprecated and duplicate API is removed, and so is YAML serialization.** From §4 and §7 of #276 (the 2.0 release plan), and #514 (`fromYAML` can't read what `toYAML` writes).

- **`validate` is gone from `Http`'s options** (`HttpRequestOptions` and `HttpMethodOptions`). Use `decode`. For a parser that throws, such as Zod's `.parse`: `validate: X` → `decode: Decoder.fromThrowing(X)`. A throw now reaches `HttpError.DecodeError` as a `DecoderError` leaf, whose `message` is the error's message and whose `cause` is the thrown value; before, `cause` was the thrown value itself.
- **`IO.forEachPar` is gone.** It was an alias of `IO.forEach`, so it ran in sequence: `IO.forEachPar(xs, f)` → `IO.forEach(xs, f)`. To run in parallel, pass `IO.forEach(xs, f, { concurrency })`.
- **`IO.any` is gone.** It was the same sequential chain as `IO.firstSuccessOf`: `IO.any(xs)` → `IO.firstSuccessOf(xs)`. `IO.race` is the one that runs them at once.
- **`createCustomSerializer` is gone.** Use `createTaggedSerializer(marker, tag, fields)`, which also stamps the `@functype` marker.
- **YAML is gone.** `toYAML` leaves `serialize()`'s result and `createSerializer` / `createTaggedSerializer`. `fromYAML` leaves List, Set, Stack, Map, Option, Either and Try, the shared `fromYAML` helper and `createSerializationCompanion`'s result. `SerializationMethods` loses `toYAML` too, so a custom `Serializable` that only adds `toYAML` drops it. Use `toJSON` / `fromJSON`, or `toBinary` / `fromBinary`, which carry the same data. There is no drop-in replacement: stored YAML won't read back, so convert it to JSON with 1.27.0 or later, whose `fromYAML` reads what `toYAML` writes, before upgrading. The output was never YAML a YAML parser could read, because its first line starts with `@`.
- **No type error:** `validate` carried into `Http`'s options through a spread compiles and is ignored, so the response passes through unchecked. Search for `validate` near `Http` calls.
- **Upgrade:** the compiler flags each removed name, and each `validate` written in an options literal as an excess property.

**2.0: empty collections can't be changed through a cast.** A follow-up to the review of #544 (collections share their methods).

- `List.empty()` is still one shared value, and its backing array is now frozen. Before, `(List.empty() as any).value.push(9)` left every later `List.empty()` at size 1 for the rest of the process.
- `Set.empty()` and `Map.empty()` build a new value on each call, because a native Set or Map can't be frozen. That costs about 25 ns per call against 3 ns for the shared value (Node 24.20.0, built package). `Set.empty() === Set.empty()` is now `false`.
- `Base(type, body).doUnwrap()` treats an empty List or Set body as empty. Before, it called `isEmpty()`, but `isEmpty` is a getter, so an empty collection yielded `undefined` as a success. A body whose `head` isn't a method now passes through as itself, like any other value.

**2.0 (additive): `IO.withSpan` traces an effect in a span.** From §11 of #276 (the 2.0 release plan).

- `io.withSpan(name, attributes?)` runs the effect in a span. A `withSpan` inside it nests under it without being passed a parent, as `Effect.withSpan` does.
- functype ships only the contract, `SpanTracer`, with three methods: `start(name, attributes, parent)`, `run(span, fn)`, which runs the body with the span active, and `end(span, exit)`. Provide one with `provideService(SpanTracer, tracer)` or `provideLayer(Layer.succeed(SpanTracer, tracer))`, outside the spans. With none provided, `withSpan` does nothing. It isn't `TracedOption`'s `Tracer`.
- Every outcome closes the span exactly once: success, typed failure, `Die` and interruption. A `race` loser or a timed-out effect closes when it settles. A failure that arrives after the run was cancelled, such as an aborted `fetch`, closes as `Interrupted`. A loser that ignores the signal closes with its own outcome, such as `Success`, and one that never settles never closes its span.
- Because `run` makes the span active, a log sink inside `withSpan` reads the trace IDs, also after an `await`. An OpenTelemetry bridge implements `run` with `context.with`; the IO docs and the README have a sketch. functype has no OpenTelemetry dependency.
- The current span travels with the run, not in the shared services, so parallel children and concurrent runs never see each other's span. `withSpan` works under `runSync` too.
- New public names: `SpanTracer` (the type and its Tag) and `SpanAttributes`.

**2.0 (breaking): `getOrElse` and `orElse` take a function, and `or` is gone.** From §2 of #276 (the 2.0 release plan) and #215 (the `orElse`/`getOrElse` naming issue).

- The names now match Scala, cats, fp-ts and Effect, and both fallbacks are lazy: the function runs only when there is no value.
  - Option, Either, Try, Lazy, Obj and `Extractable`: `orElse(default)` → `getOrElse(() => default)`, and `or(alternative)` → `orElse(() => alternative)`. The result types still widen: `T | T2`, and `Option<T | T2>` (or the matching container).
  - Exit: `orElse(default)` → `getOrElse(() => default)`. It has no container fallback.
  - TracedOption: `orElse(default, label?)` → `getOrElse(() => default, label?)`. The trace event's `op` is now `"getOrElse"`, and `TraceOp` names `"getOrElse"` instead of `"orElse"`.
  - Map: `getOrElse(key, default)` → `getOrElse(key, () => default)`, and `orElse(key, alternative)` → `orElse(key, () => alternative)`. The names were already Scala's; only the arguments change.
  - `isExtractable` now checks for `getOrElse` and `orElse`, so an object with only the 1.x `orElse` and `or` no longer counts.
- **Compile errors:** a 1.x call fails at the argument. `opt.getOrElse(42)` reads "Argument of type 'number' is not assignable to parameter of type '() => …'", and so does `opt.orElse(someOpt)`. A leftover `.or(x)` is a missing property.
- **No type error**, so search for these:
  - A caller typed `any`, or untyped JavaScript. `opt.orElse(42)` there now calls `42()` on a None and throws, and on a Some returns the Option, not the value.
  - An argument typed `any`. A leftover `opt.orElse(JSON.parse(s))` compiles, because `any` passes for the thunk. On a Some it returns the Option itself instead of the value, and on a None it calls the parsed value, which isn't a function, and throws.
  - A default that is itself a function. In 1.x, `opt.orElse(fn)` returned `fn`. Now `opt.getOrElse(fn)` calls it, so write `opt.getOrElse(() => fn)` to get the function back.
  - Side effects in the default. `opt.orElse(compute())` ran `compute()` every time. `opt.getOrElse(() => compute())` runs it only on None, so a log line or a counter in it no longer runs when the value is present.
  - `orElse(() => alt)` written against 1.x, where `orElse` took a plain value. It returned the function itself on a None. In 2.0 the same text means the container fallback and returns `alt`.
- **A literal default keeps its union in `getOrElse`, but not yet in `orElse`.** For `theme: Option<"light" | "dark">`, `theme.getOrElse(() => "light")` is `"light" | "dark"`, as 1.x's `theme.orElse("light")` was (see the `getOrElse` entry above). The container fallback still widens: `theme.orElse(() => Some("light"))` is an `Option<string>`. Write `Some<Theme>("light")`, or annotate the target. A wrong annotation downstream then fails to compile, so this one shows up as a type error.
- eslint-plugin-functype follows. `no-get-unsafe` suggests `.getOrElse(() => undefined /* TODO: default */)`, under the messageId `suggestGetOrElse` (was `suggestOrElse`). `prefer-fold` suggests `a.orElse(() => b)` for `a.isSome() ? a : b`, under `suggestOrElse` (was `suggestOr`), and offers nothing when `b` contains `await` or `yield`.
- **Upgrade:** fix each call the compiler reports, then search for the cases above. The upgrade tool (§6 of #276, the 2.0 release plan), planned for after 2.0.0, will rewrite these with type information. Don't text-replace `.or(` or `.orElse(`: `.or(` is also zod's, and `orElse` is reused with a new meaning, so run the `orElse` → `getOrElse` change before the `or` → `orElse` one, never the other way round.

**2.0 (breaking): Tuple and Lazy share their methods instead of copying them onto every value.** §14 of #276 (the 2.0 release plan), PR 4, after #540 (Option, Either and Try share their methods), #542 (IO and Exit share their methods) and #544 (collections share their methods). Only one change is a type error: a Tuple's `length` is now `readonly`.

- Each Tuple and Lazy used to be an object literal of closures, with 16 own properties on a Tuple and 42 on a Lazy. Now each type has one frozen prototype that holds the methods, and a value keeps only its data. A Tuple keeps `_tag` and `value` (its array). A Lazy keeps `_tag` and `state`.
- **Why building a Lazy cost about 2 µs.** Its three getters, `isEvaluated`, `size` and `isEmpty`, were new closures on every Lazy. No two Lazies shared a hidden class, and turning only those three getters into methods cut building a Lazy from 2,400 ns to 540 ns. That fits V8 keeping an accessor's function in the hidden class. The rest came from `[Symbol.toStringTag]` being first in the literal, which makes each property be added one at a time.
- On Node 24.20.0, against `main` before this change, medians of a plain Node script over the built package: `Tuple([i, 1])` 295 → 7.5 ns, and with `map` 474 → 10 ns. `Lazy(() => i)` 2,340 → 17 ns, and with `map` 4,330 → 60 ns. Building a Lazy and running its thunk for the first time 1,860 → 28 ns. A plain object takes about 7 ns.
- **A Lazy's state is data.** Until the thunk runs, `state` is `{ _tag: "Pending", thunk }`. After that it is `{ _tag: "Evaluated", value }` or `{ _tag: "Failed", error }`, and the Lazy no longer holds the thunk, so whatever the thunk captured can be garbage-collected. Evaluation is unchanged, deferred, run at most once, with the value or the error kept, except in two cases:
  - **A thunk that reads its own Lazy, catches the inner failure and returns a value.** Take one that returns 42. It now gives 42 on every read. Before, every read threw the inner error.
  - **A frozen Lazy can't memoize**, so its thunk runs once per read. Each read still gets the right value or error.
- **A Lazy stays unfrozen**, as in 1.x and like Option, Either and Try, because it memoizes by replacing `state`. A frozen Lazy would need a mutable cell inside it, which freezing wouldn't protect. Its prototype is frozen.
- **Test matchers compare Lazies by their state.** Two evaluated Lazies with equal values are equal. Two pending Lazies are equal only when they hold the same thunk. A pending Lazy never equals an evaluated one, even when it would give the same value. Tuples compare by their elements. Before, any two distinct Tuples or Lazies were unequal. `toEqual`, a spread, `Object.keys` and `console.log` don't run a Lazy's thunk. A snapshot of a pending Lazy does run it, because the snapshot serializer calls `toJSON`, and so can a failure message that prints one.
- **A detached method call throws**, because `this` is undefined: `const { get } = tuple`, `[0, 1].map(tuple.get)`, `const { orThrow } = lazy`. That includes `getOrElse`, `orNull`, `toOption` and the other Lazy methods that catch a failed thunk: a detached call throws a `TypeError` rather than return the fallback. A detached `orElse`, `recover`, `recoverWith` or `tapError` returns a Lazy whose read throws the `TypeError`. A detached `map`, `flatMap` or other builder returns a Lazy that fails with a `TypeError` when read, as an IO builder does, so a later `getOrElse` on it returns the fallback. Lazy's `foldLeft` and `foldRight` now use method syntax, so `@typescript-eslint/unbound-method` sees every Tuple and Lazy member.
- **Own keys are only the data.** `Object.keys(Tuple([1]))` is `["_tag", "value"]`, and `Object.keys(Lazy(f))` is `["_tag", "state"]`. A spread copy has no methods. Snapshots of either need re-recording. `structuredClone` of a Tuple, or of an evaluated Lazy, returns the data with no methods. A pending Lazy still throws `DataCloneError`, because its thunk is a function.
- **Tuples stay unfrozen**, as in 1.x. `length` is now a getter on the prototype that reads the array. Assigning over it, or over any Tuple or Lazy method, throws in strict mode. A plain-object check such as `Object.getPrototypeOf(v) === Object.prototype` is now false.
- **Fixed: Lazy's `filter`, `find` and `toOption` return a real None.** They returned the `None` function itself, hidden behind a cast. It had no `_tag` and no methods, so `isNone()` on the result threw. A check written against the bug, such as `result === None`, is now false. Use `isNone()`.
- **Removed: a Lazy's `typeable` field.** It held `"Lazy"`, wasn't on the type, and no other type had one. Read `_tag`.
- functype-react's `structuralEq` now calls two Tuples with the same elements equal. It compares Lazies by state, as the matchers do, without running a thunk.
- **Upgrade:** call Tuple and Lazy methods on the value, or wrap them: `xs.map((i) => tuple.get(i))`. Re-record snapshots. Replace a Lazy's `typeable` with `_tag`, and `=== None` with `isNone()`. Drop writes to a Tuple's `length`, which the compiler now reports.

**2.0 (breaking): eslint-plugin-functype has one preset, `recommended`, where every rule is `error` or `off`.** From §5b of #276 (the 2.0 release plan). Code here is written by coding agents, which act on what fails their build and pass over a warning, so a preset with warnings mostly taught them to ignore findings. A new `error` fails a build, so this waited for a major.

- **`recommended` is 1.x's `agent` preset.** `strict` and `agent` are gone, and a config that names one fails to load: ESLint reports an `Unexpected undefined config`. `tests` stays, and relaxes `recommended` for test files.
- **Now `error` in `recommended`:**
  - `no-array-mutation` (was `off`): 91 hits across five consumers, every one a real in-place change.
  - `prefer-list` (was `off`): about 96% precise (#362, prefer-list flags only mutable or mutated arrays). It skips Supabase's generated types (any file whose top level exports both `Json` and `Database`), its main false positive.
  - `prefer-option`, `prefer-either`, `prefer-try` (were `warn`): at a real boundary, mark it with `@interop <reason>`, `invariant()` or `Wire<T>`.
  - `no-get-unsafe` (was `off`), allowed in test files.
  - `no-floating-io`, `no-floating-result`, `no-serialize-container` (were `off`). In functype, `no-floating-result` found a real bug: an async `bracket` that dropped a failed release.
  - The React rules `no-getOrThrow-in-render` and `must-fold-on-component-return` (were `off`).
  - `prefer-fold` also checks guards (`checkGuards: true`, from #363, the prefer-fold guard check): `if (e.isLeft()) return …` followed by `e.value` or `e.orThrow()` is reported.
- **Now `off`:** `prefer-flatmap` and `prefer-do-notation` (were `warn`), whose precision is unmeasured. Each moves to `error` once it's measured.
- **`tests`** also turns off `no-floating-result` and `no-serialize-container`, because tests drop results on purpose (`await io.run()` for its side effect) and assert on a container's `JSON.stringify` envelope.
- **A local array that is declared and then changed by a method or an index write is reported once,** by `no-array-mutation` at the change, which is where the fix goes. With type information, `prefer-list` leaves the declaration to it. Without type information `no-array-mutation` reports nothing, so `prefer-list` reports the declaration instead. A mutated field is still reported by both, because `prefer-list` matches fields by name across the file. The dedupe assumes `no-array-mutation` is on, as it is in `recommended`.
- `no-array-mutation`, `no-floating-io`, `no-floating-result` and `no-serialize-container` are type-aware. Without `parserOptions.projectService` they report nothing.
- `prefer-list` treats `Readonly<T[]>` and `Readonly<Array<T>>` as read-only, as it treats `ReadonlyArray<T>` and `readonly T[]`. It reported them as mutable arrays.
- **Upgrade:** replace `functype.configs.strict` or `functype.configs.agent` with `functype.configs.recommended`, add `functype.configs.tests`, then run `eslint` and fix what it reports:
  - A mutable type (`string[]`, `Array<T>`) becomes `ReadonlyArray<T>`, or `List<T>` for a collection you transform.
  - An in-place change (`push`, `sort`, `xs[i] = v`, `xs.length = 0`) becomes a new array (`[...xs, x]`, `toSorted`, `with`) or a fold. A shared buffer, such as a test logger's store, can hold a `List` in a field and replace it on each write.
  - A dropped `Either` or `Try` is handled, returned, or marked with `void` where dropping it is the point.
  - A host that needs a mutable array or a throw: mark the function `@interop <reason>`, or wrap the type in `Wire<…>`.
  - To turn a rule off, set it to `"off"` after `functype.configs.recommended`. For the guard check, set `"functype/prefer-fold": ["error", { "checkGuards": false }]`; a bare `"error"` keeps the preset's options, so the check stays on.

**2.0 (breaking): Identity, Tag, Context and Ref share their methods.** §14 of #276 (the 2.0 release plan), after #553 (Tuple and Lazy share their methods). Still to convert: TracedOption and Layer.

- Each type now has one frozen prototype that holds its methods, and a value keeps only its data. An Identity keeps `_tag` and `id`, a Tag `_tag` and `id`, a Context `_tag` and `services`, and a Ref `_tag` and `value`.
- **Ref compares by its value in test matchers.** Its methods were closures over a hidden variable, so a Ref had no data, and `expect(Ref(1)).toEqual(Ref(2))` passed. Its current value is now an own `value` field, which isn't on the `Ref` type; read it with `get()`. A Ref stays unfrozen, since it changes in place.
- **Tag and Context are frozen**, like the collections. `SpanTracer` and `TestClockTag` are Tags, so they are too.
- **Type changes:** `Identity` and `Ref` gain `_tag` (`"Identity"`, `"Ref"`), and Identity's `isSame` is no longer optional. An object literal typed as one of them, such as `{ id: 1 }`, no longer compiles. Build them with `Identity(v)` and `Ref(v)`.
- On Node 24.20.0, medians of the built package against `main` before this change: `Context.make` 200 → 31 ns, and with `add` about 490 → 110 ns. A Ref built, updated and read about 19 → 2 ns. `Identity(v)` about 5 → 3.5 ns. A Tag got slower, about 5 → 20 ns, from freezing it; code builds one per service.
- functype-react's `structuralEq` now calls two Identities, Tags, Contexts or Refs with the same contents equal. Before, any two were unequal. Two different Refs holding the same value now compare equal, so a `useStable*` hook may keep the first; use `referenceEq` where a Ref's identity matters.
- **Serialized forms change.** `JSON.stringify(Ref(1))` was `{}` and is now `{"_tag":"Ref","value":1}`, so a Ref's value shows in logs and `structuredClone`. An Identity gains `_tag`, and a Tag's keys come out as `_tag`, then `id`.
- **A detached method call throws**, because `this` is undefined: `const { get, set } = Ref(0)`, or `IO.sync(ref.get)`. Call it on the value: `IO.sync(() => ref.get())`.
- **Upgrade:** call Ref, Context and Tag methods on the value. Replace object literals typed as `Identity` or `Ref` with their constructors. Re-record snapshots of these types.

**2.0 (breaking): `IO.gen` records the services it reads and the errors it can fail with.** From #277 (the 2.0 tracking issue).

- `IO.gen` was typed `IO<never, any, A>`, whatever its body did. Now its `R` is the union of the services every yielded IO needs, and its `E` is the union of their errors. A body that yields nothing, or only pure IOs, is `IO<never, never, A>`.
- `provideLayer` now works on an `IO.gen`. Before, it had no requirement to satisfy, so the docs used `provideService` as a workaround.
- `provideLayer` and `provideContext` accept services the effect doesn't name. They required the layer or context to provide only services in `R`, so neither could supply a `SpanTracer`, which `withSpan` reads without requiring it. `provideLayer(Layer.succeed(SpanTracer, tracer))` now compiles.
- A body that yields `any`, or a generator annotated `Generator<any, A, any>` (an old workaround), is `IO<never, unknown, A>`: it still runs, and its error is `unknown`.
- `Exclude` checks services by shape, as `provideService` always has. A layer for a `Database` therefore discharges a requirement for a wider `BigDb` that has every `Database` member, and the run then dies with "Service not found". Give each service a distinct shape, or a brand field, if two can overlap.
- **Upgrade:** two kinds of code stop compiling. Running an `IO.gen` whose services aren't provided now fails, as it fails for any other IO: provide them with `provideLayer` or `provideService`. Code that leaned on the `any` error, such as passing the result where a narrower `E` is expected, now sees the real error type: handle it with `catchTag` or `mapError`, or widen the expected type. A `yield* IO.async(...)` declares `E = unknown`, which absorbs the rest of the union; map it with `IO.tryPromise`'s `catch` to keep the union.

**2.0 (breaking): Layer shares its methods, and keeps its recipe as data.** §14 of #276 (the 2.0 release plan). With it, every value type functype exports follows §14.

- A layer used to be an object literal holding its `build` closure and four more closures. Now one frozen prototype holds `build`, `merge`, `provideToAndMerge`, `map` and `toString`. A layer keeps only `_tag` and a recipe: plain data, such as `{ _tag: "Succeed", tag, service }` or `{ _tag: "Merge", layers }`, which `build` runs. That is how an IO keeps its effect. Layers are frozen, like Tag and Context.
- **Test matchers compare layers by their recipe.** `Layer.succeed(Config, c)` equals another `Layer.succeed(Config, c)`. Before, any two layers were unequal, because each held its own closures.
- **`build` is a method, and always returns a promise.** Before, a `Layer.sync` or `Layer.fromService` whose factory threw made `build` throw synchronously. Now `build` rejects. Through `provideLayer` the run fails the same way. One difference: in a `merge` or `mergeAll`, the other layers' factories now run even when an earlier `sync` or `fromService` factory throws, as they always did for async factories.
- **`Layer` is covariant in its requirements.** A layer that needs fewer services now assigns where one needing more is expected, so `Layer.mergeAll(Layer.succeed(A, a), …)` and `succeed(…).provideToAndMerge(fromService(…))` compile without a cast. Narrowing the requirements is still a type error.
- **`toJSON` gives the layer's kind, not its services:** `JSON.stringify(Layer.succeed(Config, c))` is `{"_tag":"Layer","recipe":"Succeed"}`, as an IO's `toJSON` gives its effect's kind. A logged layer can't print a secret.
- **A detached method call fails:** `const { build } = layer` throws a `TypeError`. A detached `merge`, `provideToAndMerge` or `map` returns a layer that rejects when built.
- **Upgrade:** call Layer methods on the value. Code that called `layer.build(ctx)` and caught a synchronous throw should catch the rejection instead.

**2.0 (breaking): TracedOption shares its methods.** §14 of #276 (the 2.0 release plan).

- A TracedOption used to build six closures per value, and a traced chain builds one value per step. Now one frozen prototype holds the methods, and a value keeps only its data: `_tag`, the wrapped Option (`inner`), `tracer`, `spanId` and `seq`. Only `_tag` is on the `TracedOption` type.
- **Test matchers compare TracedOptions by their data.** Before, any two were equal, because a value held only functions.
- **A detached method call throws**, because `this` is undefined: `const { map } = traced`.
- **Upgrade:** call TracedOption methods on the value. A `TracedOption` object literal no longer type-checks without `_tag`; build one with `TracedOption(option, tracer, spanId)`.

**2.0 (breaking): a detached method passed to an IO step or a Layer dies, instead of reading the step.**

- The interpreters called a step's callbacks as methods of the step: the thunk of `IO.sync` and of the `IO(...)` constructor, the functions given to `map`, `flatMap`, `mapError`, `recoverWith`, `catchAll`, `fold` and `match`, the `use` and `release` of `bracket`, `bracketExit` and `acquireRelease`, and `IO.gen`'s generator. Layer did the same with the factories of `sync`, `effect`, `fromService` and `fromServiceEffect`, and with `map`'s function. So a detached method got the step as `this`. `IO.sync(ref.get)` succeeded with `undefined`, `IO.sync(Some(1).orThrow)` did too, and `.map(ref.set)` changed nothing and succeeded.
- Each callback is now called without a receiver. A detached method throws, as it does outside an IO, and the run ends in a `Die`; under the `IO(...)` constructor, which declares `E = unknown`, it is a typed `Failure`. A `Layer.sync` or `Layer.fromService` whose factory is a detached method fails to build. That makes the "a detached method call throws" notes above true inside an IO too.
- Plain callbacks, such as `(x) => ref.set(x)`, behave as before, and the cost is unchanged: a 50-step `map` chain under `run()` measured about 850 ns before and after (Node 24.20.0, built package).
- **Upgrade:** wrap the method: `IO.sync(() => ref.get())`, `.map((x) => ref.set(x))`. Code that passed a detached method used to get `undefined` silently, so any such call was already a bug.

**2.0 (types only): `@typescript-eslint/unbound-method` sees every method of List, Set, Map and Obj.**

- They inherited 45 members through `Omit<FunctypeBase, …>`, `Omit<Functype, …>` and `KVTraversable = Omit<Traversable, …>`, such as `list.forEach`, `list.contains`, `set.serialize`, `map.reduce` and `obj.getOrElse`. A member reached through a mapped type has no declaration, so the rule skipped it, and a detached call to it throws on the shared prototypes.
- The bases are split instead. `Reducible` holds Traversable's `size`, `isEmpty`, `contains`, `reduce` and `reduceRight`, and `Traversable` is `AsyncMonad` plus `Reducible`. `FunctypeCore` is FunctypeBase without the monad's members, and `FunctypeValue` is Functype without them. The collections extend `FunctypeCore` and `Applicative`, and Obj extends `FunctypeValue`. `KVTraversable` is now `Reducible`. Each type's members are unchanged.
- A probe detaching 14 of those members is reported 14 times, against none before. `test/internal/no-mapped-bases.spec.ts` fails if an interface in src extends a mapped type again.
- New exported types: `Reducible`, `FunctypeCore` and `FunctypeValue`.
- The generated interface data behind `npx functype` and the MCP server now lists what the `Omit` hid. What they show changes only for List and Set, which gain `Applicative`: the rest was already added by hand. The parser also reads Option and Try again, through `OptionBase` and `TryBase`, since they became unions.
- `KVTraversable<A>` is now covariant in `A`, like `Traversable`. Before, the `Omit` alias was compared by structure, so a `KVTraversable<Animal>` assigned to a `KVTraversable<Dog>`.

**2.0: IO runs chains of any length, and `run()` is faster over synchronous steps.** Fixes #560 (IO overflows the stack on chains of 10,000 steps).

- Both interpreters were recursive, one call per step. 10,000 chained `flatMap`s threw a `RangeError` under `runSync()` and `run()`. Under `runSync()`, so did a recursive loop, an `IO.gen` with 10,000 yields and a `repeatUntil` run 10,000 times. Now each interpreter is a loop over a stack of the steps waiting on their inner effects, so all of these run to 1,000,000 steps.
- `bracket`, `all`, `withSpan`, `interruptOn`, `race` and `timeout` run their inner effects in a nested loop. Under `run()` each starts on a fresh call stack, one microtask later, so nesting them is unbounded too: 30,000 nested levels of each pass. That microtask costs each such step about 100 to 200 ns more than before: a `bracket` about 270 → 450 ns, a `withSpan` with no tracer about 160 → 270 ns. If the region is cancelled during it, the step doesn't start. Under `runSync()` there is no fresh stack to start on, so nesting them, a `withSpan` inside a `withSpan` and so on, overflows after a few thousand levels.
- `run()` now awaits only a step that returns a promise, and runs synchronous steps back to back. On Node 24.20.0, a 50-step chain under `run()` went from about 5,300 to 1,600 ns. Under `runSync()` it is about the same. A one-step `runSync()` costs a few nanoseconds more.
- **Behavior change: an effect's synchronous steps run without a break.** Under `run()`, every step used to wait a microtask, so other queued work could run between two steps. Now a run of synchronous steps finishes first. In an `IO.race` of effects made only of synchronous steps, the first one listed now wins. A child that starts with one of the nested steps above starts a microtask later, so a plain sibling can still beat it: `IO.race([a.withSpan("x"), b])` returns `b`, as before. In an `IO.all` where one synchronous child fails, a synchronous sibling runs to its end, or to its first asynchronous step, before the abort lands. An `IO.async` or `IO.sleep` step still yields, as before.
- **Behavior change: a `bracket` or `bracketExit` whose release fails reports the failure under `run()`.** It replaces the use step's outcome, as a throwing `finally` does, and as `runSync()` already did. Before, `run()` dropped it and returned the use step's outcome. A `bracketExit` whose `use` callback throws now runs its release, as `bracket` does. A release callback that returns something other than an IO is a `Die`; it used to be ignored.
- **Upgrade:** nothing to change, unless code relied on `run()` ignoring a failed release, or on other work running between two synchronous steps of an effect. To yield between steps, add an `IO.sleep(0)`.

**2.0 (breaking): IO's common wrong calls fail with a message that says what to do.** Roadmap 7a ("types that reject the wrong call"). The cases come from the wrong calls the doc type-checks found, and from this release's reviews.

- **`run()` on an IO whose services aren't provided** names them and the fix. Before: "The 'this' context of type 'IO<Db, never, string>' is not assignable to method's 'this' of type 'IO<never, never, string>'". Now the expected `this` is `{ "Provide these services first, with provideLayer or provideService": Db }`. This covers `run`, `runOrThrow`, `runSync`, `runSyncOrThrow`, `runExit`, `runOption`, `runTry` and `runCancellable`.
- **`catchTag` where nothing has a `_tag`** says to use `catchAll` or `recoverWith`. Before, it said `'"Boom"' is not assignable to parameter of type 'never'`. On an IO that can't fail (`E = never`), it says there is nothing to catch.
- **`IO.gen` accepts only IOs in a `yield`.** Before, anything with a `Symbol.toStringTag` passed, so `yield Promise.resolve(1)` compiled and died at run time, and `yield Option(5)` compiled. Both now fail to compile. The error is reported on the generator passed to `IO.gen`, not on the `yield` line, and names the yielded type: "Property '[IOEffectKey]' is missing in type 'Promise<number>'".
- **A bare `yield` in `IO.gen` gives `unknown`, not `any`.** `const x = yield IO.succeed(1)` used to make `x` an `any`, which hid every later mistake. Write `yield*`, which gives the IO's value.
- The same messages appear under TypeScript 7.0.2.
- **Upgrade:** provide an IO's services before running it, as before; only the message changed. Replace `yield io` with `yield* io`. A generator annotated `Generator<any, A, any>` still compiles.

**2.0: `IO.gen` runs about 20% faster.** It was the one benchmark where Effect 4.1.5 led, at about 0.8×.

- `IO.gen` is now its own step. The interpreter loops drive the generator, one `next` per yielded IO, instead of building a `flatMap` step and a closure for every yield.
- An IO's `[Symbol.iterator]`, which `yield*` reads, is a small hand-written iterator instead of a generator object.
- On Node 24.20.0, medians of the built package against `main`: 1 yield about 410 → 370 ns, 10 yields about 900 → 710 ns, and 100 yields about 5,600 → 4,000 ns. Effect's 10-yield `Effect.gen` measured 725 to 754 ns on the same machine.
- Behavior is unchanged:
  - each run starts a fresh generator;
  - a failure short-circuits without resuming it;
  - a throw in the body is a `Die`;
  - a cancelled region stops before resuming it, and a body that aborts its own region before returning ends interrupted.
- **Upgrade:** an IO's `[Symbol.iterator]()` is now typed `Iterator<IO<R, E, A>, A, unknown>` rather than `Generator<…>`, so it has no `return` or `throw` method. `yield*` needs neither. A value that isn't an IO but was yielded through an `any`, such as an Option, now ends the run as a `Die` whose message names `IO.gen` and the fix, where it used to run through its own `flatMap`.

**2.0: functype-mcp-server's `validate_code` lints too.** Roadmap 7c: an agent checking a snippet sees the errors its build would show, not only type errors.

- After the snippet type-checks, `validate_code` lints it with eslint-plugin-functype's `recommended` preset. That is the preset a project's build runs, with every rule `error` or `off`.
- The type-aware rules run too, such as `no-floating-result` on a dropped `Either` and `no-array-mutation` on a `push`. The linter reuses the TypeScript program the type check built, so it adds no measurable time per call: about 71 ms with or without lint, on Node 24.20.0.
- A snippet now passes only with no type errors and no lint errors. The result gains a `lint` field with each finding's line, column, message and rule. The tool's text lists type errors and lint errors under their own headings.
- A snippet also fails when lint itself can't run: a parse failure, a file ESLint has no config for, or a rule that throws. So does an unused `eslint-disable` comment, which a project build only warns about by default.
- **Upgrade:** a snippet that passed before can now fail on a lint rule. Pass `lint: false` to check types alone. functype-mcp-server now depends on `eslint`, `@typescript-eslint/parser` and eslint-plugin-functype.

## 1.27.2 - 2026-11-21

- **Fixed: a `bracket` whose release fails no longer reports success under `run()`.** The async interpreter ran the release and dropped its outcome, so a release that died, such as a failed commit or close, left the run reporting the use step's result. `runSync()` already reported the failure. Now the failed release replaces the outcome under `run()`, `runOrThrow()` and `runExit()` too, as a throwing `finally` does. The same holds for `bracketExit`.
- **Fixed: a `bracketExit` whose `use` callback throws runs its release.** Before, the throw skipped the release, so the resource leaked. The release now runs, and under `run()` it receives a `Die` exit. `bracket` already ran its release in that case.
- **Behavior change:** under `run()`, `runOrThrow()` and `runExit()`, a release that fails, dies or is interrupted now decides the outcome. A run that reported success now fails. A run that already failed, or was cancelled, now reports the release's error instead of the use step's error or the cancellation. A `bracketExit` release now also runs when `use` throws. Code whose release succeeds is otherwise unchanged.

## 1.27.1 - 2026-11-19

- **functype-mcp-server runs on SomaMCP instead of FastMCP.** The tools, their arguments, defaults and replies, and stdio work as before. `TRANSPORT_TYPE=httpStream` still serves `/mcp` on loopback by default, with `set_functype_version` left off. HTTP clients see four changes:
  - **The legacy SSE endpoint, `/sse`, is gone.** A client configured with `http://…/sse` gets a 404. Point it at `/mcp`, the Streamable HTTP endpoint every current client supports.
  - **No CORS headers.** A browser page calling the server directly fails its preflight; desktop and CLI clients are unaffected.
  - **Bad tool arguments come back as a tool result with `isError: true`,** not a JSON-RPC `-32602` error, so the SDK client's `callTool` resolves instead of throwing.
  - **The HTTP endpoint is stateless:** no `Mcp-Session-Id`, and `GET` or `DELETE` on `/mcp` answers 405. `/health` returns JSON, and `/ready` is gone.

  It drops FastMCP's dependencies along with every security advisory `pnpm audit --prod` reported in them, and adds none.

- **eslint-plugin-functype: `prefer-flatmap` no longer reports a `.map` on an Option, Either, Try, Lazy, Obj, Exit, TaskOutcome or IO value** (#520). Their `flatMap` expects the same container back, so when the callback returns an array, `.flatMap` won't compile. The rule already skipped a receiver written as a constructor call, such as `Option(x).map(…)`. With type-aware linting it now also skips any value of those types, however it was built: a variable, a parameter or a function's return. Without type information, only the constructor call is recognized, as before. The chained form, `.map(…).map(…)`, gets the same exemptions; before, it had none. Arrays, tuples and functype's `List` and `Set` still report, because their `flatMap` takes an iterable.

- **`takeRight(NaN)` keeps nothing on List, Set and LazyList,** the way `take(NaN)` and `take(0)` do. It used to return every element. `LazyList.take(NaN)` also returned every element, and now keeps nothing too.

- **eslint-plugin-functype's `meta.version` reports the published version.** It was hard-coded to `2.0.0`; it now comes from `package.json` at build time.

- **The `functype` Claude plugin runs `functype-mcp-server@latest`** and is now version 1.1.4, so an installed plugin updates and picks up the SomaMCP server. Before, `npx` could keep serving an older cached copy.

## 1.27.0 - 2026-11-15

- **`List`, `Set`, `Map`, `Stack`, `LazyList` and `Obj` are 2 to 17 times cheaper to build** (#511). Building a `List` cost about 35 times an `Option`, even an empty one. A getter anywhere in an object literal makes V8 define each of its ~60 properties one at a time on every call. So these literals now hold no getters. Values that can't change after construction, such as `List`'s `size`, `length`, `isEmpty`, `head` and `last`, are plain properties. The getters that must stay lazy, such as `tail` and `init`, are attached after the literal from one shared set. Per construction, on Node 24: `List` 3.91 → 0.63 µs, `Set` 2.55 → 0.70, `Map` 1.45 → 0.16, `Stack` 1.06 → 0.06, `LazyList` 1.39 → 0.63, `Obj` 1.68 → 0.25. There's no API change. These behaviour changes come with it:
  - **Instances of these six types are frozen.** Their derived properties stay read-only, as they were as getters, and freezing costs about 0.05 µs. Marking just those properties read-only cost 4 µs. A frozen instance also rejects new properties and replaced methods, so `list.extra = 1`, `vi.spyOn(list, "map")` or patching a method on an instance now throws a `TypeError` in strict mode. So does a `Proxy` whose `get` trap returns a wrapped method, because a frozen target's proxy must return the real value. Spy on or wrap the function that builds the value instead.
  - **The lazy getters read the instance through `this`.** Reading one with a different receiver, as `Reflect.get(list, "tail", other)` does, now throws. Normal reads, destructuring and spread work as before.
  - **`List` and `Stack`'s `toValue()` returns a copy of the elements.** It returned the internal array, so changing the result changed the collection, and `size` would now go stale.
  - **`size` is now fixed at construction.** Native callbacks still receive the backing array as their third argument, so `list.forEach((x, i, arr) => arr.push(9))` still changes the elements, but `size`, `length`, `head` and `last` no longer follow. Changing that array was never supported.
- **`fromYAML` reads what `toYAML` writes** (#514). Since 1.2.0, `serialize().toYAML()` writes a `@functype` line first, and every `fromYAML` still read fixed line numbers from the older two-line format. So `List`, `Set`, `Stack`, `Map`, `Option` and `Either` threw on their own YAML, and `Try.fromYAML` read a `Success` back as a `Failure`. They now read each field by its key, through the parser `createSerializationCompanion` already used, and rebuild the value the way `fromJSON` does. YAML in the older format still reads, and so does a value containing `": "`. Other changes that come with it:
  - **`fromYAML` rejects another type's YAML** with the error `fromJSON` already gave, such as `List.fromYAML: expected @functype="List", got "Set"`. Before, it threw a `SyntaxError` or, for `Try`, returned a `Failure`.
  - **The shared YAML parser reads `value: undefined` as `undefined`,** not the string `"undefined"`. `toYAML` writes that line for an undefined value, such as `Try(() => undefined)`. It also reads `\r\n` line endings and indented keys. These also change `fromYAML` from `createSerializationCompanion` and `functype/serialization`.
  - **`Stack.fromJSON` with a `null` value gives an empty `Stack`** instead of throwing a `TypeError`, as `List`, `Set` and `Map` already did.
  - **`Try.fromJSON` with a `null` error gives a `Failure` with an empty message** instead of throwing a `TypeError`. On the 1.1.0 flat shape, a `stack` that isn't a string is now left off the error.

## 1.26.1 - 2026-11-14

- **`Throwable.apply` keeps an error-shaped object's `cause`.** A plain object whose `cause` is an `Error` now gives a `Throwable` with that `cause`. Before, the cause was dropped, because the property copy skips names `Throwable` already has. This reached functype-os: every async `Fs` failure is an `FsError` passed through `Err`, so `result.error.cause` was `undefined`, and the system error's `code` (`ENOENT`, `EACCES`) and `path` were reachable only through the untyped `result.error.data`. They're now on `result.error.cause`. A `cause` that isn't an `Error` is still left out. Because these errors now have a cause, `formatError` and `Task.formatErrorChain` print one more `↳` line for them, `Task.getErrorChain` returns one more entry, and `createErrorSerializer` and `serialize()` include the cause.

## 1.26.0 - 2026-11-08

- **`every(p)` on `Option`, `Either` and `Try`** (#481), the dual of `exists` and Scala's `forall`. It gives `true` when there's no success value, as `[].every(p)` does, and `p(value)` otherwise. "Absent, or present and matching" no longer needs `fold(() => true, p)`, and `exists` isn't the tempting wrong answer: it gives `false` for `None`. It's declared on `Option` and on `FunctypeSum`, not on `ContainerOps`, which `Lazy`, `Obj` and `TaskOutcome` implement without it. Like other methods added in 1.x, it's a required member, so a type outside functype that implements `FunctypeSum` needs to add it.
- **`List` and `Set` collection methods return `List` and `Set`** (#480). `drop`, `dropRight`, `dropWhile` and `flatten` on `List`, and every positional method on `Set` (`take`, `takeWhile`, `takeRight`, `drop`, `dropRight`, `dropWhile`, `tail`, `init`), were typed as `FunctypeCollection`, so `list.drop(1).get(0)` didn't compile. They already returned a real `List` or `Set` at runtime. A type test now finds every `CollectionOps` method that returns the collection's own type and fails if `List` or `Set` doesn't override it.
- **`drop`, `dropRight` and `List.dropWhile` return the right elements.** A count of 0 or less, or `NaN`, now drops nothing, as `take` already treated it, and a fractional count drops its whole part:
  - `dropRight(0)` returned an empty collection; it now returns everything. So does `dropRight(NaN)`.
  - A negative count counted from the end, so `drop(-1)` kept only the last element; it now drops nothing.
  - `List.dropWhile` kept the last element when every element matched; it now returns an empty `List`.
- **`List.flatten` spreads any non-string iterable, as `Set.flatten` already did, and both are typed by what they return.** `List.flatten` only spread native arrays, so a `List` of `List`s came back unflattened. It now also spreads `List`, `Set`, `Map` (into entries) and `Either`, where a `Left` contributes nothing. `List<number[]>` and `List<List<number>>` give `List<number>`, a mix of values and arrays gives the value type, and an explicit type argument still works. Strings stay whole and are typed that way: `List<string>.flatten()` is `List<string>`. For characters, use `flatMap((s) => [...s])`.

- **Correction to the 1.24.1 note on `@eslint/eslintrc`.** It says `npm audit` flags `minimatch` 3.x under GHSA-g3hv-75wg-m249. `npm audit` no longer does, because GitHub narrowed that advisory on 2026-11-04 to `>=7.0.0 <11.0.1`. The note's instruction still holds: a project that imports `FlatCompat` must declare `@eslint/eslintrc` itself.
- **functype-react: `IOQueryError.name` is now its cause's tag.** A failure with a `_tag` takes that tag as its `name` (`OAuthFlowError`, `HttpStatusError`), so error trackers stop grouping a closed popup with a 500. A functype `TypedError` takes its code (`NOT_FOUND`), and a `Throwable` takes its own name when it has one, because they all share the tag `Throwable`. A defect or an untagged cause keeps `IOQueryError`. If you match on `error.name === "IOQueryError"`, use `isIOQueryError(error)` or `instanceof IOQueryError` instead; both work as before.
- **eslint-plugin-functype: `prefer-option` now says when `Wire` is the fix.** Its message used to offer only `Option`, so people and agents converted rows and bodies that needed to stay as they were. It now ends "If this is a row, body or payload shape, wrap the type in Wire<…>". One union holding both `null` and `undefined`, as a type alias's body or a type-literal or interface member, gets its own message and no `Option` suggestion, and so does an optional member that can also be `null` (`a?: T | null`), because left out, cleared and set are three states and `Option` has two. That message names both fixes: `Wire<…>` for a row, body or payload, or, for a value that only meant "may be absent", dropping one of its two spellings of absent. The rule never reports code it didn't report before. A union nested in a union is now read as one, so `(string | null) | undefined` is reported once instead of twice, and `(string | null) | number` and `(string | number) | null` aren't reported, the same as `string | number | null`. The Wire docs add a "Wire or Option?" section.

## 1.25.1 - 2026-11-06

- **functype-log: `withContext` no longer changes the logger it's called on.** On the console, `fromLogLayer` and `logLayerAdapter` paths, `const reqLog = log.withContext({ c: 1 })` also put `c: 1` on `log` and on every logger made from it, so one request's context could reach another's logs. It now returns a separate logger, as the sink and test loggers already did. If you call `withContext` and ignore the result, that call now does nothing. A `setLevel`, `addTransport` or `muteContext` on your root `LogLayer` after that no longer reaches loggers already derived from it, as with `child()`.

## 1.25.0 - 2026-11-06

- **functype-log: `createConsoleLogger` now honors `level`.** It accepted the option and ignored it, so `{ level: "warn" }` still wrote `info`. This also fixes `LoggerLive.console` and `createDirectConsoleLogger`. If you pass `level` today, you'll now see fewer logs: the ones you asked to drop.
- **functype-log: new `sink` option, `(entry: LogEntry) => void`.** It hands each entry to your function instead of a console, for pino, a vendor, or OpenTelemetry trace IDs read from the active span. It doesn't use loglayer, so it's the path to build on: `LoggerLive.fromLogLayer` and `logLayerAdapter` are planned for removal in 2.0. Works through `createConsoleLogger`, `LoggerLive.console` and `createDirectConsoleLogger`, and exports a `LogSink` type.

## 1.24.1 - 2026-11-04

- **`eslint-config-functype` no longer installs `@eslint/eslintrc`.** It declared the package and never imported it, which put `minimatch` 3.x in every consumer's tree. `npm audit` flags that copy under GHSA-g3hv-75wg-m249, although 3.x lacks the affected code and has no newer release to move to. A project that imports `FlatCompat` and relied on getting it this way must now declare `@eslint/eslintrc` itself.

## 1.24.0 - 2026-11-03

- **The eslint pair now has working configs for test files.** `eslint-config-functype`'s `test-overrides` was an empty extension point, so tests linted under `recommended` failed on patterns that are normal in tests. On SomaMCP's tests that was 85 of 105 problems. It now turns off `@typescript-eslint/require-await` and `@typescript-eslint/no-unnecessary-condition`, and also matches `.tsx`, `.mts` and `.cts` test files. `eslint-plugin-functype` adds `configs.tests`, which turns off its own `prefer-option`, `prefer-either` and `prefer-try` for the same files. They change no other rule. Put both after your recommended configs: `[recommended, functype.configs.recommended, testOverrides, functype.configs.tests]`. Anyone already spreading `test-overrides` only loses problems.

## 1.23.0 - 2026-10-31

- **`prefer-either` no longer reports a router's control-flow throws.** TanStack Router, React Router and Remix redirect or show Not found only when a loader or route guard throws `redirect()`, `notFound()` and the like, so `throw redirect({ to: "/" })` is the router's API, not an error. The rule now skips a throw of one of those helpers when it's imported from `@tanstack/react-router`, `@tanstack/router-core`, `react-router`, `react-router-dom`, `@remix-run/node` or `@remix-run/cloudflare`, under any local name or through a namespace import. A local `redirect` helper, `throw new Response(…)`, and every other throw in the same function are still reported, which an `@interop` tag on the route couldn't do. A new `hostThrows` option adds modules or helpers to the defaults, and a module set to `[]` turns its defaults off.

- **`prefer-option` gives `a?: T` and `a: T | undefined` the same verdict.** On a type-literal or interface member, or a parameter, `a?: string` was never reported but `a: string | undefined` and `a?: string | undefined` were, so the rule taught people to make a required key optional just to silence it, and it fought `exactOptionalPropertyTypes`. Both spellings mean "may be absent", so both are now skipped there. `T | null`, return types, variables, class fields and generic arguments are still reported. A new `checkOptionalMembers` option reports both spellings instead, `a?: T` included.

- **eslint-plugin-functype has a `no-serialize-container` rule.** It reports an `Either`, `Option`, `List` or other functype container passed to `JSON.stringify()` or a `.json()` sink such as Hono's `c.json`, anywhere inside the value, with the path in the message. A container serializes as its `{_tag, value}` envelope, so the client reads `undefined` fields. Calling `.toJSON()` or `.serialize()` first marks the envelope as deliberate. It's type-aware, `error` in `strict` and `agent`, and `off` in `recommended` until 2.0. On agent-todo's API before its fixes, it found the 4 calls that project fixed by hand, including a `GET /billing` that told every paying user their billing account wasn't linked, and on functype's own packages it reports nothing.

- **`prefer-do-notation` no longer rewrites code, and no longer reports arrays.** Its autofix ran even at `warn`, so `eslint --fix` (which `ts-builds validate` runs) rewrote any `a && a.b && a.b.c` in a file that imports `Do` into code that dropped the last property and didn't compile. On a long `flatMap` chain it added a TODO comment on every pass, ten per run. The rule now reports only, and:
  - counts a chain only when it starts from a monad. With type information the type decides; without it, a monad constructor, a monad-typed identifier, or a monad-like name does. An array's `.flatMap(…)` chain is no longer reported.
  - reads mixing along the chain, from what each step returns, so monads built inside an array's callbacks, and a step that converts with `.toOption()`, aren't a mix.
  - reads a guard chain from the AST: each operand must be a property of the one before. It points at optional chaining (`a?.b?.c`) now, not Do notation.
  - reports each chain once, at its outermost step, and no longer counts the receiver as a step, so `Option(x).flatMap(f).flatMap(g)` is 2 deep, not 3.

  On agent-todo and functype's own packages, the 9 reports 2.122.0 made were all false positives, and none remain.

- **eslint-plugin-functype has a `no-floating-result` rule.** It reports a statement that computes an `Either`, `Try` or other result that can carry a failure and drops it, such as `await userService.updateSubscription(id, plan)` on its own line, so a failure is silently ignored. A chain through `.tapError(…)` or `.tapLeft(…)` counts as handled, unless a later `.flatMap(…)` brings in a new failure, and `void` marks a deliberate drop. It's type-aware, `error` in `strict` and `agent`, and `off` in `recommended` until 2.0. On agent-todo's API it found the 20 real drops that project had fixed by hand, and on functype's own packages it reports nothing.

## 1.22.0 - 2026-10-30

- **The Claude plugins update again.** An installed plugin picks up changes only when its version in `.claude-plugin/marketplace.json` changes, and neither plugin's version had moved since 2026-04-18 while both skills kept changing. The `functype` plugin is now 1.1.0 and `functype-developer` 1.0.3, so updating the plugins brings in six months of skill changes, including the wrong calls the doc type-checks found and fixed. A new check (`scripts/sync-plugin-lock.ts`, run by functype's tests) fails when a plugin's skills change without a version bump.

- **eslint-plugin-functype has an `agent` preset**, `functype.configs.agent`, for code a coding agent writes. An agent acts on what fails its build and passes over a warning, so the preset has no warnings: every rule is `error` or `off`. It errors on everything `strict` does, plus `no-floating-io`, `no-getOrThrow-in-render` and `must-fold-on-component-return`, which `strict` still warns on. It turns off `prefer-flatmap` and `prefer-do-notation` until their precision is measured, and `prefer-list`, whose in-place-change case `no-array-mutation` covers with type-aware linting. `recommended` and `strict` are unchanged.

## 1.21.1 - 2026-10-28

- **functype-os and functype-react are back on the 1.x API.** 1.21.0 was cut from `main`, the 2.0 branch, so those two packages shipped 2.0's breaking changes in a minor release: functype-os's async methods returned `IO` instead of `TaskResult`, and functype-react's `useTask` / `useTaskPromise` / `useTaskValue` / `<TaskBoundary>` became `useIO` / `useIOPromise` / `useIOValue` / `<AsyncBoundary>`. 1.21.1 restores the 1.20.0 API for both. If you already moved to the `IO` names on 1.21.0, move back to the `Task` names; the `IO` versions return in 2.0.
- **eslint-plugin-functype keeps the two React rules from 2.121.0** (`no-getOrThrow-in-render` and `must-fold-on-component-return`), so 2.121.1 doesn't remove a rule anyone has turned on.
- **`pnpm release` refuses a 1.x release from `main`.** While `release/1.x` exists, `main` releases only the next major. The guard takes effect on `main` once this release merges forward.

## 1.21.0 - 2026-10-26

Released from `main` by mistake: functype-os and functype-react carried 2.0's breaking `IO` changes, reverted in 1.21.1. The core `functype` package is the same as 1.20.0.

- **functype-mcp-server's `fast-uri` is 3.1.9**, which fixes four advisories (GHSA-w74x-v6f9-j3xg, GHSA-xhq7-xmqj-769h, GHSA-wjr9-j795-jxcr, GHSA-333x-w4r6-6crp). It reaches the server through ajv.

**eslint-plugin-functype: two React rules, `no-getOrThrow-in-render` and `must-fold-on-component-return`.** They fire only inside a React component (a PascalCase function with JSX) or a hook (`use*`), and are `off` in `recommended` and `warn` in `strict` while they're measured.

- `no-getOrThrow-in-render` reports a bare `.orThrow()` (or the older `.getOrThrow()`) in a component's or hook's own body, where a missing value throws during render and unmounts the tree. A call guarded on the same value is not reported: inside a branch whose test proves the value is there (`isSome()`, `!o.isNone()`, `isEmpty`, through `!` / `&&` / `||`), or after an early return or throw on the missing case, an else-if chain whose branches all exit, or `invariant(o.isSome(), …)`, and neither is `.orThrow(error)` or code in an event handler or effect.
- `must-fold-on-component-return` reports a component that picks what it renders with an early return on `isNone()` / `isLeft()` / … or with `isSome() && <X />`, and points at `.fold(…)` or `<MatchOption>` / `<MatchEither>` / `<MatchTry>`. Ternaries and if/else stay `prefer-fold`'s, so nothing is reported twice.
- Both honor `@interop <reason>`, work without type information, and with it require the receiver to be a functype container. functype-react's README now says how to turn them on; it had promised them for a later release.

## 1.20.0 - 2026-10-24

- **`toString()` prints an `Error` by name and message.** `Try`, `Either` and `Option` printed an `Error` as `{}`, because an Error's name and message aren't enumerable, so a failed `Try` read `Failure({}))`. It now reads `Failure(TypeError: bad input)`, and `Left(new Error("boom"))` reads `Left(Error: boom)`. `Try`'s `Failure` also lost a stray `)`. An Error from another realm (a `vm` context or iframe) counts too, and an Error whose `toString` or `message` throws falls back to the old output instead of throwing. Only `toString()` changed: serialization (`serialize()`, `toJSON()`) prints an `Error` as before.
- **`Stack.of` and `LazyList.of` take any number of values**, like `List.of` and `Set.of`. They took one, so `Stack.of(1, 2, 3)`, as the cheatsheet and `npx functype` showed it, was a type error (TS2554), and from JavaScript built `Stack(1)`. `Stack.of(1, 2, 3)` now equals `Stack([1, 2, 3])`, and `LazyList.of(1, 2, 3)` equals `LazyList.from(1, 2, 3)`. One-value calls behave as before.
- **`Http`, `HttpError`, `Decoder` and `DecoderError` carry the `_tag` their type declares.** Each companion was typed with a `_tag` (`"Http"`, `"HttpError"` and so on) but built from an empty object, so the field was `undefined` at runtime. It now holds the declared value. The types are unchanged.
- **`no-imperative-loops` no longer offers a `.forEach` rewrite.** The editor quick-fix rewrote a simple `for..of` to `.forEach(...)` and a `for..in` to `Object.keys(...).forEach(...)`, the one replacement the rule's message calls a last resort. The rule reports the same loops with the same messages; only the suggestion is gone. It was never an `--fix` autofix, so no code changes on its own.
- **The docs site's API and source links work.** Most type pages' "API Documentation" links pointed at `/api-docs/modules/…`, a folder TypeDoc never writes, so they were 404s, and several "View Source" links pointed at `src/…` from before the monorepo move. They now point at the page TypeDoc writes for the type (for Either, `interfaces/EitherBase.html`, where its methods are) and at `packages/functype/src/…`. The home page's "See Examples" link pointed at a folder that doesn't exist. A new test checks every such link against the real export, the folder TypeDoc writes it to, and the repo's paths.
- **The API reference has pages for `IO`, `Exit`, `Layer`, `Tag`, `Context`, `Lazy`, `Ref`, `TestClock` and `TestContext`.** Each is exported twice, as a value and as a type-only alias such as `type { IO as IOType }`, and the module listed the alias first. TypeDoc names a symbol after the first export it meets, so their pages were titled `IOType`, `ExitType` and so on, and `IO`'s constructors (`IO.sync`, `IO.succeed`, `IO.tryPromise` and the rest) sat on a page called "Type Alias IOType". The modules now list the value first, so each type gets `interfaces/<Name>.html` for its methods and `variables/<Name>.html` for its constructors. The exports themselves are unchanged: `IOType`, `ExitType` and the other aliases still import as before. A test keeps the order in each module's `index.ts`.

## 1.19.0 - 2026-10-22

- **`Reshapeable` is exported as a type.** `Do` over a mix of Either and List returns `Reshapeable<T>`, which `functype` didn't export, so the result couldn't be named or cast to. `import type { Reshapeable } from "functype"` now works.
- **The docs site's pages compile.** The doc type-check now covers every type page of the site (`site/src/content`) and the feature matrix. It found calls that don't exist on most pages, now fixed:
  - Match: `Cond(...).otherwise(...)`, which is `.else(...)`.
  - Try: `Try.of`, `mapFailure` and `toEither()` with no argument.
  - IO: `IO.fromPromise`, `orElse`, `zipWith`, `andThen`, `catch` and `ensuring`.
  - Option: `tap`. List: `List.range` and `append`. Obj: `when` with a key the object doesn't have.
  - Http: `Option.toNullable()`, which is `orNull()`, and `IO.all` over two differently typed requests, which doesn't type-check (`zip` does).
  - Do-notation: a `DoAsync` example built on a `Task.async` that doesn't exist. In the package's `docs/do-notation.md`, a mixed `Do` called `.toOption()` on a result typed `unknown`; it now casts to `Reshapeable`.
  - List: `find` was described as returning the value or `undefined`; it returns `Some` or `None`.
  - The MCP server page's "invalid code" example compiled; it now shows a call that really fails.
- **Task's site page is now a move-to-IO guide.** Task is removed in 2.0, and the old page described an API it never had (`Task.sync`, `Task.async`, `task.run({ timeout })`). The page now maps each Task use to IO. The home page and footer list Set and IO in Task's place.
- **The docs site has a Set page**, covering the 1.19 set operations, `every` and the conversions. `Either.traverse` and `Either.sequence` are on the Either page.
- **`Do` and `DoAsync` over Option or Try are typed again.** A comprehension that yields only Options now has the type `Option<T>`, and one that yields only Trys has `Try<T>`, so `Do(...).orElse(x)` compiles without a cast. Before, both were typed `unknown`: the overloads recognized Option and Try by a `get()` method that both types had dropped. A comprehension that mixes Option or Try with another monad stays `unknown`, as it always was, so existing casts such as `Do(...) as Either<E, A>` keep compiling. Either-only, List-only and mixed Either/List comprehensions are unchanged.
- **`no-imperative-loops` messages name the replacement.** The `for`, `for..of` and `for..in` messages used to say "prefer `.forEach()` or `.map()`", which named no method for the common cases and pointed at `.forEach`, the one replacement that is still imperative. Each now lists the method by what the loop does: `.map`/`.filter`/`.flatMap` to build a new collection, `.reduce` (List: `.foldLeft`) to accumulate, `.find`/`.some` (List: `.exists`) to stop at a match, and `.forEach` only for side effects. The `for` message adds `array.map((x, i) => ...)` and `List(xs).zipWithIndex()`, and the `for..of` message says to spread a Set, Map, string or generator to an array, or wrap it in `List(...)`, first. Only the message text changed: the rule reports the same loops at the same level.
- **The quick reference compiles.** A new test type-checks every TypeScript block in `packages/functype/docs/quick-reference.md` against the source, resolving imports through the package's `exports`, so a block that calls a missing method or imports from an unpublished subpath fails the test. It found these, now fixed:
  - Option: `isDefined()` and `get()`, which don't exist.
  - Either: `get()`, `getLeft()` and `filter`.
  - Try: `Success`/`Failure` imports, `get()` and `recover(value)`.
  - List: `isEmpty()`/`size()` called as functions, `at`, `addAll`, `forAll` and `sort`.
  - Set: `addAll`, `removeAll`, `union`, `intersect`, `difference`, `symmetricDifference` and `isSubsetOf`.
  - Task: a `functype/core/task` import.
  - Tuple: `Tuple(a, b)`, `first()`, `mapFirst()`, `swap()` and `concat`.
  - Brand: its arguments in the wrong order.
  - Http: a missing `IO` import.
  - Composition: a `pipe` import from a subpath that doesn't exist.
- **`Set` gains `union`, `intersection`, `difference`, `symmetricDifference`, `isSubsetOf`, `isSupersetOf` and `isDisjointFrom`.** They have the same names as native `Set` (ES2025) and give the same elements. Results keep this set's order, then `other`'s; native `intersection` instead follows whichever set is smaller. `other` can be any iterable, such as an array, a native `Set`, a functype `Set` or a `List`. Elements compare as `has` does: objects by identity, and `NaN` equals `NaN`. `union` and `symmetricDifference` widen the element type, so `Set<number>.union(["a"])` is a `Set<number | string>`.
- **`List` and `Set` gain `every(p)`**, true when every element matches and true for an empty collection. It is the counterpart of `exists`, and is named like `every` on native arrays and Sets.
- **`HttpError` is exported as a value, not just a type.** `import { HttpError } from "functype/fetch"` now gives the companion with `networkError`, `httpStatusError` and `decodeError`, as the JSDoc and docs already showed. Before, the value was exported only as `HttpErrors`, which stays as an alias.
- **`Either.traverse` stops at the first `Left`.** It called `f` on every element and then kept the first `Left`. Now `f` isn't called for the elements after it, as `Option.traverse` and `Try.traverse` already worked. The result is the same; only side effects in `f` for the later elements go away. `f` is also typed with the element's index, which it already received.
- **`traverse` and `sequence` accept readonly arrays.** `Either.traverse`, `Either.sequence`, `Option.sequence` and `Try.sequence` took a mutable array, so a `ReadonlyArray`, such as a `Wire<ReadonlyArray<Row>>`, didn't type-check. `Option.traverse` and `Try.traverse` already accepted one.
- **The functype skill's quick reference compiles too.** The type-check test now also covers `.claude/skills/functype/references/quick-reference.md`, the reference agents load. Blocks that leave out imports get the functype names they use imported for them, and indented code blocks are checked. It found:
  - `Try.traverse(paths, readFileSync)`, where `f` must return a `Try`.
  - `TracedOption(user, …)`, which takes an `Option`.
  - `LazyList.from(0, f)`, which is `LazyList.iterate(0, f)`.
  - A `.value()` on `Lazy`, which has none.
  - By hand, in its tables, which the check can't read: `List.from(array)` and `list.append(x)`, which don't exist.
- **The rest of the functype skill compiles too.** The check now also covers the skill's `SKILL.md`, the file agents load first, and `references/common-patterns.md`. They had these errors:
  - **Calls that don't exist:**
    - Cond: `Cond.start().case().otherwise()`, which is `Cond.of().when().elseWhen().else()`.
    - Layer and IO: `Layer.fromValue`, `effect.provide(layer)` and `effect.runEither()`.
    - Tuple: the old `first`/`mapFirst`/`swap`/`concat` API.
    - Others: `Lazy.value()`, `list.append`, and `Try.toEither()` with no argument.
  - **Wrong arguments:** `Stack.of(1, 2, 3)` and `LazyList.of(1, 2, 3)`, which take one value. `LazyList.from(0, f)`, which builds `[0]` rather than an infinite sequence.
  - **Wrong shapes:**
    - `IO.bracket({ acquire, use, release })`, which takes three arguments.
    - `ValidatedBrand<string, "Email">(fn)`, which is `ValidatedBrand("Email", predicate)`.
    - `catchTag` on classes without a `_tag`.
  - **Wrong return types:** `effect.run()` was described as returning `A`; it returns `Either<E, A>`. `runSync()` returns `Either` too, with a `Left` for an async effect, rather than throwing.
  - **A documented form that compiles only with a workaround:** `IO.gen` is typed `IO<never, any, A>`, so it doesn't record the services it reads. The doc provides them with `provideService` instead of `provideLayer`.
  - **A dead link:** the skill's `references/feature-matrix.md` symlink pointed at a path that stopped existing in the monorepo move. It now points at `packages/functype/docs/FUNCTYPE_FEATURE_MATRIX.md`.

## 1.18.0 - 2026-10-18

- **`Map` gains `has(key)`, `keys()` and `values()`.** `prefer-functype-map` steers code onto functype's `Map`, which had no way to check a key or list keys or values; the workarounds were `get(k).isSome()` and `[...map].map(([, v]) => v)`. `has` checks the key only, by identity for object keys like a native `Map`, and is true even when the stored value is `undefined` (where `get` returns `None`). `keys()` and `values()` return a `List` in insertion order, like `Obj.keys()` and `Obj.values()`, so they can be read more than once and chained. For a whole-entry check, `contains(Tuple([k, v]))` still compares the value with `===`.
- **Behavior change: `Either.mapAsync` and `flatMapAsync` reject when `f` rejects or throws.** On a Right, they caught a rejection and returned it as `Left(reason)`, typed as `L` though it could be any value, such as an `Error` in an `Either<string, _>`. A synchronous throw from `f` escaped the call instead of rejecting. Now the returned Promise rejects with the same reason in both cases, as `List.mapAsync`, `Set.mapAsync` and `Either.traverseAsync` reject, and as Option, Try, Lazy and Map's async methods already did. neverthrow's `ResultAsync.map` behaves the same way. To turn a rejection into a Left, map the reason explicitly with `Either.fromPromise(promise, onRejected)` or `tryCatchAsync(f, onError)`. Code that relied on the old catch now sees a rejected Promise: wrap the async call in `Either.fromPromise` inside `flatMapAsync`.
- **`eslint-config-functype` drops `no-extra-semi` and `no-mixed-spaces-and-tabs`.** Both are formatting rules that ESLint removes in 11.0, and `eslint-config-prettier` turns both off, since Prettier owns formatting. `no-mixed-spaces-and-tabs` never fires on Prettier output, so dropping it changes nothing. `no-extra-semi` conflicted with Prettier. With `semi: false`, Prettier puts a `;` in front of a line that starts with `[`, `(` or a backtick, so the line can't join the one before it. After a block, such as a function declaration or an `if`, ESLint read that `;` as an empty statement and `no-extra-semi` reported it. `prettier/prettier`, also an error in `recommended`, put it back, so `eslint --fix` couldn't clear either error. Real extra semicolons, such as `;;` or `function f() {};`, still fail `prettier/prettier`, which removes them.

## 1.17.0 - 2026-10-17

Additive release from `release/1.x`. Existing code behaves as before.

- **`Exit` guards read the field they promise.** `isSuccess()`, `isFailure()`, `isDie()` and `isInterrupted()` narrow to a type with `.value`, `.error`, `.defect` and `.fiberId`, but the objects had none of those fields, so `exit.isSuccess() && exit.value` type-checked and returned `undefined`. Each variant now carries its field. The companion `Exit.isDie(exit)` also narrows to `.defect` now, like the method. Serialization (`toJSON`, `toValue`, `toString`) is unchanged. In 2.0, `Exit` becomes a discriminated union.
- **`Encoder<A>` and a per-call `encode` option on `Http`.** `Encoder<A> = (value: A) => JSONValue` is the request-side counterpart of `Decoder`. Pass `encode` when `flatten` can't express the wire shape, such as snake_case keys or a date-only string. When it is set, the body goes out as `JSON.stringify(encode(body))` and `flatten` is ignored. If `encode` throws, the request fails with `HttpError.NetworkError` before `fetch` runs. The request type is inferred from `encode`; if you pass the response type explicitly, pass both: `Http.post<User, NewUser>(…)`.
- **`timeout` clears its timer when the effect wins.** It used to leave the timer pending, so `IO.succeed(1).timeout(60_000)` kept a Node process alive for a minute. When the timer wins, the effect still runs on; stopping it is a 2.0 change.
- **New rule `functype/no-floating-io`** (type-aware): reports an `IO` that is built and never run, either dropped as a statement or `await`ed (`IO` isn't a Promise, so `await io` returns the `IO` unrun). `no-floating-promises` doesn't see either. It's `off` in `recommended` and `warn` in `strict`. Measured on five codebases: 0 false positives across about 1,340 IO-typed calls.
- **`prefer-list` skips Supabase's generated types.** `supabase gen types` writes no generated-file marker, so its `Json[]` and row arrays were reported (36 hits across two consumers). A file that exports both `type Json` and `Database` at the top level is now skipped, with no config needed.
- **`toBinary()` and `fromBinary()` no longer need Node's `Buffer`.** They used the bare `Buffer` global, so on Cloudflare Workers without `nodejs_compat` (or anywhere else without `Buffer`) they threw `ReferenceError: Buffer is not defined`. They now use `TextEncoder`/`TextDecoder` with `btoa`/`atob`, which every runtime has. The output is byte-identical, so binaries written by earlier versions still decode. `fromBinary` accepts strict base64 plus whitespace, missing padding and the URL-safe alphabet. Other malformed input, such as a character outside the base64 alphabet, now throws `InvalidCharacterError` where `Buffer` silently skipped it. `toBinary`/`fromBinary` now need the `atob`/`btoa` globals, which Node has from 16. Applies to `Option`, `Either`, `Try`, `List`, `Set`, `Map`, `Stack`, `Obj` and the `createSerializer` helpers.

## 1.16.1 - 2026-10-17

- **`npx functype` and the MCP server's `get_type_api` no longer list methods that don't exist.** Their per-type method lists named calls absent from the types, so code written from them failed to compile. Map listed `.set`, `.delete`, `.filter`, `.has`, `.keys`, `.values` and `.entries`; Set listed `.union`, `.intersection` and `.difference`; Tuple listed `.first` and `.second`; Lazy listed `.get()` and a two-argument `.fold`; LazyList listed `.isEmpty` and `LazyList.infinite`; List listed `.nonEmpty`. Each entry now matches its type, and a test checks every listed method against a real instance. Docs only; no runtime change.

## 1.16.0 - 2026-10-12

First release from `release/1.x`: `main` is 2.0-bound, so additive 1.x releases ship from this branch. Everything here is additive; existing code behaves as before.

- **`IO.all` and `IO.forEach` take `{ concurrency }`.** Both still run one effect at a time by default. `{ concurrency: n }` runs up to `n` at once, and `"unbounded"` starts them all. Results keep input order. With more than one in flight, the first failure is the result at once, and the other effects are interrupted: they start no new step, and an `IO.async` thunk sees its signal abort. A promise that ignores its signal keeps running, but the result doesn't wait for it. A bad value throws `RangeError` when the IO is built. In 2.0, `IO.all` defaults to `"unbounded"`.
- **`IO.async` and `IO.tryPromise` thunks receive an abort signal.** Inside `interruptOn`, `runCancellable` or `runExit({ signal })`, the thunk gets the run's `AbortSignal`; pass it to `fetch` and the request stops when the run is cancelled. Outside a region it is `undefined`, and a zero-argument thunk works as before. A thunk whose first parameter is something else, such as `(page = 1) => load(page)`, now receives the signal in that slot inside a region, so wrap it: `IO.async(() => load())`. `IO.tryAsync` now combines the caller's signal with the region's. The signal stays live after `IO.all` succeeds, so a response body can still be read.
- **`Decoder.fromThrowing(parse)`** adapts a parser that throws (Zod's `schema.parse`, a hand-written check) into a `Decoder`. A throw becomes a `DecoderError` leaf whose `cause` is the thrown value. Use it in place of `Http`'s deprecated `validate`: `decode: Decoder.fromThrowing((raw) => schema.parse(raw))`. 2.0 removes `validate`, and `npx functype upgrade` rewrites it to this form.
- **`Set.mapAsync(f, { concurrency? })`**, matching `List.mapAsync`: one call at a time by default, and equal results collapse into one.

## 1.15.0 - 2026-10-10

- **`prefer-list` reports the defect, not every array.** It was 75% array literals handed straight to libraries. Measured on five consumers with type-aware linting, it goes from 2,000 hits to 696 (a private app monorepo 821 → 215, agent-todo 843 → 328). That monorepo's hits were classified with an agent, and the design was reviewed by a second model.
  - Mutable `T[]` / `Array<T>` suggests `ReadonlyArray<T>` first, then `List<T>`.
  - An array changed in place (`push`, `sort`, `x[i] = …`, on a binding, a literal accumulator or a field) gets advice instead of a suggestion that wouldn't compile.
  - A cast of untyped data (`JSON.parse(raw) as Row[]`) points at `Wire<ReadonlyArray<Row>>`, with type information.
  - **Array literals are only reported with type-aware linting.** Without it the rule can't tell a literal handed to a library from one of your own. Type positions and mutation are still reported.
  - With type information, a literal or binding is skipped when it goes to a library in the shape the library demands: an array-typed, `Iterable` or untyped parameter or prop, a spread into a call, a generic that doesn't hand the argument back (`c.json<T>`), or a slot that requires a mutable array (pg `query` values, an SDK option typed `string[]`). A generic that does hand it back (`useState`, `identity`) is reported.
  - Single-value reads are temporaries: `.length`, `[i]`, `join` / `includes` / `find`…, and chains ending in one. Chains that produce another collection (`map`, `filter`, `slice`) are reported, unless their result goes to JSX children or an array slot.
  - Also skipped: `as const` and tuple assertions, tuple rest elements, rest parameters, literals passed into `List(…)` / `Set(…)`, and files marked generated.
  - `prefer-list` stays `off` in `recommended` and `warn` in `strict` for now.
- **`prefer-fold` can report a guard followed by an unwrap** (`checkGuards`, off by default): `if (e.isLeft()) return …` and then `e.value` / `e.orThrow()` / `e.get()`. The message gives advice based on what the guard does: `flatMap` when it hands the failure back (including `Failure(t.error)` for `Try`), `mapLeft(…).flatMap` when it builds a new one, `map(…).orElse` for a plain fallback, `fold` when the fallback reads the failure or the guard does other work first, `orThrow((e) => …)` for a host throw, `Do` for several pass-through guards in a row, and the async forms when the rest awaits. `orElse`, `fold` and `orThrow(error)` are never reported. On a private app monorepo it finds 75 guards. It's opt-in because `prefer-fold` is `error` in `recommended`. In 2.0 it's planned to be on in `strict`, not `recommended`: pass-through guards are clear defects, but fallback guards are closer to style.
- **New rule `functype/no-array-mutation`** (type-aware): reports changing an array in place.
  - **What it reports:** `push` / `pop` / `shift` / `unshift` / `splice` / `sort` / `reverse` / `fill` / `copyWithin`, element assignment (`xs[i] = v`, `+=`, `++`), `delete xs[i]`, and setting `length`.
  - **Why it's needed:** it catches the mutation wherever the array came from, including an inferred `const rows = load(); rows.push(x)` that `prefer-list` can't see.
  - **What it skips:** mutating a fresh copy on the spot (`[...xs].sort()`), non-array types (a queue class, a `Set`, `any`), and anything inside an `@interop <reason>` declaration.
  - **Without type information** it reports nothing.
  - **Measured on five consumers:** 91 hits, every one a real mutation.
  - **Severity:** `error` in `strict`, `off` in `recommended` until 2.0.

## 1.14.0 - 2026-10-04

**`IO` can be cancelled while it runs. Additive: effects without `interruptOn` behave exactly as before.**

- **`io.interruptOn(signal)`** stops a running effect when an `AbortSignal` fires. No further step starts, so a cancelled poll, retry loop or `IO.gen` pipeline stops instead of running on with its result discarded. The result is a typed `InterruptedError` (`E` widens to `E | InterruptedError`), which `catchTag("InterruptedError", …)` handles outside the call. Inside it, `retry`, `recover`, `catchAll` and `fold` cannot swallow the cancellation, including an abort that surfaces as a rejected `fetch`. `bracket` / `acquireRelease` cleanup still runs, to completion. A defect after the abort is still reported as a defect. Closes #242.
- **`io.runCancellable()`** starts the effect and returns `{ result, cancel }`. It is the `IO` equivalent of `Task.cancellable`.
- **`io.runExit({ signal })`** runs with the same cancellation rules but reports it as an `Interrupted` Exit without widening `E`. It's for runners that discard a cancelled result, such as React hooks and query adapters.
- **`InterruptedError.is(e)`** recognises the cancellation when `E` has collapsed to `unknown`.
- **Limits:** a promise already in flight can't be stopped; the cancellation is seen at the next step, so if that promise was the effect's last step, the effect succeeds with its result. Pass the same signal to `Http` / `IO.tryAsync` so the request aborts. `IO.sleep` isn't woken early. `runSync` only sees a signal aborted before it starts. `timeout` and `race` still let losing effects run on (follow-up).
- **Docs:** the site's `IO.bracket` example had `use` and `release` swapped, and `acquireRelease` was missing `use`; both fixed. The skill gains a pattern for appending computed batches without `push(...batch)`, which overflows the call stack on large inputs.
- **`no-get-unsafe` no longer contradicts the guidance for host throws.** It reported every `.orThrow(…)`, including `.orThrow((e) => new StepError(e))`, the form the README and skill recommend when a host needs a throw. So turning the rule on (it's `error` in `strict`) forced a disable at every host boundary. Now:
  - `.orThrow(error)` / `.orThrow(builder)` is allowed, because the caller chose the error.
  - Calls inside an `@interop <reason>` declaration are allowed, as in `prefer-either` (option `allowInteropMarker`, default `true`).
  - A bare `.orThrow()`, `.get()`, `.unwrap()` or `.expect()` is still reported.
  - The message now names the fix for a host throw.
  - **With type-aware linting, it checks the receiver's type instead of guessing from its name.** Previously `missing.orThrow()` on an `Option` passed because `missing` isn't an Option-sounding name (three live cases in a private app), and a native `Map` named `options` could be flagged. Now any type with both `orThrow` and `fold` is checked, whatever it's called. Without type information it falls back to the name heuristic. This is the first type-aware check in the plugin; it adds no runtime dependency on `typescript`.

## 1.13.0 - 2026-10-04

**Async traversal with a concurrency cap, so an awaiting loop has a one-line replacement. Additive: existing calls behave as before.**

- **`Either.traverseAsync(items, f, { concurrency? })`.** Runs an `Either`-returning async function over an array, `List` or any iterable. It runs one call at a time by default and stops at the first `Left`. With `concurrency: n`, no new call starts after a `Left`, and the result is the `Left` of the earliest failing item. It replaces hand-rolled `traverseSeqEither`-style helpers.
- **`List.mapAsync(f, { concurrency? })`.** Awaits `f` for each element and keeps results in input order. It runs one call at a time by default, so `List(xs).mapAsync(f)` is the in-order replacement for a loop that awaits; pass `{ concurrency: n }` or `"unbounded"` for parallel work.
- **`flatMapAsync(f, { concurrency })` on `List` and `Set`.** `concurrency` is a positive integer or `"unbounded"`, and results keep input order. Defaults are unchanged: `List` starts every call at once, `Set` runs them in order. Use it when `f` returns several values; for one value per element use `mapAsync`. The `Concurrency` and `ConcurrencyOptions` types are exported.
- **`IO.fromPromiseEither(f, onReject?)`** lifts `() => Promise<Either<E, A>>` into `IO<never, E, A>` without widening `E` to `unknown`. A rejection is a defect unless `onReject` maps it into the error channel (#327).
- **`IO.forEachPar` is `@deprecated`.** It has always been a sequential alias for `IO.forEach`. The `IO.all` doc no longer claims parallel execution, because it also runs in order.
- **`no-imperative-loops`:** the message for a loop that `await`s now points at `List(items).mapAsync(f)` and `Either.traverseAsync` first, and at `IO.forEach` only inside `IO`. It no longer suggests `IO.all` for independent work, because `IO.all` is sequential.
- **Docs:** `new Map()` on functype's `Map` is TS7009, or TS2350 ("Only a void function can be called with the 'new' keyword") when `noImplicitAny` is off. The skill, plugin README and rule docs now name both codes. The quick-reference also gains an async-traversal section, plus notes on `option.or(other)` and on `isLeft()` narrowing (#327).

## 1.12.0 - 2026-10-03

**functype's `Map` / `Set` are the default collections; `eslint-plugin-functype` enforces it. Upgrade note: this adds lint errors in files that alias them.**

The convention, now written down: import functype's collections under their own names (`import { Map, Set } from "functype"`), and spell the built-in `globalThis.Map` / `globalThis.Set` where it's genuinely needed (a collection mutated on purpose, or a value for an API typed `ReadonlyMap` / `ReadonlySet`). It's the Scala convention: the immutable collection owns the plain name. functype's docs had disagreed (one design note rejected aliases, another doc recommended `Map as FMap`); they now agree.

- **New rule `functype/collection-naming`, `error` in `recommended`.** It reports `new Map()` / `new Set()` on functype's factory, which TypeScript only reports as TS7009 ("target lacks a construct signature"); the message says what to write. It also reports aliased imports (`Map as FMap`). Opt out of the alias check with `allowAlias: true`. It applies in test files too.
- **`prefer-functype-map` / `-set` see the explicit built-in.** `new globalThis.Map()`, `new ESMap()` and `globalThis.Map<K, V>` annotations were invisible to them; they're now treated like a bare `new Map()`, with the same exemptions (mutated on purpose, or flowing into a declared `ReadonlyMap`).
- **Docs:** the native-type-naming design note records the decision and corrects its claim that importing functype's types causes no shadowing. `npx functype Map` / `Set` (and the MCP server) show the import line, and the functype skill and plugin README describe the convention.

**Upgrading:** in each file that aliases functype's `Map` / `Set`, import it under its own name, and rewrite that file's built-in uses (`new Map(...)`, `Map<K, V>` annotations) as `globalThis.Map`.

## 1.11.1 - 2026-10-02

**`eslint-plugin-functype` — `prefer-functype-map` / `prefer-functype-set` fixes found by upgrading a private web app.**

- **No more reports on a declared native read-only contract.** A `new Map(...)` / `new Set(...)` that flows directly into a `ReadonlyMap` / `ReadonlySet` declared type is exempt. That covers a return from a function declared to return one (or `Promise<…>` of one), an arrow body with that return type, an annotated variable, class field or parameter default, and an `as` / `satisfies` assertion, through ternary and `??` / `||` / `&&` branches. The rules never reported the `ReadonlyMap` annotation, but they reported the constructor it requires, so an interface typed `ReadonlyMap` (a consuming app's fixture-replay engine) left no clean fix. Mutable `Map<K, V>` annotations are still reported, and a nested callback doesn't inherit the outer function's return type.
- **An aliased import no longer silences the whole file.** The rules decided from the file's import list, so `import { Map as FMap } from "functype"` skipped every native `new Map(...)` in that file. They now resolve `Map` / `Set` where it's used: functype's import (any name) or a local shadow is skipped, and the built-in is reported. Suggestions use the existing name (`FMap(entries)`, `FMap.empty()`, or renaming a `Map<K, V>` annotation to `FMap`) instead of adding a second import. **This adds reports** in files that alias functype's `Map` / `Set`.

## 1.11.0 - 2026-10-02

**`functype` — `invariant()` for bug checks, and `orThrow` that builds its error (#342).**

- **`invariant(condition, message)`** throws a tagged `InvariantViolation` when `condition` is falsy, and narrows `condition` for the code after it (`asserts condition`). It's for programmer errors only — "upsert returned no row", "step must be non-negative"; expected failures still return `Either`. The message can be a thunk, built only when the check fails. `InvariantViolation(msg)` is exported for branches that can only be reached by a bug. Also available as `functype/invariant`.

  ```ts
  invariant(row, "upsert returned no row") // row: Row from here on
  invariant(teamDomain && aud, "requires CF_ACCESS_TEAM_DOMAIN and CF_ACCESS_AUD")
  ```

- **`orThrow` accepts an error builder** on `Either`, `Try` and `Option`, alongside the existing ready-made error: `either.orThrow((left) => new StepError(left.message))`, `tryValue.orThrow((e) => new StepError(e))`, `option.orThrow(() => new NotFound(id))`. The builder is called only on the failure side. This is for code that must throw for a host (a retrying step runner, an MCP tool, a React Query `queryFn`) without writing `throw` inside a `fold`.

**`eslint-plugin-functype` — `@invariant` removed; `prefer-either` messages name the escape hatches.**

- **The `@invariant` JSDoc tag and `prefer-either`'s `allowInvariantMarker` option are removed** (shipped in 1.10.0, no adopters). The tag exempted a whole function, including any expected-failure throw added to it later; `invariant()` covers one statement and narrows types. A config that still sets `allowInvariantMarker` now fails ESLint's option validation: delete the option, and replace each tagged function's throws with `invariant(…)` calls.
- **`prefer-either`'s messages point at the fixes:** "…For a bug check use invariant(); for a host that needs the throw, tag the function @interop". The README's "Throwing on purpose" section has the decision rule: host needs the throw → `@interop` or `orThrow(builder)`; only a bug can trip it → `invariant()`; can fail in normal operation → `Either`.

## 1.10.0 - 2026-09-29

**`functype` — new opt-in `TracedOption` wrapper for code-path introspection.**

`TracedOption<A>` wraps an `Option<A>` and emits one structured `TraceEvent` to an injected `Tracer` on every combinator call, then delegates to the real `Option`. It is purely additive: no existing constructor, type, or combinator changes, and no runtime dependency is added.

```ts
import { TracedOption } from "functype"
import type { Option, TraceEvent, Tracer } from "functype"

declare const user: Option<{ name: string }>
const events: TraceEvent[] = []
const tracer: Tracer = { emit: (e) => void events.push(e) }

TracedOption(user, tracer, "greet-span")
  .map((u) => u.name.trim(), "trim")
  .filter((n) => n.length > 0, "non-empty")
  .orElse("anonymous", "fallback")
// events: map -> filter -> orElse, all sharing spanId "greet-span"
```

Structure-preserving ops (`map`, `flatMap`, `filter`) return a fresh `TracedOption<B>` carrying the same `spanId` with `seq` incremented, so state threads forward immutably rather than mutating a shared recorder. Terminal ops (`fold`, `orElse`, `unwrap`) emit and exit the wrapper; `unwrap()` returns the underlying `Option<A>` and emits an `"unwrap"` event, so a span never ends without a terminal record.

Every op except `unwrap()` takes an optional trailing `label` for naming a code path at the call site. Two ops record op-specific detail in `meta`: `filter` reports `{ kept }`, and `orElse` reports `{ usedDefault }` — enough to reconstruct which branch a chain took without instrumenting the predicates.

`spanId` is **required**. Core does not generate ids, which keeps tracing deterministic and keeps a global `crypto` dependency out of a zero-dependency package. Pass `crypto.randomUUID()` yourself if that is what you want.

New exports: `TracedOption`, and the types `Tracer`, `TraceEvent`, `TraceOp`. `TraceOp` is `"map" | "flatMap" | "filter" | "fold" | "orElse" | "unwrap" | (string & {})` — open, so callers can emit custom ops without a cast.

**`Tracer` is type-only, following the `Logger` precedent.** Core names the contract; consumers own the implementation. There is no `Tracer` Tag and no `TracerLive` in core — deliberately, because the implementations are literals:

```ts
const noop: Tracer = { emit: () => undefined }
const collecting = (target: TraceEvent[]): Tracer => ({ emit: (e) => void target.push(e) })
const viaLogger = (logger: Logger): Tracer => ({ emit: (e) => logger.debug("trace", e) })
```

Shipping a `console`-flavored default would contradict the rule `Logger` already established — type-only, no opinion on output format, no `console`-global dependency, default impls in consumer packages.

For dependency injection, declare your own Tag. `Tag` and `Layer` are public from `functype/io`, and core deliberately reserves no service id:

```ts
import { IO, Layer, Tag } from "functype/io"

const TracerTag = Tag<Tracer>("app/Tracer")

const program = IO.service(TracerTag).map((tracer) => TracedOption(user, tracer, "greet-span").orElse("anonymous"))

await program.provideLayer(Layer.succeed(TracerTag, collecting(events))).runOrThrow()
```

That is the whole of the wiring, and it buys the same R-channel guarantee a core-owned Tag would: the requirement shows up in the type and is satisfied once at the edge.

**`functype` — `TestClock` companion no longer evaluates `IO` at module init.**

`TestClock.get` and `TestClock.runAll` were eagerly-evaluated properties. Both are now getters, so the `IO` is built on access rather than while the module is still loading. This fixes an import-order cycle: importing `src/io/IO.js` directly before the `functype/io` barrel crashed at load with `TypeError: Cannot read properties of undefined (reading 'service')`. Type-checking never caught it because the cycle is a runtime initialization order problem.

`runAll`'s declared type is now `IO<TestClock, never, void>`, matching the `as unknown as` assertion its siblings `advance` and `setTime` already used; previously it was inferred as `IO<TestClock, unknown, void>`. Callers relying on the wider `unknown` error channel would see a narrower type, though these operations do not fail in practice — which is why the two siblings already declared `never`.

Scope is `Option` only. The wrapper shape repeats mechanically for the other containers; extending it to `Either`, `Try`, and `List` — and a `TraceSpan` collector that groups events by `spanId` — is a follow-on rather than part of this change.

**`eslint-plugin-functype` — `prefer-fold` no longer autofixes, and three rules stop suggesting code that cannot work (#323).**

- **`prefer-fold` is suggestion-only.** Its autofix rewrote `e.isLeft() ? e.value : undefined` into `e.fold(() => e.value, (value) => undefined)`, which fails to compile (TS2322: inside the callback `e` is not narrowed, so `e.value` is `L | R`). Because `ts-builds validate` runs `eslint --fix`, and `--fix` applies fixable rules at warn severity, this rewrote working code in every consumer. The fold is now offered as a suggestion, and the suggested code is correct:
  - narrowed reads become the callback's parameter: `e.value` → `left` on the Left branch, `t.error` → `error` on the Failure branch, and `.value` / `.orThrow()` / `.get()` → `value` on the success branch;
  - a branch that ignores the value gets `() => …`, not an unused parameter;
  - the parameter name never shadows an identifier the branches already use (`value1`, …);
  - if/else chains keep their `return` (the old fix emitted a bare `o.fold(…)` statement and discarded the result; unbraced `return` branches produced unparseable code);
  - `a.isSome() ? a : b` suggests `a.or(b)`, not a fold.
  - rewrites follow the syntax tree, not the source text. Reads inside string and template literals or comments are never touched. `e!.value`, `e?.value` and receivers broken across lines are matched. A called member (`e.value()`) or an assignment target is not treated as a read.
  - object-literal and comma-expression branches are parenthesized (`() => ({ v: 0 })`), so they stay expressions and single arguments.
  - `a.isSome() ? a : 5` (or `: undefined`) gets no suggestion, since `.or` takes a container.
  - an if/else with comments outside the returned values gets no suggestion, because the rewrite would drop them.
  - `x.isEmpty()` is no longer reported: `isEmpty` is a property on every functype container, so a call is never functype code.
- **`prefer-try`** reports an async try/catch (one containing `await` outside a nested function) with a message pointing at `Try.fromPromise` / `Either.fromPromise` / `IO.tryPromise`. `Try(() => …)` cannot catch an awaited rejection.
- **`no-imperative-loops`** reports a `for` / `for..of` / `for..in` loop whose body awaits with a message pointing at `IO.forEach` (sequential, stops at the first failure) or `IO.all`, and no longer offers a `.forEach` suggestion there. That suggestion moved `await` into a non-async callback, which is a syntax error. `for (x of await xs())` no longer gets a `.forEach` suggestion either, because it bound `await` to the `forEach` call. (`for await` loops aren't reported at all; see #324 below.) `prefer-map` no longer reports those loops at all: `.map` cannot await either, and the loop is already reported once.

**`eslint-plugin-functype` — fewer false positives on code that is correct as written (#324).**

- **`no-imperative-loops` / `prefer-map`** no longer report `for await` loops (a stream consumer) or loops whose body `yield`s (a generator's body). Neither has a callback equivalent. A `yield` inside a nested generator doesn't exempt the enclosing loop.
- **`prefer-flatmap`** no longer reports a `.map` whose callback transforms its own element's array. Examples: `(r) => r.cells.map(f)`, `(s) => s.split(" ")`, and `either.map((xs) => xs.filter(p).map(g))`. These keep the shape (a matrix, or an array inside an Either/Option/Task); nothing is flattened, and `.flatMap` would change the result or fail to compile. Callbacks that build arrays from another collection are still reported.
- **`prefer-either`** reports each `throw` once. Previously a throw inside a function with a declared return type was reported twice: at the throw, and again at the function. The function-level check also counted throws in nested functions. The single report now uses the enclosing function's return type, `Consider returning Either<Error, T> instead of throwing`, when it declares a non-Either one. This covers every function form: class methods, getters, object methods and `function` expressions now get that message too. The old function-level check only saw function declarations and arrow functions.
- **`prefer-functype-set` / `prefer-functype-map`** gain `allowMutable` (default `true`). The rules skip a native collection the code mutates on purpose, via `.add`/`.set`/`.delete`/`.clear` (including `x!.add(…)`). The call can be on a copying `new` expression (`new Set(prev).add(id)`), on the variable, parameter or later-assigned `let` holding it, or on `this.<field>` (a field initializer, constructor assignment or constructor parameter property). An empty-`new` builder chain (`new Map().set(a, 1).set(b, 2)`) is not exempt: it's a `Map.of` candidate. functype's collections are immutable and can't express a cache or registry. Collections that are only read are still reported.

**`eslint-plugin-functype` — `recommended` now errors on the rules that are reliably right (#325). Upgrade note: expect new lint errors.**

`recommended` used to warn on every rule except `no-let`. In a private app monorepo that meant 1,143 warnings and an agent shipping 85 new violations under "lint OK", because the gate counts errors. The plugin now follows a stated severity policy: a rule is `error` once it is right on ~95–99% of real code and its known false-positive classes are closed. With #323 and #324 closing those classes, five rules graduate:

- `no-imperative-loops`, `prefer-functype-map`, `prefer-functype-set`, `prefer-map`, `prefer-fold` → **`error`** (joining `no-let`).
- **`prefer-fold`** now reports only functype checks (`isSome()`, `isLeft()`, `isSuccess()`, …). Its null-check heuristic (`x === null ? a : b` on a plain value) is opt-in via `checkNullable`. Measured on a private app monorepo, that path produced 31 of 31 hits on plain nullables (JSX conditionals, style objects, conditional spreads) and none on functype values. Whether such a value should be an `Option` is `prefer-option`'s call.
- **`prefer-map`** no longer reports `for` loops by default (`checkForLoops` now defaults to `false`). `no-imperative-loops` already reports them, so each such loop used to be two errors. `prefer-map` still reports `.push` inside `forEach`.
- `prefer-option`, `prefer-either`, `prefer-try` stay `warn` until the boundary cases close (serialization rows/DTOs, invariant throws). `prefer-flatmap` and `prefer-do-notation` stay `warn` because their precision is unmeasured.

**Upgrading:** `lint:check` fails on existing loops, native `Map`/`Set` that are only read, and `isSome()`/`isLeft()` branching. Fix them (`prefer-fold` and `no-imperative-loops` offer suggestions), or downgrade a rule in your own config while you work through them. The plugin's version mirrors functype's, so this ships in a minor.

**`prefer-option` — new `allowUseState` option (default `true`).** It skips `T | null` inside the type argument of `useState` / `useRef`, whether bare or `React.`-qualified: `null` is idiomatic React state. Nullable component parameters are still reported.

**`eslint-plugin-functype` — `@interop` and `@invariant` boundary markers replace `eslint-disable` (#241, #325 D).**

A JSDoc tag with a reason now exempts one declaration (and what's nested in it) from the rules it concerns:

- `@interop <reason>` — `prefer-either`, `prefer-option`, `prefer-fold`, `prefer-try`. For bridges to a host whose contract is the throw, rejection or nullable (React's `use()`, React Query, a nullable-to-Option converter).
- `@invariant <reason>` — `prefer-either` only. For throws that signal programmer errors, not expected failures.

A bare tag with no reason exempts nothing, and `//` comments don't count. Opt out per rule with `allowInteropMarker: false` / `allowInvariantMarker: false`. `rg '@interop'` is the inventory of host boundaries.

**`functype-react`** — its six file-level `eslint-disable`s are gone. `useTaskValue`, `runBoxed` (`ioQueryFn`) and `useOption` carry `@interop` markers, pinned in `test/lint-suppressions.spec.ts` alongside the suppression ratchet. The three `useStable*` hooks keep one line-level disable each, on the `eqs` parameter: an `undefined` slot meaning "default equality" is an API choice, and replacing it with `Eq.default` is a 1.x-breaking change deferred to 2.0.

**`functype` — `Wire<T>` wraps any boundary shape, not just arrays (#325 B). Migration: `Wire<Row>` → `Wire<ReadonlyArray<Row>>`.**

`Wire<T>` now marks a value in its serialization-safe shape, whatever that shape is:

```ts
type UserRow = Wire<{ readonly email: string | null; readonly tags: ReadonlyArray<string> }> // a whole row
type UserRows = Wire<ReadonlyArray<UserRow>> // a collection
type Invite = { readonly acceptedAt: Wire<string | null> } // one field
```

Definition: `T | (T & WireMark)`. The plain `T` member keeps it assignable both ways with `T`, including `null`, `undefined`, `unknown` and generic `R | null` helpers. The `WireMark` member keeps the alias name through inference, so inferred exports emit `Wire<Row>` in `.d.ts` files rather than failing a consumer's declaration build. `WireMark` is exported for that emit; user code never needs it.

**Breaking by the letter, compile-loud in practice.** In 1.9, `Wire<Row>` meant `ReadonlyArray<Row>`. It now means one `Row`, so a 1.9 use fails at its first array assignment or `.map`. The exceptions are `Wire<object>` and `Wire<any>`, which accept an array under either meaning. `Wire` shipped in 1.9.0 on 2026-08-17, and a GitHub code search found no imports outside this repo, so it ships in a minor.

**`eslint-plugin-functype`** — `prefer-list` and `prefer-option` skip everything inside a `Wire<…>` type argument, including qualified `functype.Wire<…>`. Configure with `wireTypes` (default `["Wire"]`; add your own boundary alias, or pass `[]` to turn it off). A whole row type becomes one boundary declaration instead of a suppression per nullable field. This is what `prefer-option` needs before it can graduate to `error`.

**Docs, CLI and MCP now cover every public type, and stay in sync by construction.**

- **Five public types were invisible** to `npx functype` and the MCP server's `search_docs`: `TracedOption` and `Tracer` (shipped in #304 unregistered), plus `Do`, `Identity` and `Ref`. They're now registered. A new `test/cli/module-registry.spec.ts` maps every module the package exports to its CLI types, or marks it internal with a reason, so a new module can't ship undocumented. `validate_code` imports the new types by default.
- **`llms.txt` is generated.** The site's `generate:llms` script builds it from `src/cli/data.ts`, grouped by the CLI's categories, and adds a generated `reference.md` with every type's API. `llms-full.txt` now also carries the Wire, Obj and MCP pages, the ESLint plugin docs and the full reference. Every linked file is checked at build time. The hand-written index had nine dead links after the monorepo migration, and the footer had two more; all are fixed.
- **New site page: [functype.org/eslint](https://functype.org/eslint)**, rendered from the plugin README so the rules and options have one source.
- **The release script regenerates the LLM docs after bumping.** They embed the version, and `validate` runs before the bump, which is how 1.9.0 left `llms-full.txt` at 1.8.0 and tripped CI's stale-artifact check.
- **`.nvmrc` pins Node 24.20.0** instead of a bare `24`, so the publish job can't drift onto an npm whose OIDC exchange fails.

**`functype-eval` — scores rise for the same code.** It lints with each rule's defaults, and this release's defaults drop known false positives: `prefer-fold` no longer checks plain null ternaries, `prefer-map` leaves loops to `no-imperative-loops`, `prefer-functype-map/set` skip mutated collections, and loops over streams or generators aren't counted. A higher score after upgrading reflects fewer false hits, not new code.

## 1.9.0 - 2026-08-17

**`functype` — new `Wire<T>` marker type for serialization boundaries (addresses #285).**

`Wire<T>` is `ReadonlyArray<T>` with an optional phantom-symbol brand — structurally identical, bidirectionally assignable, zero runtime cost, no casts at call sites. Its purpose is to name serialization boundaries (DB rows, HTTP bodies, JSONB payloads, workflow inputs) so they become greppable (`rg 'Wire<'`), self-documenting at the declaration site, and (paired with the new `prefer-list` behavior) actually enforceable via lint.

```ts
import type { Wire } from "functype"
// or: import type { Wire } from "functype/wire"

type ClaimedDoc = Wire<Row>
async function fetchDocs(): Promise<ClaimedDoc> { ... }
List(await fetchDocs()).filter(...)  // convert to List for transformation
```

Reachable from both the top barrel and the `functype/wire` subpath, matching `Logger` from 1.3.

**`eslint-plugin-functype` — `prefer-list` option surface fixed and expanded (addresses #285).**

`allowReadonlyArrays` (default `true`) now genuinely gates both `ReadonlyArray<T>` and `readonly T[]` in type positions. Previously the option was effectively inert on real code: the `ReadonlyArray<T>` branch had an explicit "always suggest" override, `readonly T[]` reported unconditionally via `TSArrayType` (no parent-operator check), and the option's only usage — a `startsWith("readonly")` check inside the `Array<T>` branch — was dead code (`getText` of a `TSTypeReference` never includes the parent operator; `readonly Array<T>` is invalid TS anyway).

- **Under the default (`allowReadonlyArrays: true`), consumers will see FEWER reports** — both `ReadonlyArray<T>` and `readonly T[]` are now silenced, as the option name has always promised. This is the largest behavior change in the release; consumers who _were_ relying on the old always-flag behavior (probably nobody, since the option name said otherwise) should set `allowReadonlyArrays: false`.
- **Under `allowReadonlyArrays: false`, reports are the same as before** — both spellings were and are flagged. What changes is that the option now does something meaningful.

The suggestion for `readonly T[]` now replaces the whole `readonly T[]` expression rather than just the inner `T[]`; previously that would have left invalid `readonly List<T>` in the source (TS1354). Same fix philosophy as this release's `no-get-unsafe` autofix removal — don't ship suggestions that emit broken code.

New option: `allowArrayLiterals` (default `false`) splits array-literal reporting off from type-position reporting. The default preserves existing literal-flagging behavior; flip to `true` when you want type-position enforcement but tolerate idiomatic literals like `[...map.entries()]`.

**Boundary recipe.** Pair `allowReadonlyArrays: false` with the new `Wire<T>` type. The rule inspects `TSTypeReference.typeName` and only recognizes `Array` / `ReadonlyArray`; every other name — `Wire<T>`, consumer aliases like `type ClaimedDoc = Wire<Row>` — passes for free. Result: every unmarked `ReadonlyArray<T>` is a lint error, `Wire<T>` is the sole explicit escape hatch, and boundaries become countable.

**`eslint-plugin-functype` — `no-get-unsafe` defaults, message, and autofix corrected (addresses #285).**

The default `unsafeMethods` list is now `["orThrow", "expect", "get", "getOrThrow", "unwrap"]`. Previously it was `["get", "getOrThrow", "unwrap", "expect"]` — three of those methods don't exist on functype's `Option`, and the real dangerous extractor `.orThrow()` was missing. **Consumers on `configs/strict.ts` (`no-get-unsafe: "error"`) will see new lint errors on `.orThrow()` calls** — that's intentional; the rule previously found nothing on real functype code.

The autofix has been **removed**. The old fixer emitted `.getOrElse(/* TODO */)` — a method that does not exist on any type in the `Extractable` interface (the actual method is `.orElse(default)`). It also silently dropped the message argument on `.expect(msg)`. With the fixer removed, `eslint --fix` no longer rewrites `.orThrow()` calls into build breaks.

Two suggestions are now offered (opt-in via editor UI, not applied by `--fix`):

- `.orElse(undefined /* TODO: default */)` — value fallback
- `.fold(() => undefined /* TODO: onNone */, (v) => v /* TODO: onSome */)` — branch handling

The message text updates from "Use .fold(), .map(), or .getOrElse() instead" to "Use .fold(), .map(), or .orElse() instead".

**functype-eval note.** Codebases containing `.orThrow()` calls will see their `safety` fitness score drop as those sites become visible. Codebases adopting `Wire<T>` will see their `collections` score rise as `ReadonlyArray<T>` sites move under the marker. Both are intentional signal improvements.

## 1.8.0 - 2026-07-27

**`functype` — `Exit` gains a `Die` variant so defects stop masquerading as typed errors (fixes #259).**

`IO.sync` and `IO.die` are `IO<never, never, A>`: the declared error channel is `never`, so nothing they put there can be an `E`. `Exit` had nowhere to say that — a throwing `IO.sync` thunk, a throwing `map` / `flatMap` / `mapError` callback, and `IO.die` all collapsed into `Failure`, indistinguishable from `IO.fail(e)`:

```ts
await IO.die(new Error("boom")).runExit() // was Failure(Error), now Die(Error)
await IO.sync(() => {
  throw x
}).runExit() // was Failure(x), now Die(x)
```

`Exit` now has `isDie()`, `Exit.die(defect)`, an `Exit.isDie` companion guard, an optional fourth `onDie` argument on `fold`, and an optional `Die` key on `match`. Both are appended/optional and fall back to the failure handler, so existing three-argument `fold` calls and three-key `match` objects keep compiling **and** keep receiving defects where they received them before.

Defects stay **recoverable** — `recover` / `recoverWith` / `fold` / `mapError` treat a `Die` exactly as they treated it before, and `mapError` over a defect produces a `Failure` because the supplied mapper returns a genuine `E`. This is where functype parts company with ZIO: promoting defects to uncatchable would silently change what every existing `.recover()` catches. `Die` is an observability fix, not a control-flow one.

The `Either` terminals are unchanged: `run()`, `runSync()`, and `runOrThrow()` still surface a defect as the raw value, because `Either` has no third branch. `runExit()` is the terminal that carries the distinction.

The dividing line is the _declared_ channel, not whether something threw. `IO.async` and the `IO(...)` constructor are `IO<never, unknown, A>`, so their rejections are legitimate errors and remain `Failure` — necessary as well as correct, since `IO.tryPromise` is `async(...).mapError(catch)` and a defect would sail past `mapError`, leaving every `catch` handler in the library uninvoked.

Also supersedes a note in 1.7.0: the sync `bracketExit` now reports `UnsupportedSyncOperationError` to `release` as `Die` rather than `Failure`. It remains the only defect the sync interpreter can name with certainty — `runSync` returns `Either`, and the sync interpreter signals `Fail` and `Die` with the same bare `throw`, so `Die` is observable through the async terminals and through a `bracketExit` release.

**`functype-react` — `IOQueryError.defect` is now accurate (fixes #259).**

`defect: false` is documented to mean "`.error` really is an `E`", and consumers are told to check it before matching on `_tag`. The guard was unsound: `ioQueryFn` / `ioMutationFn` read `run()`, whose `Either` cannot express a defect, so a throwing error-mapper landed in the `Left` and read `defect: false` while carrying something that was not an `E`:

```ts
ioMutationFn(() =>
  IO.tryPromise({
    try: () => Promise.reject(new Error("original")),
    catch: () => {
      throw new Error("mapper bug")
    },
  }),
)
// caught: defect was false, .error was Error("mapper bug") with no _tag
```

The bridge now reads `runExit()` and sets `defect: true` for a `Die`, for a factory that throws before an `IO` exists, and for interruption (whose `InterruptedError` is no more an `E` than a defect is). `defect: false` now genuinely implies `.error` is an `E`.

**`functype-react` — `formatIOError` no longer discards a tagged error's `message` (fixes #258).**

A raw `Error` had `.message` preferred and an untagged object got a JSON rendering, but a _tagged_ object carrying a `message` fell back to the bare tag — the one shape where information already present was thrown away. Since `formatIOError` supplies `IOQueryError.message`, a dead session surfaced to the user as `"AuthError"` rather than `"No session"`:

```ts
formatIOError({ _tag: "AuthError", message: "No session" })
// was "AuthError", now "No session"
```

The HTTP renderings are unaffected — no `HttpError` variant carries a `message`, and a numeric `status` still wins.

## 1.7.0 - 2026-07-27

**`functype` — `bracketExit` reports interruption to `release` as `Interrupted` on the sync interpreter.**

`bracketExit`'s contract is that `release` receives the `Exit` describing how `use` ended, so cleanup can branch on cancellation — a distinct rollback path, or telemetry that shouldn't count cancellations as failures. The sync interpreter built that `Exit` from a caught throw and so always reported `Failure`:

```ts
IO.bracketExit(acquire, () => IO.interrupt(), release).runSync()
// release saw Exit.fail(InterruptedError); now sees Exit.interrupted()
```

The async interpreter already passed the real `Exit` through, so this only brings the sync path into agreement — no new semantics, and `release` implementations already had to handle an interrupted `Exit`. `UnsupportedSyncOperationError` stays a `Failure`: it is a defect, not a cancellation, and `Exit` has no defect variant.

No error was ever lost (the `catch` rethrows, and the interruption still propagates to the caller); only `release`'s view of _why_ was wrong. Success and genuine-failure reporting are unchanged, covered by regression tests. Noted on #242, where externally-triggered cancellation will make an interrupted `use` ordinary rather than exotic.

**`functype` — interruption is no longer swallowed by recovery combinators (fixes #243).**

`.recover(fallback)` treated any non-success outcome as recoverable, so an interrupted effect silently resolved with the fallback:

```ts
await IO.interrupt().recover(42).runExit() // was Success(42), now Interrupted
```

Interruption is control flow, not a domain failure — it must survive every error-handling boundary. On the async interpreter `Recover` checked only `isSuccess()`, unlike `MapError` / `RecoverWith` / `Fold`, which all guard on `isFailure()`; it now matches them. The sync interpreter was affected more broadly: it signals interruption by _throwing_ `InterruptedError`, and the bare `catch` blocks in `Recover`, `RecoverWith`, `Fold`, **and** `MapError` all absorbed it. All four now rethrow it first.

`MapError` is the subtler one, and the only case where the two interpreters disagreed about the outcome rather than merely one of them being wrong:

```ts
IO.interrupt()
  .mapError(() => new Error("mapped"))
  .runSync()
// was Left(Error("mapped")) — sync only; async already returned Interrupted
```

It doesn't manufacture a success, so it looks harmless, but rewriting `InterruptedError` into a domain error is just as lossy: downstream `instanceof InterruptedError` checks stop matching.

`.timeoutTo(ms, fallback)` is built on `.recover`, so it inherited the bug and is fixed with it.

Recovery of genuine failures and of defects is unchanged, and success still passes through untouched — covered by regression tests alongside the fix. Today the bug is reachable only by composing `IO.interrupt()` explicitly; it becomes materially more important once externally-triggered cancellation lands (#242), where it would let a cancelled effect resolve successfully with a fallback value.

**`functype` — `runSync()` no longer returns the fallback when `timeout` / `race` is recovered downstream (fixes #246).**

`timeout` and `race` have no synchronous semantics, and the sync interpreter signalled that by throwing a plain `Error` — indistinguishable from a failed effect, so any recovery combinator downstream absorbed it. Since `timeoutTo(ms, fallback)` is defined as `io.timeout(ms).recover(fallback)`, the two were always paired:

```ts
IO.succeed(1).timeoutTo(50, 99).runSync() // was Right(99), now Left(UnsupportedSyncOperationError)
```

A _successful_ effect returned the wrong value with no error anywhere. `fold` had the same shape, taking the failure branch for an effect that succeeded.

New exported error type `UnsupportedSyncOperationError` (from `functype/io`), carrying `operation: "timeout" | "race"`. It is a programmer error — the effect was built for the wrong terminal — so it joins `InterruptedError` as non-recoverable: the sync guard is now `rethrowIfNonRecoverable`, and `Recover` / `RecoverWith` / `Fold` / `MapError` all pass it through untouched.

The async interpreter supports both combinators and is entirely unaffected; `await IO.succeed(1).timeoutTo(50, 99).runExit()` is `Success(1)` as before. Recovery of genuine failures is unchanged.

**`functype-react` — new `functype-react/query` subpath: TanStack Query adapters for `IO` (closes #239).**

`Http.get(...)` returns `IO<never, HttpError, HttpResponse<T>>`, and neither `IO` terminal fits React Query's contract. `.run()` returns `Promise<Either<E, A>>` and never throws, so React Query never observes a failure — every call site hand-writes the `Either` → throw bridge. `.runOrThrow()` throws the _raw_ tagged object (`{ _tag: "NetworkError", url, method, cause }`), which is not an `Error` instance, so the ubiquitous `error instanceof Error ? error.message : fallback` handler silently degrades to the fallback and status-based branching has no clean equivalent. Migrating a real app off axios onto `functype/fetch` required a bespoke per-app `apiRequest()` shim to close exactly this gap.

The new subpath owns that glue. `useIOQuery` / `useIOMutation` cover the common path; `ioQueryFn` / `ioMutationFn` are framework-agnostic primitives for `useQuery`, `useSuspenseQuery`, `useInfiniteQuery`, and `queryClient.prefetchQuery`. Failures are boxed as `IOQueryError<E> extends Error` — `instanceof Error` and `.message` behave as any React Query consumer expects, while `.error` preserves the fully discriminable functype error (`HttpErrors.match(error.error, { ... })`). `Error.message` is derived structurally by `formatIOError`, so the bridge stays generic over any `IO<never, E, A>` rather than being HTTP-specific; pass `formatError` to override. React Query's `AbortSignal` is handed to the effect factory for cancellation, and the full `useQuery` / `useMutation` options surface passes through untouched.

`useIOQueryState` / `useIOMutationState` return that ADT directly — `TaskState` plus the `isIdle`/`isPending`/`isSuccess`/`isFailure` flags and the trigger (`refetch`, or `mutate`/`mutateAsync`/`reset`), mirroring the shape `useTask` already returns from `functype-react/async`. They read only the fields they project, so React Query's tracked-properties render optimization still applies.

`toQueryState` / `toMutationState` project a React Query result onto the `TaskState` ADT that `functype-react/async` already returns, so a query composes with the `<Match>` family instead of being read through the `data && !error && !isLoading` flag soup this package exists to eliminate. The `Success` branch yields a defined `A` rather than `A | undefined`, and omitting a lifecycle case is a compile error. A disabled query projects to `Idle`, in-flight or paused to `Pending`; React Query's own mutation `idle` status maps directly. Both are pure functions over the result, so `refetch` / `isFetching` / `dataUpdatedAt` remain available on the original object (invalidation is a client-level operation, `queryClient.invalidateQueries()`).

`@tanstack/react-query` (`>=5.0.0`) is an **optional** peer dependency, matching the existing `react-dom` treatment — consumers who don't import `functype-react/query` neither install nor bundle it. Strictly additive; no changes to any existing export.

## 1.6.3 - 2026-07-13

**`eslint-plugin-functype` — `prefer-fold` no longer false-positives on nullable ternaries that yield `undefined`/`null`.**

The untyped nullable heuristic couldn't distinguish a real functype `Option` from a plain nullable primitive, so it fired on optional-value ternaries like `title !== undefined ? \`title=${title}\` : undefined`— that's`prefer-option`'s concern (optional value construction), not a fold. Narrow the heuristic: the nullable path now skips when the ternary branch is literally `undefined`/`null`. Predicate-call matches (`.isSome()`, `.isLeft()`) are untouched, so intended nullable nudges still fire on branches that produce a real value. Two regression cases added; all 192 plugin tests pass. Unblocks `microsoft365-mcp-server`dropping its interim repo-local`prefer-fold`override for`planner-tools.ts`. Merged via #226.

## 1.6.2 - 2026-07-06

**`functype` — surface the `TypedError` / `Validation` / `FormValidation` API in the CLI doc catalog.**

The error-accumulating validation system (`TypedError`, the `Validation` rule DSL, and the `FormValidation<T> = Either<List<TypedError<"VALIDATION_FAILED">>, T>` result type) was fully exported from the barrel but absent from `src/cli/data.ts` — the catalog that `functype/cli`, the MCP server (`search_docs` / `get_type_api`), and `npx functype` read. Searching the docs for "Validated" therefore returned only the unrelated `ValidatedBrand`, leading consumers to conclude functype lacks applicative validation and hand-roll `Either<List<Error>, _>` reinventions of `FormValidation`.

Register `TypedError` and `Validation` under a new `Validation` category, and document the surface in `docs/FUNCTYPE_FEATURE_MATRIX.md` (prose subsection, following the `HttpError` / `DecoderError` precedent — not a typeclass-grid row). No runtime or API change; docs/discoverability only.

## 1.6.1 - 2026-07-01

**`functype` — `RepeatExhausted.is` runtime type guard for `IO.iterate` / `repeatUntil` / `repeatWhile` (fixes #221).**

When the step effect passed to `IO.iterate` (or the effect that `repeatUntil` / `repeatWhile` are called on) has `E = unknown` — the common shape when lifting a Promise via `IO(() => ...)` or `IO.async(...)` — TypeScript's union algebra collapses `unknown | RepeatExhausted<A>` back to `unknown`, and `RepeatExhausted<A>` is lost from the surface type. The runtime is correct (the `RepeatExhausted` instance still lands in the `Left` at runtime) but consumers couldn't recover it without a cast.

`RepeatExhausted.is<A>(e): e is RepeatExhausted<A>` narrows an `unknown`-typed error back to `RepeatExhausted<A>` so consumers can read `.max` / `.lastValue` without a cast:

```ts
const res = await IO.iterate(seed, step, done, { max: 20 }).run()
res.fold(
  (e) => {
    if (RepeatExhausted.is<StepState>(e)) return e.lastValue // typed, no cast
    throw e as Error
  },
  (settled) => settled,
)
```

The class-level JSDoc explains the union-collapse mechanic and shows both narrowing paths (`RepeatExhausted.is` and pre-annotating step's `E`) for reference.

## 1.6.0 - 2026-07-01

**`functype` — value-driven effect repetition on `IO`: `repeatUntil`, `repeatWhile`, `IO.iterate`.**

Adds the value-channel dual of the existing `retry*` family. `retry*` re-runs the effect while it keeps failing; the new combinators re-run while its _successful output_ hasn't yet met a predicate. Both axes compose — a poll can retry on transient network errors _and_ keep repeating until the payload is ready.

- `io.repeatUntil(done, { max, delayMs? })` — re-run until `done(a) === true`.
- `io.repeatWhile(cont, { max, delayMs? })` — symmetric sibling; re-run while `cont(a) === true`.
- `IO.iterate(seed, step, done, { max? })` — stateful effectful loop threading `S` through an effectful `step` until `done(state)` holds. `done(seed)` is evaluated before the first step, so an already-satisfied seed returns immediately. `max` defaults to `10_000`.
- New tagged error `RepeatExhausted<A>` (with `_tag`, `max`, `lastValue`) surfaces in the `E` channel when the bound is reached before the predicate is satisfied — no hangs, no untyped throws.

Exhaustion is bounded by construction: `max` is required on `repeatUntil` / `repeatWhile`, defaulted on `iterate`. Implementations are stack-safe via the existing IO trampoline (verified over 100k iterations). Closes #219.

A composable `Schedule<In, Out>` value type — unifying retry and repeat under one algebra — is tracked separately as a new `functype-schedule` package and gated on ≥2 real consumers (see #220).

## 1.5.0 - 2026-06-22

**`functype` — add `filterOrElse(predicate, onUnsatisfied)` to `Try` and `Either`.**
Turn a value-level guard into a typed failure without writing a manual `throw` inside a `Try(() => …)` body or breaking the chain with an `if/return Left(...)` ladder.

- `Try<T>.filterOrElse(p, (v) => Error)` — Success with passing predicate stays Success; Success with failing predicate becomes Failure carrying the constructed Error; Failure passes through unchanged (predicate never runs). A throwing predicate surfaces as Failure.
- `Either<L, R>.filterOrElse<L2>(p, (v) => L2): Either<L | L2, R>` — Right with passing predicate stays Right; Right with failing predicate becomes `Left(onUnsatisfied(value))` and widens the Left channel to `L | L2`; Left passes through unchanged.

Direct namesake of Scala's `Either.filterOrElse`. Closes #208.

## 1.4.4 - 2026-06-20

**Security: `functype-mcp-server` — fix unauthenticated RCE via `set_functype_version` (GHSA-wcjj-9m6g-2fr2).**
Credit: [@EQSTLab](https://github.com/EQSTLab) (CVSS 7.8 High, CWE-829).

The `set_functype_version` MCP tool accepted an unconstrained `version` string, interpolated it into `functype@<version>`, and passed the result to `pnpm add`. pnpm honors `file:`, `npm:`, `git+`, and URL alias syntaxes, so an attacker who could call the tool — including via indirect prompt injection in an agent context — could install an arbitrary local or remote package as `functype`. The server then dynamic-imported `functype/cli` from the freshly-installed package, executing attacker-controlled code in the MCP server process.

Three changes:

- **Input validation.** `version` is now matched against a strict regex (semver with optional `~`/`^`/`v` prefix and prerelease/build metadata, or the dist-tags `latest`/`next`/`beta`/`alpha`/`canary`/`rc`). Any `:`, `/`, `\`, `@`, or whitespace is rejected — `file:`, `npm:`, `git+`, and URL aliases are refused before they reach pnpm.
- **`--ignore-scripts`.** The `pnpm add` invocation now passes `--ignore-scripts` as defense in depth, so a malicious npm-published version (one that passes the regex) cannot run lifecycle scripts on install.
- **Transport gating.** `set_functype_version` is only registered when `TRANSPORT_TYPE=stdio` (the default). Over `httpStream` the tool is not exposed at all — an unauthenticated network caller can no longer downgrade the installed `functype` to a vulnerable version.

**Hardening: `functype-mcp-server` HTTP transport defaults to loopback.**
The HTTP listener previously defaulted to `HOST=0.0.0.0`, so enabling `TRANSPORT_TYPE=httpStream` silently bound the server to every interface. The default is now `127.0.0.1`; set `HOST=0.0.0.0` explicitly to bind publicly (and front it with auth).

## 1.4.3 - 2026-06-16

**`eslint-plugin-functype` — fix `prefer-try` false positives and dropped-finally autofix on `try` with a finalizer.**
Two related bugs around `try` statements with a `finally` block:

- Catch-less `try { } finally { }` triggered a misleading "Prefer `Try(() => …)` over try/catch block" warning despite having no catch to lift, because `context.report` ran unconditionally after the autofix gate.
- `try { } catch { } finally { }` could pass the autofix gate, with the suggestion `return Try(() => body)` silently dropping both the catch _and_ the finally — defensive code becomes broken code on a single keypress.

Fixed by a single guard at the top of the `TryStatement` handler: `if (node.finalizer) return`. `Try` cannot model `finally` — the FP primitive for guaranteed cleanup is `IO.bracket`, on the lazy IO type. Plain `try { } catch { }` (no finalizer) still fires as designed. Closes #206.

## 1.4.2 - 2026-06-16

**`eslint-plugin-functype` — fix `prefer-do-notation` false positives on monad conversions.**
The `preferDoForMixedMonads` check was firing on any `CallExpression` whose AST subtree contained
≥2 distinct monad constructor names, conflating conversion shapes like
`Try(...).fold(() => Option.none(), v => Option(v))` with actual composition. Now gated on a
composition-chain test (`.flatMap`/`.map`/`.filter` stacked ≥2 deep); terminal handlers like
`fold`/`match`/`getOrElse` and bare co-occurrence in arg lists no longer trip the rule. Closes #205.

**Build reliability — rolldown renamer guard removed; `Logger` restored to top barrel.**
The non-deterministic chunk-splitter / renamer race that prompted the 1.3.1 build-guard and the
subpath-only `Logger` workaround appears to be fixed upstream in rolldown 1.1.1 (which tsdown's
`~1.1.0` constraint now resolves to). Last 10 main CI runs all reported `[build-guard] clean on
attempt 1`; local determinism harness reports 0/20 unloadable under `RAYON_NUM_THREADS=4`.

- `packages/functype/scripts/build-verified.mjs` and `scripts/check-build-determinism.mjs` removed;
  `package.json` `build` restored to `ts-builds build`.
- `packages/functype/src/index.ts` restores `export type { Logger } from "@/logger/Logger"`.
  `import type { Logger } from "functype"` works again, in addition to the `functype/logger` subpath.
- In-repo consumers (`functype-os/config/bootDiagnostics.ts`, `consoleBootLogger.ts`, the
  boot-diagnostics spec) flipped back to top-barrel imports for consistency with the rest of the
  workspace.

Closes #182 (moot — no upstream repro needed). Closes #179.

## 1.4.1 - 2026-06-14

**`eslint-plugin-functype` — split `prefer-either` try/catch handling into new `prefer-try` rule.**
The old `prefer-either` rule's `TryStatement` handler reported "Prefer `Either<Error, T>`" while
its autofix produced `Try(() => …)` — the message and the fix had been disagreeing since the day
the handler was written. The fix was right; the branding was wrong, and the underlying conceptual
model was too: a raw `try/catch` is "run a computation that may throw" (that's `Try`), while
`Either<E, A>` earns its keep when you _choose_ `E` (typed domain error). The cleanest reflection
is two rules.

- **New rule: `functype/prefer-try`** — owns try/catch. Reports `preferTryOverTryCatch` ("Prefer
  `Try(() => …)` over try/catch block"). Autofix suggests `Try(() => …)` for sync return bodies
  and `Try.fromPromise(…)` for `return await x` bodies. Re-throw-in-catch escape hatch preserved.
- **`functype/prefer-either` narrowed** — keeps `ThrowStatement` → `Either.left(…)` and
  function-return-type checks (`preferEitherReturn`); no longer reports on `try/catch`. Description
  updated to "Use `Either`/`Left`/`Right` for typed domain errors instead of throwing."
- **`recommended` and `strict` configs add `prefer-try` automatically** — consumers on those configs
  see no change in warning count, only the rule name in the warning line changes for try/catch.
- **Migration for custom-config consumers**: if your `.eslintrc` explicitly lists
  `"functype/prefer-either"`, add `"functype/prefer-try"` alongside it to retain try/catch coverage.

Closes #198.

## 1.4.0 - 2026-06-13

**`functype-os` — internal FP cleanup; two breaking type changes.** All 58 lint warnings in the package are gone, fixed at the source rather than silenced:

- `Fs.ts` — 23 `try/catch` blocks replaced with `Try(thunk).toEither(buildErr)` (sync) and `Try.fromPromise(promise)` (async). Same runtime behavior; the FP type tells the story instead of a control-flow keyword.
- `Platform.ts` — all `try/catch` replaced with `Try`. `new Set([...])` swapped for `Set.of(...)`. Imperative for-of loops replaced with `flatMap` / `forEach` chains.
- `ConfigResolver.ts` + `bootDiagnostics.ts` — imperative for-of loops replaced; deep `List.map → flatMap → find` chains broken into a single helper (`presentPaths`) so they stay under the `prefer-do-notation` chain-depth threshold.
- `Env.ts` — `Option(x).fold(Left, Right)` collapsed to `Option(x).toEither(left)`. `try { parser(v) }` replaced with `Try(() => parser(v)).toEither(buildErr)`.
- `PathExpander.ts` — regex callback captures now lifted into `Option` instead of `string | undefined ?? ""`.
- `colors.ts` — removed an unnecessary optional chain that the TS strict checker flagged.
- `eslint.config.mjs` — turned off the `prefer-do-notation` rule's `detectMixedMonads` heuristic with an inline rationale. That sub-check is text-based and false-positives on idiomatic conversions (`Try.toEither`, `Option.toEither`, `Try.toOption`) which are the _recommended_ way to cross monad boundaries. The chain-depth sub-check (the genuinely useful one) stays on.

Breaking (TS-visible only):

- `ProcessError.exitCode: number | null` → `Option<number>`. Constructor now takes `Option<number>`. Consumers reading the field directly need `.fold(...)` / `.orElse(default)`.
- `UserInfo.shell: string | null` → `Option<string>`. Same migration.

Both fields were added in 1.3.x's `Process` and `Platform` modules — they're brand-new public surface that's only had one minor release of exposure. The breakage is mechanical (`x.exitCode === null` → `x.exitCode.isEmpty`, `x.shell ?? ""` → `x.shell.orElse("")`) and consistent with how the rest of `functype-os` models nullables.

**New package: `functype-eval`.** A CLI that scores a TypeScript codebase's functype/FP adherence as
a 0–100 fitness number with a per-dimension breakdown. It runs `eslint-plugin-functype`'s 12 rules via
the ESLint Node API, plus `type-coverage-core` and a ts-morph non-null-assertion scan, and aggregates
them by violation density. `functype-eval score <dir>` supports `--json` and `--threshold N` for CI
gating; `bench` (the Phase 2 LLM eval harness) ships as a stub. Joins the family release line (1.x).

**`functype-eval` empty-input guard.** `score` on a directory with no TypeScript sources no longer
prints a misleading `100/100` (0 LOC trivially scores every density dimension 1.0). It now reports
"no TypeScript sources found" and exits `2` (distinct from `1` = below `--threshold`). `ScoreResult`
gains a `fileCount` field so library callers can detect the same condition.

**`functype` — three additive API surface additions, no breaking changes.**

- **`Option.toEither(E | (() => E))`** — the existing eager form (`toEither(left)`) still works; the new thunk form (`toEither(() => buildLeft())`) defers Left construction until the None path actually fires. Useful when the Left value is expensive or carries context (e.g. `toEither(() => EnvError(name, msg))`). Mirrors the shape `Try.toEither` already supported.
- **`Try.async(() => Promise<T>)`** — lazy thunk variant of `Try.fromPromise(promise)`. `fromPromise` takes an already-started Promise; `Try.async` takes a thunk so creation can be deferred until wrapping. Synchronous throws from inside the thunk become `Failure` the same way async rejections do — making the wrapper safer for code paths where the producer might throw at promise-creation time.
- **`Option.toArray()` and `Try.toArray()`** — direct readonly-array conversion methods symmetric with the existing `toList()`. Some/Success → `[value]`, None/Failure → `[]`. Eliminates the `fold(() => [], v => [v])` boilerplate for the common "use this Option/Try as 0-or-1 array elements" pattern.

CLI metadata (`src/cli/data.ts`) updated to surface the new methods. As a related fix, the Either / Try check-method entries now show parens (`.isLeft()`, `.isSuccess()`) — these have always been type-guard methods, not properties, but were listed without parens in the API reference; removed a stale `.isDefined` entry that never existed in `Option.ts`.

**`functype` MCP server — type registry reconciliation.**

`get_type_api("TaskOutcome")` returned "not found" while simultaneously listing `TaskOutcome` in the available-types message — two underlying registries (`cli/data.ts` TYPES, `cli/full-interfaces.ts` FULL_INTERFACES) had drifted apart. Fix:

- Added curated TYPES entries for `TaskOutcome` and `TaskResult` (both public surface; previously only one of the two registries knew about them).
- Both added to the "Effect" category in the overview.
- The MCP server's "Available types:" error message now reads from TYPES (the source it can actually answer queries from), not FULL_INTERFACES — eliminates the "listed but not findable" mismatch.

**`eslint-plugin-functype` — two false-positive classes fixed.**

Both surfaced while making functype-os lint-clean. The rules were firing on the package's own recommended conversion patterns.

- **`prefer-do-notation` mixed-monad detection** was a text substring scan: any expression whose source contained 2+ of `{"Option", "Either", "Try", "Task"}` triggered the warning — including the _method names_ themselves (`.toEither` contains "Either", `.toOption` contains "Option"). Idiomatic conversions like `Try(...).toEither(buildErr)` always fired. Replaced with AST-aware constructor-call detection: walks the expression looking for distinct monad _constructor_ calls (`Option(...)`, `Either.right(...)`, etc.). Method calls no longer count.
- **`prefer-flatmap` array-returning gate** was flagging any `.map(cb => array)` regardless of the receiver type — including non-collection monads where `.flatMap` expects `Try<T>`/`Option<T>` etc., not an array. Added a receiver-shape gate: when the `.map` receiver is unambiguously a non-collection monad constructor (`Try(...)`, `Option(...)`, etc.), the rule suppresses. Bare identifiers and array literals still fire as before (we don't have type info to disambiguate those).

The eslint pair version bump per the family mirror encoding: `eslint-plugin-functype` and `eslint-config-functype` move from `2.103.x` to `2.104.0`.

**Workspace tooling.**

- All 7 application/library packages in the family (`functype-os`, `-log`, `-react`, `-eval`, `-mcp-server`, `eslint-plugin-functype`, `eslint-config-functype`) now enforce `eslint src --max-warnings 0` in their `lint:check` scripts — any new warning fails CI on those packages. Same discipline applied across the family; consistent regression gate.
- `functype` core does **not** enforce 0 warnings. ~half of its ~170 warnings live in code that IS the implementation of the pattern being checked (`do/index.ts` is the do-notation runtime; `list/List.ts` contains the iteration that `no-imperative-loops` would forbid). Suppressing via per-glob eslint overrides would destroy useful signal. The count is tracked as a health metric instead — see the new "Lint policy" section in `packages/functype/CLAUDE.md` and the extended Design Philosophy comment in `packages/functype/eslint.config.mjs`. For a richer weighted version, run `functype-eval score packages/functype/src`. (CI integration of that metric over time is tracked in issue #197.)
- `eslint-plugin-functype` internals canonically refactored to FP shape (pure recursion over the AST, immutable Set returns, `Object.entries().filter().flatMap()` patterns replacing for-loops + mutable accumulators). Native primitives throughout — no functype runtime dep added. Same external behavior, same test coverage (181 tests).
- Turbo task graph: `lint:check` and `validate` now declare explicit `dependsOn` on `eslint-plugin-functype#build` and `eslint-config-functype#build` so CI on a fresh checkout doesn't race the workspace-linked eslint plugin's dist.

## 1.3.1 - 2026-06-06

**`exports` subpaths now all build (#180):**

12 of the 24 advertised `exports` subpaths — `functype/conditional`, `/decoder`, `/lazy`, `/task`, `/io`, `/functype`, `/typeclass`, `/obj`, `/companion`, `/serialization`, `/util`, `/fetch` — resolved to `dist/*/index.js` files that were never emitted (only the modules in `tsdown.config.ts`'s entry list were built), so importing any of them failed with `ERR_MODULE_NOT_FOUND`. They now build and resolve. The 12 already-working subpaths and the top-level barrel are unchanged. `tsdown.config.ts` now lists entries explicitly, so a published subpath can't silently drift out of the build again.

**Build reliability — rolldown renamer guard:**

functype's build now retries until every emitted entry actually loads (`scripts/build-verified.mjs`), working around the non-deterministic rolldown 1.1.0 chunk/renamer bug described below so a broken bundle can't ship. Tooling-only — no change to published artifacts. (Workspace also moved to pnpm 11 + ts-builds 3.0.0; dev-only.)

**Logger location — temporarily subpath-only (1.3.x):**

Source-only change (no version-bumped artifact): `Logger` is no longer re-exported from the top-level `functype` barrel. Use the `functype/logger` subpath:

```ts
import type { Logger } from "functype/logger"
```

The 1.3.0 published dist on npm has `Logger` reachable from both paths (it was emitted on a "good" rolldown chunk run). Going forward, code that lives in this repo and code that ships in subsequent 1.3.x releases will reach Logger via the subpath only.

**Why:** rolldown 1.1.0 (the bundler tsdown uses under the hood) has a non-deterministic chunk-splitter bug. Re-exporting `Logger` from the top barrel made the rolldown chunk graph dense enough that ~30% of builds emitted `src-*.js` chunks referencing `Companion$N` without a matching definition — `import { IO } from "functype"` would crash with `ReferenceError` at module-evaluation time in downstream consumers (functype-log tests, anywhere). The published 1.3.0 happened to land on a clean build; CI on the same commit hit the broken case. Multiple source-level workarounds (`export * from "@/logger"` → `"@/logger/Logger"`, then `export *` → `export type`) reduced the trigger rate but didn't eliminate it.

**Restore plan:** track rolldown chunk-splitter determinism issues at https://github.com/rolldown/rolldown — file one with a minimal repro if no matching issue exists. Once a fixed rolldown ships, restore the `export type { Logger } from "@/logger/Logger"` line in `packages/functype/src/index.ts` and the `import type { Logger } from "functype"` form in `functype-os/config` / docs / skills. Parity with every other functype type is the target end state.

**Migration for in-repo callers:** the change is mechanical — `import type { Logger } from "functype"` → `import type { Logger } from "functype/logger"`. Already applied to `packages/functype-os/src/config/bootDiagnostics.ts`, `consoleBootLogger.ts`, and `test/config/boot-diagnostics.spec.ts`. Existing consumers on 1.3.0 who imported from the top barrel can keep doing so — their installed artifact carries both paths.

## 1.3.0 - 2026-06-03

Polish on the 1.2.2 type export: `JSONValue` is now reachable two ways — `Serialization.JSONValue` (via the namespace, as before) AND `import type { JSONValue } from "functype"` (top-level, new). Type-only re-export from the serialization barrel — safe across the import cycle that prevents value-level re-exports of the `Serialization` namespace from that path. Conformance suite gains a compile-time assertion that both paths resolve to the same type.

**HTTP production-readiness (targeted at 1.3.0 alongside the config-coordination proposal):**

`functype/fetch` was functionally complete on the happy path but lacked the operational surface every real client hits in the first week. This release closes those gaps — all backward-compatible, no signature drift on existing methods.

- **`IO.retryWhile({ n, while, delayMs? })`** — predicate-based retry. Only retries when `while(error, attempt)` returns true. The `attempt` argument is 1-indexed. Lets you write "retry network blips and 5xx, never 4xx" as a single call.
- **`IO.retryWithBackoff({ n, baseMs, maxMs?, factor?, jitter?, while? })`** — exponential backoff with optional full jitter (50–100% of the computed delay, prevents thundering herd) and predicate gating. Defaults: `factor=2`, `maxMs=30_000`, `jitter=true`, `while = () => true`.
- **`HttpClientConfig.afterResponse`** — symmetric with `beforeRequest`. Effectful transformer `(HttpResponse<unknown>) => IO<never, HttpError, HttpResponse<unknown>>` that runs after the response is parsed and the decoder (if any) succeeds. **Success path only** — `HttpStatusError`, `DecodeError`, `NetworkError` skip the hook and surface directly. Use `.catchTag` / `.tapError` for error-side observability. Refresh-on-401 is a `.catchTag` pattern, not an `afterResponse` pattern (documented).
- **`HttpRequestOptions.params` / `HttpMethodOptions.params`** — typed query record (`HttpQueryParams` exported from `functype/fetch`). `undefined` / `null` values dropped, arrays repeat the key (`{ tag: ["a", "b"] }` → `tag=a&tag=b`), special chars percent-encoded via `URLSearchParams`. Merges with any query string already in the URL.

**Out of scope (owned by the 2.0 plan in `docs/proposals/http-wire-format-2.0.md`):** removal of the deprecated `validate` field, `encode?` per-call hook + `Encoder<A>` type alias, `Decoder.fromZod` adapter package.

**Config coordination + core `Logger` interface (1.3.0, per `docs/proposals/config-coordination-1.3.md`):**

Every functype-backed service rewrites the same boot-time pattern: load env vars, fetch secrets, merge with defaults, log a diagnostic block with masking + env-mismatch + fail-fast. This release ships the contract + composition + standardized diagnostics. No third-party SDK shipped from functype — `ConfigSource` IS the plugin point.

- **`Logger` interface** — minimal 4-method type (`debug`/`info`/`warn`/`error`), type-only, no implementation. Reachable from the top-level `functype` barrel (the convention every other functype type follows) as well as the dedicated `functype/logger` subpath for users who prefer narrow imports. Common shape every present and future sibling package can reference. `DirectLogger` from `functype-log` structurally satisfies `Logger` — no adapter required. If a consumer already has a local `Logger` type, rename on import via `import type { Logger as FunctypeLogger } from "functype"`.
- **`functype-os/config` extended** — adds multi-source coordination + boot diagnostics alongside the existing `ConfigResolver`:
  - **`ConfigSource`** — interface `{ name: string, get(key): Option<string> }`. Any value matching this shape (env, vault, defaults, file-based, user-written adapter) is a `ConfigSource`.
  - **`ProcessEnvSource()`** — wraps existing `Env` (process.env).
  - **`StaticSource(entries, name?)`** — in-memory map source for defaults / test fixtures.
  - **`Layered([sources])`** — first-wins composition over N sources via `Option.isSome()` short-circuit. Composed `name` reflects the resolution chain (`"process.env > infisical > defaults"`).
  - **`consoleBootLogger`** — default `Logger` impl, raw ANSI colors, zero-dep, respects `NO_COLOR` / `FORCE_COLOR` / `process.stdout.isTTY`.
  - **`maskValue(s)`** — short values → `"****"`, longer → `"ab****yz"`. Exported for ad-hoc masking.
  - **`bootDiagnostics({ source, required, sensitive, public, hostEnv, vaultEnvKey, failOn, logger, serviceName })`** — returns `Either<List<MissingKey>, void>`. Always logs the standardized block (header → masked sensitive → raw public → optional env-mismatch). `failOn: "missing"` calls `process.exit(1)` when required keys are absent (production guard); default is `"never"` and returns `Left`.
- **Out of scope:** vault SDK adapters (Infisical/Doppler/Vault/AWS Secrets Manager/1Password) — user-written ~12-line adapters or community packages satisfying `ConfigSource`. `DotenvSource` — `dotenv` is a known package; `import "dotenv/config"` at boot and `ProcessEnvSource()` picks up the values.

**`functype-log` — `createConsoleLogger` / `createDirectConsoleLogger` gain `stream` + `console` options for stdout-as-protocol consumers:**

Latent footgun: the previous shape always passed the global `console` to `loglayer`'s `ConsoleTransport`, which routes `info` / `debug` to `console.info` / `console.debug` (stdout) and `warn` / `error` to stderr. For consumers where stdout is a reserved data/protocol channel — most notably MCP-over-stdio servers, where stdout exclusively carries JSON-RPC — every `logger.info(...)` silently corrupted the protocol. A real incident: `somamcp.createConsoleTelemetry` → `createDirectConsoleLogger` → `console.info` → stdout → MCP client (Claude Desktop) saw non-JSON bytes and disconnected. There was no escape hatch in the library; downstreams had to bypass the factory entirely.

Fix is additive, backward-compatible:

- **`stream?: "stdout" | "stderr"`** on `ConsoleLoggerOptions`. Default `"stdout"` — matches current behavior and the convention of every other Node logging library (pino, winston, bunyan). `"stderr"` routes ALL levels (info/debug/warn/error/trace) through `console.error` so stdout stays clean.
- **`console?: Partial<Console>`** on `ConsoleLoggerOptions`. Fully override the sink — file streams, structured collectors, anything matching the subset of `Console` that loglayer's `ConsoleTransport` calls. Takes precedence over `stream`.
- `createDirectConsoleLogger` forwards both options to `createConsoleLogger` (one-line bridge, picks up the new fields for free).

Default behavior is **unchanged** — only consumers who explicitly pass `stream: "stderr"` or `console: customSink` see different routing. Downstream coordination: `somamcp.createConsoleTelemetry` will pass `stream: "stderr"` (ideally as its OWN default — every MCP-stdio server has the same constraint).

No runtime change to existing APIs. No release cut now — lands when 1.3.0 ships.

## 1.2.2 - 2026-06-01

Type-tightening on `toEnvelope` output (and new `JSONValue` type export) so the DBOS / SuperJSON consumer recipe slots in with zero casts at the boundary. Asymmetric by design — only the OUTPUT tightens; `fromEnvelope`'s input stays `unknown` to preserve Postel's law (be conservative in what you send, liberal in what you accept — same pattern stdlib uses for `JSON.parse`/`stringify`, `Array.from`, etc.). Tightening the input too would push casts up the chain to every less-typed host plumbing layer for no runtime benefit.

**New (additive):**

- `Serialization.JSONValue` — exported recursive type: `string | number | boolean | null | JSONValue[] | { [key: string]: JSONValue }`. The canonical JSON value type — anything `JSON.parse` can return and anything `JSON.stringify` can accept. Used by `toEnvelope` to express its output contract precisely.

**Type-only change (no runtime change, no breaking change):**

- `Serialization.toEnvelope(value: unknown): JSONValue` — output type tightened from `unknown` to `JSONValue`. Consumers wiring `serialize: Serialization.toEnvelope` into a host serializer (DBOS / SuperJSON custom transformer) whose hook expects a JSON-shaped return can now slot it in without a boundary cast.
- `Serialization.fromEnvelope(envelope: unknown): Try<unknown>` — **unchanged**. Input stays `unknown` (the deliberate asymmetry — see above).

## 1.2.1 - 2026-06-01

Post-1.2.0 conformance review (a consuming app's workflow engine, which nests functype values inside DBOS durable-workflow checkpoints via SuperJSON) verified that 1.2.0's universal codec is correct and complete — all 12 Serializable types round-trip with methods intact, the `@functype` marker dispatches without Effect/fp-ts collision, malformed input returns `Failure` instead of throwing. This patch lands the one small enhancement that surfaced + two doc clarifications. None block 1.2.0 adoption; consumers can drop their inline shims once 1.2.1 ships. See `docs/archive/proposals/serialization-1.2.1-followups.md`.

**New (additive):**

- `Serialization.toEnvelope(value: unknown): unknown` — serialize to a parsed JSON shape (object/array/primitive) instead of a string. The driving use case is nesting functype values inside another _structured_ serializer whose custom-transformer hook expects JSON values, not strings — SuperJSON (which DBOS's `DBOS.registerSerialization` calls underneath) re-walks the transformer's output and explodes a string return character-by-character into `{"0":"{","1":"\"",...}`, destroying the round-trip. With `toEnvelope` the consumer recipe is shim-free; previously they had to inline `JSON.parse(Serialization.serialize(v))`.
- `Serialization.fromEnvelope(envelope: unknown): Try<unknown>` — inverse of `toEnvelope`. Equivalent to `deserialize(JSON.stringify(envelope))` but bypasses the stringify/parse roundtrip; the same `revive` walker is applied directly to the parsed JSON. The four functions form a clean algebraic square: `serialize ≡ JSON.stringify ∘ toEnvelope`, `deserialize ≡ fromEnvelope ∘ JSON.parse`.
- `Serialization.deserializeStrict(json: string): Try<unknown>` — strict variant of `deserialize` that returns `Failure` when the parsed JSON doesn't carry an `@functype` marker at the top level. For API/queue/RPC boundaries where the wire format MUST be a functype value and silent pass-through would be a bug. (Implemented as a peer function, not a `{ strict: true }` flag — keeps the one-function-one-purpose convention.)

**Docs (no behavior change):**

- `deserialize`/`serialize` JSDoc clarified: both are described as a **lenient** JSON codec that additionally round-trips functype values. Valid JSON without an `@functype` marker is returned verbatim as `Success(value)` (pass-through); only malformed JSON or unknown markers yield `Failure`. The pass-through is what makes mixed structures work — a step return like `{ user: "alice", score: Right(42) }` round-trips with `user` as a plain string and `score` as a functype `Either` instance.
- `Serialization` namespace docs note the algebraic-square relationship so the four functions read as a coherent set rather than two pairs.

**Tests:**

- Conformance suite gains 17 cases covering: `toEnvelope`/`fromEnvelope` shape + nested reconstruction + algebraic-square laws + a structured-serializer simulation (mimics the SuperJSON/DBOS custom-transformer protocol without depending on those packages — proves the contract that broke with the string API works with the envelope API); `deserializeStrict` semantics on marked envelopes, Effect/fp-ts-shaped lookalikes, primitives, plain objects, and malformed input. Total suite: 1708 → 1725.

**Out of scope (still):**

- A `strict` parameter on `deserialize` itself (deliberately rejected — boolean flags on option objects are a code smell for "this should be two functions"; `deserializeStrict` is the peer).
- Custom Error subclass deserialization via a registry — still deferred.
- YAML/binary universal deserializers — still per-type only.
- Streaming/chunked decoders — still value-in/value-out.

## 1.2.0 - 2026-06-01

Universal-deserialize: a single top-level `Serialization.deserialize(json)` that walks parsed JSON and reconstructs any functype value it encounters — no type argument required by the caller. Closes the asymmetry where 1.1.0 had uniform `serialize()` across all 12 Serializable types but reconstruction required either per-type companions (`Either.fromJSON`, etc) or a caller-supplied `reconstructor`. Drives the DBOS durable-workflow integration (every functype value embedded in a step return survives the JSON round-trip with methods intact); applies to any persistence/RPC boundary that hands you an opaque JSON string and expects a value back.

**New (additive):**

- `functype/serialization` module: top-level `Serialization` namespace exposing the universal API.
  - `Serialization.serialize(value): string` — convenience wrapper over `JSON.stringify`. Functype instances self-stringify via their instance `toJSON()` method, so nested functype values inside plain objects and arrays serialize correctly via the standard JSON `toJSON` protocol with no walker needed.
  - `Serialization.deserialize(json): Try<unknown>` — parses, then walks the result rebuilding any object that carries the `@functype` marker via per-type reconstructors. Plain JSON values walk through unchanged. Strict policy on unknown markers (returns `Failure`, never silently treats foreign data as functype). Returns `Try` so malformed input is an expressible value rather than a throw — matches the functype convention.
  - `Serialization.isFunctypeValue(v): v is Serializable<unknown>` — runtime guard for host serializer integrations (e.g. `isApplicable` in a DBOS recipe).
- `Serialization.SerializedError` + `serializeError(unknown)` + `deserializeError(SerializedError | string)`: canonical Error projection used by every Serializable type that carries an `Error` in its failure branch (Try.Failure, Task.Err, Lazy-with-thrown-thunk). Round-trips `name`, `message`, `stack`, and the full `cause` chain (recursively). `e.name === "TypeError"` works after round-trip; `instanceof TypeError` does not (JSON can't reconstruct user-defined classes without arbitrary code execution).
- Every Serializable type now has an instance-level `toJSON()` method returning the marker-bearing envelope **object** (not a pre-stringified string). Native `JSON.stringify` picks it up via the standard protocol; nested functype values self-stringify recursively for free. The `Serializable<T>` interface (`@/serializable/Serializable`) now requires `toJSON(): SerializableEnvelope` alongside `serialize()`.
- New per-type `fromJSON` companions: `Tuple.fromJSON`, `LazyList.fromJSON`, `Lazy.fromJSON`, `Task.fromJSON`. Together with the existing eight, every Serializable type can now be reconstructed standalone.
- New `Lazy.evaluated<T>(value)` constructor — companion to `Lazy.fromValue` with naming that reads as "Lazy whose thunk was already forced." Used internally by `Lazy.fromJSON`; available for any caller who wants to construct an already-resolved Lazy.

**Envelope format change (`@functype` marker):**

Every functype envelope now carries a namespaced marker stamped at the top:

```jsonc
// 1.1.0:
{ "_tag": "Right", "value": 5 }
// 1.2.0:
{ "@functype": "Either", "_tag": "Right", "value": 5 }
```

The marker is the **type** discriminator; `_tag` remains the **variant** discriminator (Right vs Left, Some vs None, etc.). Both are kept across the board — variant-less types repeat the type name as `_tag` for back-compat with 1.1.0 readers that did `parsed._tag === "List"`.

Required because Effect and fp-ts use **identical** `_tag` strings as functype (`"Some"`/`"None"`, `"Left"`/`"Right"`, `"Success"`/`"Failure"`). A bare-`_tag` dispatcher could silently rebuild an Effect `Option` as a functype `Option` — the marker makes the value unambiguously functype's. (Same defense SuperJSON, DBOS, and other persistence-layer serializers use.) The collision blast radius is real, not theoretical: 1.1.0 already serialized envelopes that overlap exactly with Effect's wire format.

Migration: minimal — the envelope is additive. Existing readers that check `_tag` keep working. Code that asserts exact envelope strings (test fixtures, debug logs) needs a one-line update to include `"@functype"`.

**Behavior change — `Try.Failure` and `Task.Err` envelope shape:**

Both now carry a structured `SerializedError` object instead of flat string fields:

```jsonc
// Try.Failure 1.1.0:
{ "_tag": "Failure", "error": "msg", "stack": "..." }
// Try.Failure 1.2.0:
{ "@functype": "Try", "_tag": "Failure", "error": { "name": "TypeError", "message": "msg", "stack": "...", "cause": { ... } } }
```

`Try.fromJSON` reads the new shape and falls back to the 1.1.0 flat shape for back-compat. `Task.Err` previously lost `stack` entirely; it now survives. Reconstructed errors are plain `Error` instances with `name`/`message`/`stack`/`cause` set — `e.name === "TypeError"` works as a discriminator, `e instanceof TypeError` does not (registry mechanism for custom Error subclasses deferred to a future minor).

**Behavior change — `Lazy.serialize()` forces the thunk:**

Pre-1.2.0, an unevaluated `Lazy` serialized to `{_tag: "Lazy", evaluated: false}` — a shape that could never be reconstructed (you can't recover a closure from JSON). 1.2.0 eliminates this state entirely: `Lazy.serialize()` (and instance `toJSON()`, and `toValue()`) forces the thunk before emitting. If the thunk throws, the failure is captured via `SerializedError`; on deserialize the reconstructed Lazy rethrows the same error on access.

Trade-off: serializing a Lazy now has a **visible side effect** (runs the thunk). This matches Scala's `lazy val` behavior on a serializable class — the alternative is silent data loss. Document this for any code that previously relied on the no-op unevaluated projection.

**Internal — central factory now used everywhere:**

5 types (Lazy, LazyList, Stack, Tuple, Task) previously hand-rolled their `toJSON`/`toYAML`/`toBinary` methods inside `serialize()`, bypassing `createSerializer`. All now route through the central factory (with `createTaggedSerializer` for failure-branch envelopes that don't fit the `{value}` shape). `createCustomSerializer` retained for back-compat but marked `@deprecated` — its single internal caller (`Try.Failure`) is migrated.

**Pluggability for non-functype types in the same JSON:**

Plain JSON values (objects without `@functype`, arrays, primitives) walk through `Serialization.deserialize` unchanged — recursion descends into their children to revive any functype envelopes nested inside, but the surrounding plain data is preserved as-is. This is what makes the DBOS integration work: a step return like `{ user: "alice", score: Right(42), tags: List(["a"]) }` round-trips with `user` as a plain string, `score` as a functype `Either` instance, and `tags` as a functype `List` instance.

**No DBOS / SuperJSON facade in this package:**

`functype` stays serializer-agnostic per the original proposal. The DBOS integration is ~8 lines in the consumer's code (constructs a `DBOSSerializer` from `Serialization.serialize`/`deserialize`); see `docs/archive/proposals/universal-deserialize.md` for the pattern. functype itself knows only its own types + JSON.

**Out of scope (intentional):**

- Custom Error subclass deserialization via a registry — deferred. The plain-Error projection handles the 90% case.
- YAML/binary universal deserializers parallel to the JSON one — `serialize().toYAML()`/`.toBinary()` still per-type only.
- Streaming/chunked decoders — `Serialization.deserialize` is value-in/value-out.

## 1.1.0 - 2026-05-31

`Decoder<T>` API for HTTP responses + request-side ADT flatten bugfix.

**New (additive):**

- `functype/decoder` module: `Decoder<A> = (raw: unknown) => Either<DecoderError, A>` with recursive `DecoderError` (Leaf | Composite) that mirrors input structure on multi-field failures. Effect-TS Schema-style design — accumulation lives in the error data, not in the wrapper.
- Primitives: `Decoder.string`, `Decoder.number`, `Decoder.boolean`, `Decoder.unknown`, `Decoder.nullable`.
- ADT decoders (null-bias by default): `Decoder.option`, `Decoder.either.envelope`, `Decoder.either.discriminated`, `Decoder.list`, `Decoder.array`, `Decoder.map`, `Decoder.object`.
- Tagged round-trip variants: `Decoder.tagged.option/either/try/list/map/obj` — wraps existing `fromJSON` companions for functype-to-functype services that round-trip the `{_tag, value}` shape.
- `HttpRequestOptions.decode?: Decoder<T>` — Either-returning decoder. Maps `Left(DecoderError)` to `HttpError.DecodeError(cause: DecoderError)` preserving structural failure info.
- `HttpRequestOptions.flatten?: boolean` (default `true`) — opt out to emit each ADT's canonical `{_tag, value}` shape via `toValue()` instead of flattening to primitives.

**Bug fix (request-side default behavior):**

Request bodies containing functype ADTs now flatten to primitives by default — `Option` → nullable, `List` → array, `Either` → right-value (Left throws as programmer error), `Try` → success-value (Failure throws), `Map` (string-keyed) → record. The previous behavior was producing messy `JSON.stringify`-of-property-bag output (e.g. `{age: Option(30)}` would serialize as `{"age":{"_tag":"Some","value":30,"isEmpty":false,"size":1}}` since only `Either` had a `toJSON()` method) — broken for the 95%-case of external REST APIs.

If you were intentionally relying on the prior tagged-emission behavior for functype-to-functype services, pass `flatten: false` per request to opt into the canonical `{_tag, value}` shape (now produced explicitly via each ADT's `toValue()`, not via `JSON.stringify` accident) and use `Decoder.tagged.*` on the response side for round-trips.

**Deprecated (still works):**

- `HttpRequestOptions.validate` is now `@deprecated`. Prefer `decode: Decoder<T>` for the Either-returning path; for throw-pattern adapters like Zod's `.parse`, use an adapter package (`functype-zod`'s `Decoder.fromZod(schema)` — separate release) or wrap the throwing function in a small custom decoder. `validate` is kept for full back-compat and will be removed in a future major release.

**Pluggability:** `Decoder<T>` is a plain function type. Anything matching `(raw: unknown) => Either<DecoderError, T>` IS a decoder — no plugin registration, no factory. Zod/TypeBox/Valibot/AJV/hand-rolled adapters are ~15 lines each. A first-party `functype-zod` adapter package will follow in a separate release.

**Naming note:** the recursive structural error type is called `DecoderError` (not `DecodeError`) to avoid collision with the existing `HttpError.DecodeError` variant — these are at different layers. `HttpError.DecodeError` is the HTTP-level wrapper; its `cause` field carries a `DecoderError` when the decode-path failed. The type alias `HttpError.ResponseDecodeError` is exported as a more descriptive synonym for the same variant.

## 1.0.1

### Major Changes (family-cadence reset)

- Family-cadence reset to `1.0.1` so functype catches up to `functype-os`/`-log`/`-react` which were unintentionally jumped to `1.0.0` on 2026-05-30 by a `workspace:^` peerDependency + Changesets dependent-update cascade. No code changes vs `0.61.0` — version-number realignment only. See `docs/RELEASE.md` _Independent cadence_ for the full post-mortem and the new `scripts/check-publish-safety.ts` gate that prevents repeats.

## 0.61.0

### Minor Changes

- [#157](https://github.com/jordanburke/functype/pull/157) [`d9999ca`](https://github.com/jordanburke/functype/commit/d9999ca054867276a775d5b820beb069aa95edd6) Thanks [@jordanburke](https://github.com/jordanburke)! - - **functype** — Adds `HttpClientConfig.beforeRequest`: an effectful (IO-returning) transformer that runs after `defaultHeaders` and per-call headers are merged but before the request is sent. Closes the request/response asymmetry called out in [#154](https://github.com/jordanburke/functype/issues/154) — the response side already composes via `.tap`/`.map`/`.flatMap`/`.catchTag` on the returned IO; `beforeRequest` lets request-side concerns (auth refresh, request IDs, entry logging) compose the same way using standard IO operators. Returning a failed IO short-circuits the call with the produced `HttpError` and `fetch` is never invoked. Strictly additive; no breaking changes. New `HttpRequestView` type re-exported from `functype/fetch`. `Http`'s CLI/MCP entry now also surfaces the full IO chain methods (`.tap` etc.) that were previously not discoverable from the type's own listing, and `npx functype Http --full` now shows the JSDoc'd `HttpClientConfig` interface. Closes [#154](https://github.com/jordanburke/functype/issues/154).

### Patch Changes

- [#144](https://github.com/jordanburke/functype/pull/144) [`4ad7f3d`](https://github.com/jordanburke/functype/commit/4ad7f3d80d778d22dc07797fc514475c2a57677f) Thanks [@jordanburke](https://github.com/jordanburke)! - Family-cadence patch release.
  - **functype** — Adds `IO.bracketExit(acquire, use, release)`. Same shape as `IO.bracket`, but the `release` callback receives the use-step's `Exit<E, A>` so cleanup can branch on success vs failure (matches the Effect-TS / ZIO / cats-effect convention). Existing `IO.bracket` is unchanged. Closes [#136](https://github.com/jordanburke/functype/issues/136).
  - **functype-os** — `Fs.mkdir` and `Fs.mkdirSync` now refuse `recursive: true` under Linux magic filesystem roots (`/proc/`, `/sys/`, `/dev/`) and return `Left(FsError(...))` immediately. Fixes the indefinite hang reported on Linux where libuv blocks instead of erroring fast. Cross-platform behavior is now predictable. Closes [#135](https://github.com/jordanburke/functype/issues/135).

- [#157](https://github.com/jordanburke/functype/pull/157) [`d9999ca`](https://github.com/jordanburke/functype/commit/d9999ca054867276a775d5b820beb069aa95edd6) Thanks [@jordanburke](https://github.com/jordanburke)! - Family-cadence patch release.
  - **functype** — `src/cli/data.ts` interface lists are now source-derived. A new parser (`scripts/parse-interfaces.ts`) walks each type's `extends` clause and recursively expands wrapper interfaces (`Functype`/`FunctypeBase`/`FunctypeSum`/`FunctypeCollection`/`AsyncMonad`/`Monad`/`Applicative`); `scripts/generate-interfaces.ts` writes `src/cli/interfaces.generated.ts`; a `test/cli/data-sync.spec.ts` superset-check fails CI if `TYPES[name].interfaces` ever drops anything in the source extends chain. Effect: `Doable`, `Promisable`, `Reshapeable`, `Applicative`, `AsyncMonad` now correctly surface for `Option`, `Either`, `Try`, `List`, `Obj`, `Lazy`, `Task` in `npx functype <Type>` and `functype-mcp-server`'s `search_docs`. Closes a discoverability gap that hid `Doable` for the entire monadic family.

## 0.60.7

### Patch Changes

- [#142](https://github.com/jordanburke/functype/pull/142) [`4a3d8c9`](https://github.com/jordanburke/functype/commit/4a3d8c99398cce9075e339ecf96697d4ff4ff119) Thanks [@jordanburke](https://github.com/jordanburke)! - Family-cadence patch release.
  - **functype** — `Either`, `Option`, and `Try` now have `.expect(handler)` for unwrap-or-panic with a `never`-returning handler. Sidesteps the TS narrowing trap where arrow-typed `(...): never` helpers fail to propagate through `isLeft()`/`isNone()`/`isFailure()` checks. Closes [#138](https://github.com/jordanburke/functype/issues/138).
  - **functype-os** — `Fs.appendFile` (TaskResult) and `Fs.appendFileSync` (Either) added, mapping errno → `FsError` consistent with the existing read/write helpers. Lets consumers ndjson-append without giving up O_APPEND atomicity. Closes [#128](https://github.com/jordanburke/functype/issues/128).
  - **eslint-plugin-functype** — `prefer-flatmap` no longer flags `[...arr, x]` / `[...arr]` / `[x, ...arr]` (append/identity) or tuple-shaped literals like `[k, v]`. Only fires when the array literal contains at least one nested `ArrayExpression`. Closes [#137](https://github.com/jordanburke/functype/issues/137).

## 0.60.6

### Patch Changes

- [#127](https://github.com/jordanburke/functype/pull/127) [`8c05537`](https://github.com/jordanburke/functype/commit/8c05537504e6a21d69d3093a687fae983a0c641c) Thanks [@jordanburke](https://github.com/jordanburke)! - Align `functype-react` to the family's shared version line. No code changes — this is a coordinated patch bump across all five publishable packages so they ship together at the same version going forward:
  - `functype`, `functype-os`, `functype-log`, `functype-mcp-server`: `0.60.5 → 0.60.6`
  - `functype-react`: `0.60.5 → 0.60.6` (jumped from initial `0.1.0` on npm; npm accepts the forward semver step)

  `functype-react@0.1.0` published via the local escape-hatch path; it has the same workspace deps and peers as the other 0.60.x packages, so the version jump is a label change rather than a code break for consumers.

## [0.60.1] — IO covariant in E and A

Completes the covariance story for the error and success channels of `IO<R, E, A>`.
`IO<R, never, A>` now assigns to `IO<R, AnyError, A>` without a cast, removing a class
of `apiSucceed`-style wrappers that downstream consumers (e.g. dokploy's SomaMCP) had
to carry.

### Highlights

- **`IO<in out R extends Type, out E extends Type, out A extends Type>`** — E and A
  covariant; R invariant (ZIO-style `<in R>` still deferred, tracked separately).
- **`IOEffect.RecoverWith` and `IOEffect.Fold`** widen the input positions of their
  stored callbacks to `unknown`. Matches the pre-existing pattern already used on
  `IOEffect.Map`/`FlatMap`/`MapError`. The public `IO.recoverWith` / `IO.fold`
  methods keep their typed callback signatures — only the internal tagged-union
  representation forgets the input type (the interpreter doesn't need it).
- **Interpreter**: three `unsafeCoerce` sites in `runEffectSync` / `runEffect` to
  recover the erased return type after widening.

### Why it was invariant before

`IOEffect` stored `f: (e: E) => IO<R, E, A>` in two branches. Using `E` as _both_ a
parameter and part of the return of one function type makes that stored function
invariant in `E`, which propagated through the `readonly [IOEffectKey]` field and
locked the whole `IO` interface into invariance. Widening the stored input to
`unknown` eliminates the contravariant use; only the return position holds `E`, so
the whole union is covariant in `E` again.

### Tests

- New `test/io/io-variance.spec.ts` — six `expectTypeOf` / `@ts-expect-error`
  assertions guarding E and A covariance and rejecting narrowing.
- All 1569 existing tests pass unchanged.

### Still to do

- **`<in R>` (ZIO-style contravariant R)** — scoped as a follow-up PR. The
  union-based R encoding (functype uses `R | R2`, ZIO uses `R & R2`) interacts with
  `provideContext<R2 extends R>` and `Exclude<R, R2>` in ways that need their own
  audit before flipping the annotation.

## [0.60.0] — Variance across the container family

> Note: originally tagged as `0.6.0` but retagged as `0.60.0` because
> `0.59.1 > 0.6.0` by semver numeric comparison (59 > 6). `0.60.0` is the
> correct successor to the `0.59.x` line.

End of a three-release arc that made every functype container covariant in its
type parameter(s). What started as a surface-level fix to `Either.or` in
0.57.2 turned into an architectural realignment with Scala's collection
variance model. Every documented below is motivated by a real downstream bug
surfaced by envpkt (41 TS errors in a boot pipeline); all 1563 library tests
pass at every step.

### Highlights

- **Sum types (Option, Either, Try)** are covariant in all their type params.
  Narrow errors assign to wider unions via subtyping. Sum types no longer
  extend `Traversable` — they extend a new `FunctypeSum` base with no
  collection-style methods.
- **Collections (List, Set, LazyList)** are covariant via Scala-aligned
  method shapes — `contains(unknown)`, `remove(unknown)`, `add<B>(B): C<A | B>`,
  `concat<B>(C<B>): C<A | B>`, and `reduce` guarded by `Widen<A, B>`.
- **`Widen<A, B>`** (`src/typeclass/variance.ts`) — TS equivalent of Scala's
  `[B >: A]` lower-bound constraint. `list.reduce<string>(...)` on `List<number>`
  is now a compile error instead of a runtime type lie.
- **Base typeclasses** (Traversable, Extractable, Functor, Monad, AsyncMonad,
  etc.) declared `<out T>` with widened default shapes. Every implementer
  inherits the covariance-safe signatures without per-type overrides.
- **Intentionally invariant**: `Ref<A>` (mutable cell), `Obj<T>` (record type
  with `keyof`), `Map<K, _>` (key type). Documented with JSDoc.
- **Still to do**: `IO<R, E, A>` needs ZIO-style `<in R, out E, out A>`
  variance (requirement channel is contravariant). Separate patch.

### Release timeline

- **0.57.2** — widen `Either.or` to `<L2>(Either<L2, R>): Either<L | L2, R>`
- **0.57.3** — widen `Either.ap`, `flatMap`, `flatMapAsync`, `traverse`
- **0.58.0** — Scala-aligned sum-type hierarchy; `FunctypeSum` base; Either/Try
  drop collection-ish methods (reduce, reduceRight, size, isEmpty, find,
  count, toList, lazyMap). Declared `<out L, out R>` / `<out T>`
- **0.58.1** — List<out A>, Set<out A>. Scala-aligned `unknown` element
  queries + `<B>` additive widening. `toList()` restored on sum types
- **0.59.0** — Phase A: typeclass-level upgrade. `Widen<A, B>` helper + per-site
  `reduceWiden`/`reduceRightWiden` utilities. Redundant per-type overrides
  removed
- **0.59.1** — Phase B: remaining containers declared covariant (Identity,
  Tuple, LazyList, Lazy, Map<K, +V>, Task/Ok/Err). Ref and Obj documented as
  intentionally invariant
- **0.6.0** — variance guide (`docs/variance-guide.md`), skill update,
  feature-matrix variance column. Milestone release

### Breaking

- `Either<L, R>` and `Try<T>` no longer have `reduce`, `reduceRight`, `size`,
  `isEmpty`, `find`, `count`, `toList`, `lazyMap`. Migration:
  - `.reduce(f)` → `.fold(() => zero, r => f(zero, r))`
  - `.size` / `.isEmpty` → `e.isLeft()` / `e.isRight()`
  - `.toList()` → `.fold(() => [], r => [r])` (or `.toOption().toList()`)
  - `.find(p)` → `.exists(p) ? .toOption() : None()`
  - `.lazyMap(f)` → `.map(f)` or generator literal

- `reduce<B>(op)` on collections now requires `B` to be a supertype of `A`
  (enforced via `Widen<A, B>`). Prior code with `B = A` (the default) compiles
  unchanged. Code that explicitly passed an unrelated `B` compiled silently
  and produced a runtime type lie — that code now fails at compile time, as
  intended.

See [`docs/variance-guide.md`](./docs/variance-guide.md) for the full
contributor reference.

## [0.17.2] - 2025-01-15

### Added

- **Companion Pattern Enhancements**
  - New `CompanionTypes` module with helper types for working with Companion objects
    - `CompanionMethods<T>` - Extract companion methods type from a Companion object
    - `InstanceType<T>` - Extract instance type from a constructor function
    - `isCompanion()` - Runtime type guard to check if a value is a Companion object
  - New `SerializationCompanion` module with shared serialization utilities
    - `createSerializer()` - Create serializer for simple tagged values
    - `createCustomSerializer()` - Create serializer for complex objects
    - `fromJSON()`, `fromYAML()`, `fromBinary()` - Generic deserialization helpers
    - `createSerializationCompanion()` - Generate companion serialization methods
  - Added type guards as static methods in companion objects:
    - `Option.isSome()`, `Option.isNone()` - Type guards for Option
    - `Either.isLeft()`, `Either.isRight()` - Type guards for Either
    - `Try.isSuccess()`, `Try.isFailure()` - Type guards for Try

- **Documentation**
  - New comprehensive guide: `docs/companion-pattern.md` explaining the Companion pattern
  - Complete examples of creating custom Companion types
  - Comparison with Scala's companion objects and other TypeScript patterns

- **Exports**
  - Added package.json exports for `functype/companion` and `functype/serialization`
  - Exported CompanionTypes and SerializationCompanion from main index

### Changed

- **Either Refactored to Companion Pattern**
  - Migrated Either from namespace object pattern to Companion pattern for consistency
  - All Either types now follow the same pattern as Option, Try, List, etc.
  - Added `Either.left()` and `Either.right()` companion methods
  - Maintains full backward compatibility - `Left()` and `Right()` still work

- **Standardized Serialization**
  - Refactored 6 types to use shared serialization utilities: Option, Try, List, Set, Map, Lazy
  - Consistent serialization format across all types
  - Reduced code duplication and improved maintainability

### Tests

- Added comprehensive tests for CompanionTypes helper functions (9 tests)
- Added comprehensive tests for SerializationCompanion utilities (18 tests)
- All 1079 existing tests continue to pass

## [0.8.61] - 2025-03-30

### Added

- Enhanced Task module to better serve as adapter between promise-based code and functional patterns
  - Added `fromPromise` adapter to convert promise-returning functions to Task-compatible functions
  - Added `toPromise` converter to transform Task results back to promises
  - Improved documentation for Task semantics
- Created comprehensive migration guide in `docs/TaskMigration.md` showing how to migrate from promises to functional Task patterns
- Added tests for new Task adapter methods

### Fixed

- Fixed implementation of `Task.Sync` and `Task.Async` to better align with functional patterns
- Updated README with correct Task examples and usage patterns
- Updated TODO list to reflect completed Task enhancements

## [0.8.60] - 2025-03-15

### Changed

- Renamed Companion parameters for better clarity

## [0.8.59] - 2025-03-10

### Changed

- Reorganized directory structure
- Fixed compilation issues throughout the codebase
