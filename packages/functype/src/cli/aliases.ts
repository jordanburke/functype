/** Names that people reach for on one functype type, and what that type calls them. */
export type TypeAliases = {
  /** Methods on a value, such as `option.unwrap()`. */
  readonly instance?: Readonly<Record<string, string>>
  /** Functions on the companion, such as `Option.fromNullable(x)`. */
  readonly static?: Readonly<Record<string, string>>
}

/**
 * Method names from other libraries and native types that functype spells differently, by type. Tooling
 * shows the value, which is text for a person or an agent, as the replacement. Each `name(` in a value must exist on the type, and no key may:
 * `test/cli/aliases.spec.ts` checks both.
 */
export const ALIASES: Readonly<Record<string, TypeAliases>> = {
  Option: {
    instance: {
      get: "orThrow() or getOrElse(() => fallback)",
      unwrap: "orThrow() or getOrElse(() => fallback)",
      getOrDefault: "getOrElse(() => fallback)",
      getOrUndefined: "orUndefined()",
      getOrNull: "orNull()",
      unwrapOr: "getOrElse(() => fallback)",
      andThen: "flatMap(f)",
      chain: "flatMap(f)",
    },
    static: { fromNullable: "Option(value)", of: "Option(value)", some: "Some(value)" },
  },
  Either: {
    instance: {
      get: "orThrow() or getOrElse(() => fallback)",
      unwrap: "orThrow() or getOrElse(() => fallback)",
      unwrapOr: "getOrElse(() => fallback)",
      andThen: "flatMap(f)",
      chain: "flatMap(f)",
      mapError: "mapLeft(f)",
      mapErr: "mapLeft(f)",
      tapError: "tapLeft(f)",
    },
  },
  Try: {
    instance: {
      get: "orThrow() or getOrElse(() => fallback)",
      getOrThrow: "orThrow()",
      unwrap: "orThrow() or getOrElse(() => fallback)",
      andThen: "flatMap(f)",
      chain: "flatMap(f)",
      mapFailure: "mapError(f)",
      tapFailure: "tapError(f)",
      catch: "recover(f) or fold(onFailure, onSuccess)",
    },
  },
  List: {
    instance: {
      append: "add(item)",
      push: "add(item), which returns a new List",
      unshift: "prepend(item), which returns a new List",
      first: "head()",
      includes: "contains(item)",
      some: "exists(predicate)",
      sort: "sorted(), or sortBy(f) to sort by a key",
    },
  },
  Map: { instance: { set: "add(Tuple.of(key, value)), which returns a new Map", delete: "remove(key)" } },
  Set: { instance: { delete: "remove(item), which returns a new Set", includes: "contains(item)" } },
  Stack: { instance: { top: "peek()" } },
  Tuple: { instance: { set: "with(index, value), which returns a new Tuple" } },
  IO: {
    instance: {
      andThen: "flatMap(f), or zipRight(next) to ignore the value",
      chain: "flatMap(f)",
      then: "map(f) or flatMap(f), or run() to get a promise",
      catch: "recover(fallback), catchAll(f), or catchTag(tag, f) for one error",
      runPromise: "run(), which gives an Either, or runOrThrow()",
    },
    static: {
      unfold: "IO.iterate(seed, step, done, { max })",
      of: "IO.succeed(value)",
      fromPromise: "IO.tryPromise({ try: () => promise, catch: toError })",
    },
  },
}
