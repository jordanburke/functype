import { mergeObjects } from "@/util"

/** A plain object told apart by its `_tag`, as `IO.catchTag` and `Match` expect. */
type TaggedValue = { readonly _tag: string }

/** A single literal tag. `never` for a union of them, since a constructor builds one variant, and for `string`. */
type SingleTag<T, U = T> = string extends T ? never : T extends unknown ? ([U] extends [T] ? T : never) : never

/** The fields the caller gives. `_tag` is left out, and passing one is an error. */
type Fields<A extends TaggedValue> = A extends unknown ? Omit<A, "_tag"> & { readonly _tag?: never } : never

/** No argument when `_tag` is the only field, an optional one when every field is optional. */
type Args<A extends TaggedValue> = A extends unknown
  ? keyof A extends "_tag"
    ? []
    : Record<never, never> extends Omit<A, "_tag">
      ? [fields?: Fields<A>]
      : [fields: Fields<A>]
  : never

/** Builds the tagged value `A`, and recognizes one. Made by {@link Tagged}. */
export type TaggedConstructor<A extends TaggedValue> = {
  (...args: Args<A>): A
  /** The tag, typed as its literal: `io.catchTag(NotFound.tag, ...)`. */
  readonly tag: A["_tag"]
  /** Whether `value` carries this tag. It checks only the tag, not the other fields. */
  readonly is: (value: unknown) => value is A
}

/**
 * Makes a constructor and a type guard for a tagged value, such as a typed error, without a class.
 * Declare the type first, then give its tag.
 *
 * The values are plain objects, not `Error` instances: they have no stack, and survive JSON as they are.
 * Use them in an `Either`'s Left or an `IO`'s error, where `catchTag` tells them apart.
 *
 * @example
 * type NotFound = { readonly _tag: "NotFound"; readonly id: string }
 * const NotFound = Tagged<NotFound>("NotFound")
 *
 * const find = (id: string): IO<never, NotFound, User> => IO.fail(NotFound({ id }))
 * find("7").catchTag(NotFound.tag, (e) => IO.succeed(guest(e.id)))
 *
 * NotFound.is(value) // narrows an unknown value to NotFound
 */
export const Tagged = <A extends TaggedValue = never>(tag: SingleTag<A["_tag"]>): TaggedConstructor<A> =>
  mergeObjects((...[fields]: readonly [object?]): A => ({ ...fields, _tag: tag }) as unknown as A, {
    tag: tag as A["_tag"],
    is: (value: unknown): value is A =>
      typeof value === "object" && value !== null && (value as Partial<TaggedValue>)._tag === tag,
  })
