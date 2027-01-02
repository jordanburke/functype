# Common functype Patterns

This document provides additional pattern examples and recipes for using functype in real-world scenarios.

## Null Safety Patterns

### Nested Optional Properties

```typescript
import { Option } from "functype"

interface User {
  profile?: {
    settings?: {
      theme?: string
    }
  }
}

// Instead of: user?.profile?.settings?.theme ?? 'light'
const theme = Option(user)
  .flatMap((u) => Option(u.profile))
  .flatMap((p) => Option(p.settings))
  .flatMap((s) => Option(s.theme))
  .getOrElse(() => "light")
```

### Optional Function Calls

```typescript
import { Option } from "functype"

// Instead of: callback?.()
Option(callback).map((fn) => fn())

// With arguments
Option(callback).map((fn) => fn(arg1, arg2))
```

### Conditional Value Assignment

```typescript
import { Option } from "functype"

// Instead of: const value = condition ? compute() : null
const value = Option(condition ? compute() : null).getOrElse(() => defaultValue)

// Or using filter
const filtered = Option(compute())
  .filter(() => condition)
  .getOrElse(() => defaultValue)
```

## Error Handling Patterns

### Validation Chains

```typescript
import { Either, Left, Right } from "functype"

type ValidationError = string
type User = { email: string; age: number; username: string }

const validateEmail = (email: string): Either<ValidationError, string> =>
  email.includes("@") && email.includes(".") ? Right(email) : Left("Invalid email format")

const validateAge = (age: number): Either<ValidationError, number> =>
  age >= 18 ? Right(age) : Left("Must be 18 or older")

const validateUsername = (username: string): Either<ValidationError, string> =>
  username.length >= 3 ? Right(username) : Left("Username must be at least 3 characters")

function createUser(email: string, age: number, username: string): Either<ValidationError, User> {
  return validateEmail(email).flatMap((validEmail) =>
    validateAge(age).flatMap((validAge) =>
      validateUsername(username).map((validUsername) => ({
        email: validEmail,
        age: validAge,
        username: validUsername,
      })),
    ),
  )
}

// Usage
const result = createUser("test@example.com", 25, "alice").fold(
  (error) => console.error("Validation failed:", error),
  (user) => console.log("User created:", user),
)
```

### Multiple Error Types

```typescript
import { Either, Left, Right } from "functype"

type NetworkError = { type: "network"; message: string }
type ParseError = { type: "parse"; details: string }
type ValidationError = { type: "validation"; field: string }

type AppError = NetworkError | ParseError | ValidationError

function fetchAndValidate(url: string): Either<AppError, Data> {
  return fetchData(url)
    .mapLeft<AppError>((msg) => ({ type: "network", message: msg }))
    .flatMap(parseData)
    .flatMap(validateData)
}
```

### Retry Logic with Try

```typescript
import { Try } from "functype"
import { Option } from "functype"

function retryOperation<T>(operation: () => T, maxAttempts: number = 3): Try<T> {
  let lastError: Error | undefined

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const result = Try(operation)

    if (result.isSuccess()) {
      return result
    }

    lastError = result.fold(
      (error) => error,
      () => new Error("Unknown error"),
    )
  }

  return Try.failure<T>(lastError ?? new Error("All retry attempts failed"))
}

// Usage
const data = retryOperation(() => fetchFromAPI(), 3).recover((error) => {
  console.error("Failed after retries:", error)
  return cachedData
})
```

## Collection Patterns

### GroupBy

```typescript
import { List } from "functype"

interface Item {
  category: string
  name: string
}

const items = List<Item>([
  { category: "fruit", name: "apple" },
  { category: "fruit", name: "banana" },
  { category: "vegetable", name: "carrot" },
])

// Built-in groupBy returns Map<K, List<A>>
const grouped = items.groupBy((item) => item.category)
// Map { "fruit" => List([apple, banana]), "vegetable" => List([carrot]) }
```

### Partition by Predicate

```typescript
import { List } from "functype"

const numbers = List([1, 2, 3, 4, 5, 6])

// Built-in partition returns [matching, non-matching]
const [evens, odds] = numbers.partition((n) => n % 2 === 0)
// evens: List([2, 4, 6])
// odds: List([1, 3, 5])
```

### Safe Head/Tail Operations

