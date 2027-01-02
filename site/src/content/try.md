# Try<T>

Safely execute operations that might throw exceptions.

## Overview

Try wraps operations that might throw exceptions, converting them to `Success` or `Failure` values. It bridges exception-based code with functional error handling.

## Basic Usage

```typescript
import { Try } from "functype/try";

// Wrap potentially throwing code
const result = Try(() => JSON.parse(jsonString));

// Check state
result.isSuccess(); // true if no exception
result.isFailure(); // true if exception thrown

// Extract values
result.getOrElse(() => ({})); // value or default
result.orThrow(); // value or re-throw
result.toEither((error) => error); // Either<Error, T>; pass a value or a builder for the Left
```

## Constructors

| Method               | Description                                 |
| -------------------- | ------------------------------------------- |
| `Try(() => value)`   | Wrap a potentially throwing function        |
| `Try.success(value)` | Create a Success directly                   |
| `Try.failure(error)` | Create a Failure directly (Error or string) |
| `Try.fromPromise(p)` | Create Try from a Promise (async)           |

## Transformations

```typescript
// Map - transform success value
Try(() => "hello").map((s) => s.toUpperCase()); // Success("HELLO")
Try<string>(() => {
  throw new Error("boom");
}).map((s) => s.toUpperCase()); // Failure, map is skipped

// FlatMap - chain Try operations
Try(() => readFile(path))
  .flatMap((content) => Try(() => JSON.parse(content)))
  .flatMap((data) => Try(() => validate(data)));

// Recover - handle failures by mapping over the error
Try(() => riskyOperation()).recover((error) => fallbackValue);

// RecoverWith - handle with another Try
Try(() => primarySource()).recoverWith((error) => Try(() => backupSource()));

// Exists / Every - test the success value. A Failure gives false for exists and true for every
Try(() => 5).every((x) => x > 3); // true
Try<number>(() => {
  throw new Error("boom");
}).every((x) => x > 3); // true: no success value to fail

// FilterOrElse - turn a value-level guard into a typed Failure (no manual throw)
Try.success(parse(raw))
  .filterOrElse(
    (j) => j.data.children.length > 0,
    () => new Error("Post not found"),
  )
  .map((j) => j.data.children[0]?.data); // ?. because noUncheckedIndexedAccess can't see the guard
```

## Pattern Matching

```typescript
// Using fold
const message = Try(() => fetchData()).fold(
  (error) => `Failed: ${error.message}`,
  (data) => `Got ${data.length} items`,
);

// Using match
result.match({
  Success: (value) => console.log("Got:", value),
  Failure: (error) => console.error("Error:", error),
});
```

## Error Handling Patterns

```typescript
// Chain multiple operations
const result = Try(() => readConfig())
  .flatMap((config) => Try(() => connectDB(config)))
  .flatMap((db) => Try(() => db.query("SELECT * FROM users")))
  .recover(() => []); // Return empty array on any failure

// Transform errors
Try(() => riskyCall()).mapError((err) => new CustomError(err.message));

// Filter with predicate
Try(() => parseInt(input)).filterOrElse(
  (n) => n > 0,
  () => new Error("Must be positive"),
);
```

## Side Effects and Cleanup

`tap` runs on a Success and `tapError` on a Failure. Both return the same Try. If the callback throws, that error becomes the Failure.

```typescript
// Clean up after a failure only, then throw the original error
Try(() => riskyCall())
  .tapError((error) => console.error(error.message))
  .orThrow();
```

For cleanup that runs on success too, use `IO.bracket` with `runSync()`. It rethrows what `use` threw, and gives an `Either` otherwise:

```typescript
import { IO } from "functype/io";

declare const open: () => {
  readonly read: () => string;
  readonly close: () => void;
};

const text = IO.bracket(
  IO.sync(() => open()),
  (file) => IO.sync(() => file.read()),
  (file) => IO.sync(() => file.close()),
)
  .runSync()
  .orThrow();
```

## Do-Notation

```typescript
import { Do, $ } from "functype/do";
import { Try } from "functype/try";

const result = Do(function* () {
  const config = yield* $(Try(() => readConfig()));
  const db = yield* $(Try(() => connectDB(config)));
  const users = yield* $(Try(() => db.query("SELECT * FROM users")));
  return users;
}); // Try<User[]>
```

## Key Features

- **Exception Bridge**: Convert throwing code to functional style
- **Composable**: Chain operations without try-catch blocks
- **Recovery**: Elegant fallback patterns
- **Type-Safe**: Success type tracked at compile time

## When to Use Try

- Wrapping external code that throws exceptions
- JSON parsing, file operations, network calls
- When you want to chain operations that might fail
- Converting exception-based APIs to functional style

## Type Conversions

```typescript
tryValue.toOption(); // None for Failure, Some for Success
tryValue.toEither((error) => error); // Left(error) or Right(value)
tryValue.toPromise(); // Rejected or Resolved Promise
```

## API Reference

See full API documentation at [functype API docs](https://functype.org/api-docs/types/Try.html)
