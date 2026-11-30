/**
 * Blocks inference from `T`, as TypeScript's `NoInfer<T>` does, and otherwise checks as `T`.
 *
 * `fold` and `match` use it on each handler's result so a handler can return a sibling's type
 * without that type being inferred from it: `(v) => Right(v)` takes its `Left` type from a sibling
 * `Left<string, number>(...)`.
 *
 * Not `NoInfer`, because `NoInfer` wrapping a value-or-promise union doesn't check like the union:
 * `() => NoInfer<number | PromiseLike<number>>` rejects `async () => Promise.reject(e)`, which
 * `() => number | PromiseLike<number>` accepts. A `fold` returned from an `async` function expects
 * just such a union, so an async handler failed to compile (#681; TypeScript #65742). This
 * indexed-access form defers inference the same way and resolves to plain `T`.
 */
export type Sibling<T> = [T][T extends unknown ? 0 : never]