```typescript
import { List } from "functype"

const list = List([1, 2, 3, 4, 5])

// Safe head (first element). head, headOption, last, lastOption, tail and init are methods (2.0)
const first = list.headOption().getOrElse(() => 0) // 1

// Safe last element
const end = list.lastOption().getOrElse(() => 0) // 5

// tail() and init() copy the rest of the list, so call them once rather than in a loop
const restSum = list.tail().foldLeft(0)((sum, n) => sum + n)
const initSum = list.init().foldLeft(0)((sum, n) => sum + n)
```

## Obj Patterns

### Immutable Object Building

Before, mutable object assignment:

```typescript
const headers: Record<string, string> = { "User-Agent": userAgent }
if (requiresAuth && accessToken) {
  headers["Authorization"] = `Bearer ${accessToken}`
}
```

After, a fluent immutable chain:

```typescript
import { Obj } from "functype"

const headers = Obj({ "User-Agent": userAgent } as Record<string, string>)
  .when(requiresAuth && !!accessToken, { Authorization: `Bearer ${accessToken}` })
  .value()
```

### Conditional Config Assembly

```typescript
const config = Obj({ debug: false, port: 3000 })
  .merge({ logLevel: "info" }) // merge adds keys; assign only overrides existing ones
  .when(process.env.NODE_ENV === "production", { debug: false, logLevel: "error" })
  .when(process.env.NODE_ENV === "development", { debug: true })
  .value()
```

### Safe Property Access

```typescript
const user = Obj({ name: "John", age: 30 })
user.get("name") // Some("John")
user.get("email" as keyof typeof user.data) // None
```

### Object Reshaping

```typescript
const fullUser = Obj({ name: "John", age: 30, role: "admin", ssn: "123-45-6789" })

// Pick only safe fields for API response
const publicUser = fullUser.pick("name", "age", "role").value()

// Remove sensitive fields
const safeUser = fullUser.omit("ssn").value()
```

## Async Patterns

### Promise to Either

```typescript
import { Either, Left, Right } from "functype"

async function fetchUserSafe(id: string): Promise<Either<Error, User>> {
  try {
    const response = await fetch(`/api/users/${id}`)
    const data = (await response.json()) as User
    return Right(data)
  } catch (error) {
    return Left(error as Error)
  }
}

// Usage
const result = await fetchUserSafe("123")
result.fold(
  (error) => console.error("Failed to fetch user:", error),
  (user) => console.log("User:", user),
)
```

### Sequential Async Operations

Don't write a helper or a `reduce` over promises; the built-ins cover it (1.13+).

```typescript
import { Either, List } from "functype"

// Plain promises, one at a time, in order
const users = await List(userIds).mapAsync(fetchUser)

// Either-returning calls: one at a time, stops at the first Left
const saved = await Either.traverseAsync(rows, saveRow) // Either<SaveError, Saved[]>

// Bounded parallelism instead of strict order
const pages = await Either.traverseAsync(urls, fetchPageSafe, { concurrency: 4 })
```

### Appending a computed batch to an accumulator

When replacing a `forEach` + `push` loop, never spread a batch into a call: `acc.push(...batch)`
passes every element as an argument, and a large batch throws `RangeError: Maximum call stack size
exceeded`, which no `Either` catches. Keep one entry per batch and flatten once at the end.

Wrong, crashes on a large folder:

```typescript
const candidates: string[] = []
found.forEach((folder) => candidates.push(...folder.files))
```

Right, one entry per batch, flattened once:

```typescript
const candidates = List(found).flatMap((folder) => folder.files)

// Async batches: collect them, then flatten
const batches = await List(folders).mapAsync(listFiles) // List<File[]>
const files = batches.flatMap((batch) => batch)
```

## Combining Types

### Option with Either

```typescript
import { Option } from "functype"
import { Either, Left, Right } from "functype"

// Convert Option to Either
const optionValue: Option<string> = Option("hello")
const eitherValue: Either<string, string> = optionValue.fold(
  () => Left("Value not found"),
  (value) => Right(value),
)

// Or using helper
function optionToEither<E, T>(option: Option<T>, errorValue: E): Either<E, T> {
  return option.fold(
    () => Left(errorValue),
    (value) => Right(value),
  )
}
```

### Try to Option

