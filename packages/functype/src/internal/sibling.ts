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
 *
 * TypeScript fixed the bug in microsoft/TypeScript PR 65836 ("Unwrap NoInfer when computing awaited
 * types"), merged 2026-12-09 into the TypeScript 7 (Go) line after the 7.1 RC, so it should ship in
 * 7.2. The 6.x line, which functype builds with, doesn't have it. Keep `Sibling` until the lowest
 * TypeScript version functype supports includes the fix; then `NoInfer` can replace it, if the
 * async-handler tests in `test/foldable/fold-branch-types.spec.ts` still pass.
 */
export type Sibling<T> = [T][T extends unknown ? 0 : never]
