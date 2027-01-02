/** A change that existing code may need an edit for. */
export type Change = {
  /** The functype version that made the change. */
  readonly since: string
  readonly title: string
  /** What to do about it. */
  readonly fix: string
  /**
   * Finds lines worth a look, for a change that still compiles. It reads text, not types, so it finds some
   * lines that are fine. Left out when `tsc` reports the change, which is more exact than a search.
   */
  readonly search?: RegExp
}

export const GUIDE_URL = "https://functype.org/upgrading-to-2"

/** A call's first argument, unless it is a function with no parameter or one named `signal`. */
const TAKES_ARGUMENT = String.raw`(?!\s*(?:async\b\s*)?(?:\(\s*)?(?:\)|signal\b))`

/**
 * The changes since 2.0 that existing code may need an edit for, oldest first. The guide's Step 2 has some
 * rarer ones that a search wouldn't find. A CHANGELOG entry with a
 * "What needs a change" note needs one here: `test/cli/upgrade.spec.ts` counts them.
 */
export const CHANGES: ReadonlyArray<Change> = [
  {
    since: "2.0.0",
    title: "2.0 removes Task and YAML, makes defaults functions, and makes head(), tail() and the like methods",
    fix: `Run tsc and fix what it reports. ${GUIDE_URL} lists each old name with its new one.`,
  },
  {
    since: "2.0.0",
    title: "A method passed without its value throws when called",
    fix: "Wrap it: xs.filter((x) => set.has(x)), IO.sync(() => ref.get()).",
    search:
      /\b(?:filter|map|flatMap|forEach|find|some|every|exists|then|sync|tap)\(\s*[\w.]+\.(?:has|get|set|contains|add|push|map|getOrElse|orElse)\s*\)|\b(?:const|let)\s*\{(?=[^{}]*\}\s*=)[^{}]*\b(?:getOrElse|orElse|flatMap|fold)\b/,
  },
  {
    since: "2.0.0",
    title: "head, last, tail, init, headOption and lastOption are methods, so a read without () gives the function",
    fix: "Add (): list.head(). tsc misses it in a truthiness check, before ??, in a template string and in any.",
    search: /(?<!\.|\bdocument)\.(?:head|last|tail|init|headOption|lastOption)\b(?!\s*(?:\(|=(?!=)))/,
  },
  {
    since: "2.0.0",
    title: "getOrElse calls its argument, so a default that is itself a function gets called",
    fix: "To get the function back, wrap it: getOrElse(() => fn).",
    search: /\.getOrElse\(\s*[\w.]+\s*\)/,
  },
  {
    since: "2.0.0",
    title: "run() rejects, and runSync() throws, on a defect such as a throw in IO.sync or a map callback",
    fix: "Attach a rejection handler, or use runExit(), which never rejects. To keep a throw as a typed error, build the effect with IO.tryCatch or mapTry.",
    search: /\.(?:run|runSync|runCancellable)\(/,
  },
  {
    since: "2.0.0",
    title: "IO.all runs its effects at once and stops the rest at the first failure",
    fix: "Pass { concurrency: 1 } where order matters, or where later effects must not start after a failure.",
    search: /\bIO\.all\(/,
  },
  {
    since: "2.0.0",
    title: "IO.async and IO.tryPromise pass an AbortSignal as the function's first argument",
    fix: "If that parameter means something else, wrap the function: IO.async(() => load()).",
    search: new RegExp(String.raw`\bIO\.async(?:<[^<>]*>)?\(${TAKES_ARGUMENT}|\btry:${TAKES_ARGUMENT}`),
  },
  {
    since: "2.0.0",
    title: "race and timeout interrupt the effects that lose",
    fix: "Move work that must finish outside the race.",
    search: /\bIO\.race\(|(?<!\bAbortSignal)\.timeout(?:To)?\(/,
  },
  {
    since: "2.0.0",
    title: "functype values no longer hold their methods, so snapshots of them change",
    fix: "Record the snapshots again, after checking that only the methods went away.",
    search: /\.toMatch(?:Inline)?Snapshot\(/,
  },
  {
    since: "2.2.0",
    title: "Collections freeze their values only in development, so Object.isFrozen(list) is false in production",
    fix: "Drop the check, or set FUNCTYPE_FREEZE=1 where a write must throw.",
    search: /\bisFrozen\(/,
  },
  {
    since: "2.2.2",
    title: "timeoutTo returns its fallback only when the deadline passes, not for the effect's own failures",
    fix: "To replace failures too, add .recover(fallback) after it.",
    search: /\.timeoutTo\(/,
  },
  {
    since: "2.4.0",
    title: "fold and match infer each branch on its own, so a branch no longer widens the other",
    fix: "tsc reports it. Name the result type: fold<number[]>(...), fold<void>(...).",
  },
  {
    since: "2.4.0",
    title: "Match keeps literal results, so a let declared from one may reject another value",
    fix: "tsc reports it. Annotate the variable, or the first case: .caseValue<number>(1, 100).",
  },
  {
    since: "2.4.0",
    title: "run() is generic in its own IO, so io.run.bind(io) and a function generic over the IO itself don't compile",
    fix: "tsc reports it. Write () => io.run(), and take io: IO<never, E, A> as the parameter.",
  },
  {
    since: "2.5.0",
    title: "mapError, recover, fold, catchAll, tapError and retry no longer see a defect, such as a throw in IO.sync",
    fix: "Build an effect whose throw you mean to handle with IO(() => ...) or IO.tryCatch, or add .catchDefect(...).",
    search: /\bIO\.(?:sync|die|gen)\(/,
  },
  {
    since: "2.6.0",
    title: "A Content-Type you set for Http applies to object bodies, which used to go out as application/json",
    fix: 'Set "Content-Type": "application/json" on the calls that send JSON.',
    search: /\bdefaultHeaders\b|["']Content-Type["']\s*:\s*["'](?!application\/json)/i,
  },
  {
    since: "2.7.0",
    title: "IO.fromPromiseEither passes an AbortSignal as the function's first argument",
    fix: "If that parameter means something else, wrap the function: IO.fromPromiseEither(() => save()).",
    search: new RegExp(String.raw`\bfromPromiseEither(?:<[^<>]*>)?\(${TAKES_ARGUMENT}`),
  },
  {
    since: "2.8.0",
    title: "A LazyList runs its callbacks again each time it is read",
    fix: "If they have side effects or cost much, keep the result with toList(). In tests, compare list.toArray().",
    search: /\bLazyList(?:\.\w+)?(?:<[^<>]*>)?\(/,
  },
  {
    since: "2.8.0",
    title: "functype-hono's respond refuses a functype container as the whole body, and needs Hono 4.10 or later",
    fix: "tsc reports it. Unwrap it first: fold, getOrElse, orNull, or a List's toArray().",
  },
  {
    since: "2.8.0",
    title: "A bare None() is an Option<never>, so one in a place that later takes a Some needs its type",
    fix: "tsc reports it where the Some arrives. Name the type at the None(), in a seed, field, default, array, object, Ref, mock or React state: None<number>().",
  },
]