```typescript
import { Try } from "functype"
import { Option } from "functype"

const result = Try(() => JSON.parse(jsonString))
  .toOption() // Built-in conversion
  .getOrElse(() => defaultObject)
```

## Performance Patterns

### Lazy Evaluation

```typescript
import { Lazy } from "functype"

// Expensive computation only runs when needed
const expensive = Lazy(() => {
  console.log("Computing...")
  return heavyComputation()
})

// Not computed yet...
console.log("Before access")

// Now it computes (only once)
const value1 = expensive.orThrow()
const value2 = expensive.orThrow() // Uses cached value
```

### LazyList for Large Datasets

```typescript
import { LazyList } from "functype"

// Infinite sequence
const naturals = LazyList.iterate(0, (n) => n + 1)

// Only computes what's needed
const firstTenEvens = naturals
  .filter((n) => n % 2 === 0)
  .take(10)
  .toArray() // [0, 2, 4, 6, 8, 10, 12, 14, 16, 18]
```

`LazyList.unfold(seed, f)` replaces a `while` loop that carries a state: `f` returns `Some([element, nextState])`, or `None` to end. Write `Option(done ? undefined : [element, nextState])`: a bare `None()` in a ternary doesn't compile here.

```typescript
import { LazyList, Option } from "functype"

type Folder = { readonly name: string; readonly parent?: Folder }
const folder: Folder = { name: "c", parent: { name: "b", parent: { name: "a" } } }

// The folder's name, then each parent's: List(["c", "b", "a"])
const path = LazyList.unfold(Option(folder), (next) => next.map((f) => [f.name, Option(f.parent)])).toList()
```

For async steps, such as reading pages until the last one, thread the state through `IO.iterate`.

## Builder Patterns

### Fluent Configuration

```typescript
import { Option } from "functype"

class QueryBuilder {
  private _select: string[] = []
  private _where: string[] = []
  private _limit?: number

  select(...fields: string[]): this {
    this._select.push(...fields)
    return this
  }

  where(condition: string): this {
    this._where.push(condition)
    return this
  }

  limit(n: number): this {
    this._limit = n
    return this
  }

  build(): string {
    const select = `SELECT ${this._select.join(", ")}`
    const where = this._where.length > 0 ? ` WHERE ${this._where.join(" AND ")}` : ""
    const limit = Option(this._limit)
      .map((n) => ` LIMIT ${n}`)
      .getOrElse(() => "")

    return select + where + limit
  }
}

// Usage
const query = new QueryBuilder().select("id", "name", "email").where("active = true").limit(10).build()
```

## Type Refinement

### Branded Types with ValidatedBrand

```typescript
import { ValidatedBrand } from "functype"

// Create branded types with validation
type Email = ValidatedBrand<"Email", string>

const Email = ValidatedBrand("Email", (value: string) => value.includes("@"))

// Usage
const email = Email.from("test@example.com").fold(
  (error) => console.error(error),
  (validEmail) => sendEmail(validEmail), // Type is Email, not string
)
```

## IO Patterns

### Basic Effect Composition

```typescript
import { IO, Layer, Tag } from "functype"

// Define a service
interface UserService {
  findUser(id: string): Promise<User | null>
  saveUser(user: User): Promise<void>
}
const UserService = Tag<UserService>("UserService")

// Create effects that use the service
const getUser = (id: string) =>
  IO.gen(function* () {
    const service = yield* IO.service(UserService)
    const user = yield* IO.tryPromise({
      try: () => service.findUser(id),
      catch: (e) => new UserNotFoundError(id, e),
    })
    return user
  })

// getUser(id) is IO<UserService, UserNotFoundError, User | null>: IO.gen records the services
// it reads and the errors it can fail with, so it won't run until UserService is provided.
const live: UserService = {
  findUser: async (id) => db.findUser(id),
  saveUser: async (user) => {
    await db.saveUser(user)
  },
}

// Run the program
const user = await getUser("123").provideLayer(Layer.succeed(UserService, live)).run() // Either: Left on failure
```

### Error Handling with IO

```typescript
import { IO } from "functype"

// catchTag matches on `_tag`
class NetworkError extends Error {
  readonly _tag = "NetworkError" as const
}
class ParseError extends Error {
  readonly _tag = "ParseError" as const
}

const fetchData = IO.tryPromise({
  try: () => fetch(url),
  catch: () => new NetworkError("Failed to fetch"),
}).flatMap((response) =>
  IO.tryPromise({
    try: () => response.json(),
    catch: () => new ParseError("Failed to parse JSON"),
  }),
)

// Handle specific errors
const result = fetchData
  .catchTag("NetworkError", (e) => IO.succeed(fallbackData))
  .catchTag("ParseError", (e) => IO.succeed(defaultValue))
```

`Tagged` makes a tagged error without a class: a plain object, with a constructor and a type guard.

```typescript
import { IO, Tagged } from "functype"

type NotFound = { readonly _tag: "NotFound"; readonly id: string }
const NotFound = Tagged<NotFound>("NotFound")

const find = (id: string): IO<never, NotFound, string> => IO.fail(NotFound({ id }))
const name = find("7").catchTag(NotFound.tag, (e) => IO.succeed(`guest ${e.id}`))
```

### Resource Management with Bracket

```typescript
import { IO } from "functype"

const program = IO.bracket(
  IO.sync(() => openConnection()), // acquire
  (conn) => IO.async(() => conn.query("SELECT * FROM users")), // use
  (conn) => IO.sync(() => conn.close()), // release
)
// Connection is always closed, even if query fails
```

## Cancellation Patterns

### Cancel an Async Effect

```typescript
import { IO } from "functype"

const load = IO.tryPromise({
  // the run's signal reaches fetch, so cancelling stops the request itself
  try: (signal) => fetch("/api/data", { signal }).then((r) => r.json() as Promise<unknown>),
  catch: (error) => new Error(`Load failed: ${String(error)}`),
})

const { result, cancel } = load.runCancellable()

// Cancel if user navigates away
onNavigateAway(() => cancel())

const outcome = await result // Left(InterruptedError) once cancelled
outcome.fold(
  (error) => console.error("Failed:", error.message),
  (data) => renderData(data),
)
```

### Report Progress From Inside the Effect

IO has no progress channel. Call your own callback as the work advances, and cancel with a signal:

```typescript
import { IO } from "functype"

const upload = IO.tryPromise({
  try: async (signal) => {
    const chunks = splitIntoChunks(data)
    for (const [i, chunk] of chunks.entries()) {
      signal?.throwIfAborted()
      await uploadChunk(chunk)
      updateProgressBar(((i + 1) / chunks.length) * 100)
    }
    return { uploaded: chunks.length }
  },
  catch: (error) => new Error(`Upload failed: ${String(error)}`),
})

const controller = new AbortController()
const exit = await upload.runExit({ signal: controller.signal }) // Interrupted once aborted
```

### Matching on the Outcome

```typescript
import { IO } from "functype"

const config = IO.tryPromise({ try: () => loadAndParseConfig(), catch: (error) => new Error(String(error)) })

// run() gives an Either: typed failures only
const result = await config.run()
const message = result.fold(
  (error) => `Failed: ${error.message}`,
  (loaded) => `Loaded ${loaded.name}`,
)

// runExit() also tells a defect and an interruption apart
const exit = await config.runExit()
const status = exit.match({
  Success: (loaded) => `Loaded ${loaded.name}`,
  Failure: (error) => `Failed: ${error.message}`,
  Interrupted: () => "Cancelled",
  Die: () => "Bug",
})
```

## Do-Notation Patterns

### Sequential Dependent Operations

```typescript
import { Do, $, Option, Either } from "functype"

// Option comprehension: an Option-only Do is an Option
const userTheme = Do(function* () {
  const user = yield* $(Option(currentUser))
  const profile = yield* $(Option(user.profile))
  const settings = yield* $(Option(profile.settings))
  return settings.theme
}).getOrElse(() => "light")

// Either validation chain
const validated = Do(function* () {
  const email = yield* $(validateEmail(form.email))
  const age = yield* $(validateAge(form.age))
  const name = yield* $(validateName(form.name))
  return { email, age, name }
})
```

### Cartesian Products

```typescript
import { Do, $, List } from "functype"

// All combinations of x and y
const pairs = Do(function* () {
  const x = yield* $(List([1, 2, 3]))
  const y = yield* $(List(["a", "b"]))
  return `${x}${y}`
})
// List(["1a", "1b", "2a", "2b", "3a", "3b"])
```
