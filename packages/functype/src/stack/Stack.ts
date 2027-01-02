import { Companion } from "@/companion/Companion"
import type { Foldable } from "@/foldable/Foldable"
import { base64ToUtf8 } from "@/internal/base64"
import { type A, define, type Mutable } from "@/internal/define"
import { freezeInDevelopment } from "@/internal/freeze"
import type { Sibling } from "@/internal/sibling"
import { List } from "@/list/List"
import type { Matchable } from "@/matchable"
import { Option } from "@/option/Option"
import type { Pipe } from "@/pipe"
import type { Serializable } from "@/serializable/Serializable"
import { createSerializer, expectMarker, type ParsedEnvelope } from "@/serialization"
import type { Traversable } from "@/traversable/Traversable"
import { reduceRightWiden, reduceWiden, type Widen } from "@/typeclass"
import type { Type } from "@/types"
import type { Valuable } from "@/valuable/Valuable"

/**
 * Stack data structure - Last In, First Out (LIFO)
 * Implements the Traversable interface for working with ordered collections
 */
// Note: Stack is structurally covariant in A (all methods use A in covariance-safe
// positions), but TS variance annotations can't be applied to intersection type
// aliases. Subtyping still works via structural checks.
export type Stack<A extends Type> = {
  readonly [Symbol.toStringTag]: string
  /**
   * Push a value onto the top of the stack. The value may be a wider type;
   * the result widens to `Stack<A | B>` (Scala: `:+[B >: A]`).
   * @param value - The value to push
   * @returns A new Stack with the value added
   */
  push<B extends Type>(value: B): Stack<A | B>

  /**
   * Remove and return the top value from the stack
   * @returns A tuple containing the new Stack and the value
   */
  pop(): [Stack<A>, Option<A>]

  /**
   * Return the top value without removing it
   * @returns The top value wrapped in an Option
   */
  peek(): Option<A>

  /**
   * Transforms each element in the stack using the provided function
   * @param f - The mapping function
   * @returns A new Stack with transformed elements
   */
  map<B extends Type>(f: (a: A) => B): Stack<B>

  /**
   * Maps each element to a Stack and flattens the result
   * @param f - The mapping function returning a Stack
   * @returns A new flattened Stack
   */
  flatMap<B extends Type>(f: (a: A) => Stack<B>): Stack<B>

  /**
   * Applies a Stack of functions to this Stack
   * @param ff - Stack of functions to apply
   * @returns A new Stack with applied functions
   */
  ap<B extends Type>(ff: Stack<(value: A) => B>): Stack<B>

  /**
   * Maps each element to an async Stack and flattens the result
   * @param f - The async mapping function returning a Stack
   * @returns A promise of the new flattened Stack
   */
  flatMapAsync<B extends Type>(f: (value: A) => PromiseLike<Stack<B>>): PromiseLike<Stack<B>>

  /**
   * Convert the stack to a List
   * @returns A List containing all elements
   */
  toList(): List<A>

  /**
   * Convert the stack to an array
   * @returns An array of all elements
   */
  toArray(): A[]

  /**
   * Returns a string representation of the stack
   * @returns A string representation
   */
  toString(): string

  /**
   * Left-associative fold over all elements using an initial value and combining function.
   */
  fold<B>(initial: B, fn: (acc: B, a: A) => B): B

  /**
   * Pattern matches over the Stack, applying a handler function based on whether it's empty
   * @param patterns - Object with handler functions for Empty and NonEmpty variants
   * @returns The result of applying the matching handler function
   */
  match<R, S = R>(patterns: { Empty: () => R | Sibling<S>; NonEmpty: (values: A[]) => S | Sibling<R> }): R | S
} & Traversable<A> &
  Valuable<"Stack", A[]> &
  Serializable<A> &
  Pipe<A[]> &
  Foldable<A> &
  Matchable<A[], "Empty" | "NonEmpty">

/** How many items a Stack keeps in one array. A push copies at most this many, whatever the Stack's size. */
const BLOCK = 32

/** A full block of items under the top ones, bottom first. Nothing changes it once built. */
type Block<A extends Type> = {
  readonly items: readonly A[]
  readonly below: Block<A> | undefined
  /** How many items this block and those below it hold */
  readonly size: number
}

/**
 * A Stack's own data: its tag, its top items, bottom first, and the full blocks below them. A Stack of up
 * to {@link BLOCK} items holds them all in `value`.
 *
 * Blocks make push and pop cost the same at any size, because Stacks share what lies below. Only the top
 * one is ever part full, so Stacks with the same items have the same blocks, and a deep comparison finds
 * them equal. It recurses once per block: with one item per block, a large Stack would overflow it.
 * @internal
 */
type StackOf<A extends Type> = Stack<A> & {
  readonly value: readonly A[]
  readonly below: Block<A> | undefined
}

/* eslint-disable functional/immutable-data, functional/no-let -- these build fresh arrays and walk the blocks in a loop, since recursion would overflow on a large Stack; wrap fills in the Stack it just created */

/** Every item, bottom first. The array may be the Stack's own, so don't change it or hand it out. */
const itemsOf = <A extends Type>({ value, below }: StackOf<A>): readonly A[] => {
  if (below === undefined) return value
  const blocks: Array<readonly A[]> = [value]
  for (let block: Block<A> | undefined = below; block !== undefined; block = block.below) blocks.push(block.items)
  return blocks.reverse().flat() as A[]
}

/** Every Stack shares these methods (#276 §14). `itemsOf(this)` is its items, bottom first. */
const StackProto = define<StackOf<A>, "_tag" | "value" | "below">()("Stack", {
  [Symbol.toStringTag]: "Stack",

  get size() {
    return this.value.length + (this.below?.size ?? 0)
  },

  get isEmpty() {
    return this.value.length === 0
  },

  contains(value) {
    return (itemsOf(this) as readonly unknown[]).includes(value)
  },

  reduce<B = A>(op: (b: Widen<A, B>, a: Widen<A, B>) => Widen<A, B>): Widen<A, B> {
    if (this.value.length === 0) {
      throw new Error("Cannot reduce an empty stack")
    }
    return reduceWiden<A, Widen<A, B>>(itemsOf(this), op)
  },

  reduceRight<B = A>(op: (b: Widen<A, B>, a: Widen<A, B>) => Widen<A, B>): Widen<A, B> {
    if (this.value.length === 0) {
      throw new Error("Cannot reduce an empty stack")
    }
    return reduceRightWiden<A, Widen<A, B>>(itemsOf(this), op)
  },

  push<B extends Type>(item: B): Stack<A | B> {
    const { value, below } = this
    return value.length < BLOCK
      ? wrap<A | B>([...value, item], below)
      : wrap<A | B>([item], { items: value, below, size: this.size })
  },

  pop(): [Stack<A>, Option<A>] {
    const { value, below } = this
    if (value.length === 0) {
      return [this, Option<A>(null)]
    }
    const rest =
      value.length === 1 && below !== undefined ? wrap(below.items, below.below) : wrap(value.slice(0, -1), below)
    return [rest, Option<A>(value[value.length - 1])]
  },

  peek() {
    return Option<A>(this.value[this.value.length - 1])
  },

  map<B extends Type>(f: (a: A) => B): Stack<B> {
    return fromItems(itemsOf(this).map(f))
  },

  flatMap<B extends Type>(f: (a: A) => Stack<B>): Stack<B> {
    // Bottom to top, so each result's items keep their order
    return fromItems(itemsOf(this).flatMap((a) => f(a).toArray()))
  },

  ap<B extends Type>(ff: Stack<(value: A) => B>): Stack<B> {
    const fs = ff.toArray()
    return fromItems(itemsOf(this).flatMap((a) => fs.map((f) => f(a))))
  },

  async flatMapAsync<B extends Type>(f: (value: A) => PromiseLike<Stack<B>>): Promise<Stack<B>> {
    const results = await Promise.all(itemsOf(this).map(async (a) => await f(a)))
    return fromItems(results.flatMap((stack) => stack.toArray()))
  },

  toList() {
    return List<A>(itemsOf(this))
  },

  toArray() {
    return [...itemsOf(this)]
  },

  toString() {
    return `Stack(${itemsOf(this).join(", ")})`
  },

  fold<B>(initial: B, fn: (acc: B, a: A) => B): B {
    return itemsOf(this).reduce(fn, initial)
  },

  foldLeft<B>(z: B) {
    return (op: (b: B, a: A) => B): B => itemsOf(this).reduce(op, z)
  },

  foldRight<B>(z: B) {
    return (op: (a: A, b: B) => B): B => itemsOf(this).reduceRight((acc, value) => op(value, acc), z)
  },

  match<R, S = R>(patterns: { Empty: () => R | Sibling<S>; NonEmpty: (values: A[]) => S | Sibling<R> }): R | S {
    return this.value.length === 0 ? patterns.Empty() : patterns.NonEmpty([...itemsOf(this)])
  },

  toValue() {
    return { _tag: "Stack" as const, value: [...itemsOf(this)] }
  },

  toJSON() {
    return { "@functype": "Stack" as const, _tag: "Stack" as const, value: [...itemsOf(this)] }
  },

  pipe<U>(f: (value: A[]) => U): U {
    return f([...itemsOf(this)])
  },

  serialize() {
    return createSerializer("Stack", itemsOf(this))
  },
})

/**
 * Builds a Stack from its top items, an array it now owns, and the blocks below them. Frozen only in development (`NODE_ENV=development` or `FUNCTYPE_FREEZE=1`; see `internal/freeze.ts`): in production the types mark its fields read-only, eslint-plugin-functype's no-container-mutation reports a write through a cast, and freezing was most of what building one cost.
 */
const wrap = <A extends Type>(value: readonly A[], below?: Block<A>): Stack<A> => {
  // The one cast: a prototype checked at the opaque A works for every A.
  const stack = Object.create(StackProto) as Mutable<StackOf<A>>
  stack._tag = "Stack"
  stack.value = value
  stack.below = below
  return freezeInDevelopment(stack)
}

/** Builds a Stack from any number of items, bottom first. It may keep the array, so nothing may change it afterwards. */
const fromItems = <A extends Type>(items: readonly A[]): Stack<A> => {
  if (items.length <= BLOCK) return wrap(items)
  const top = Math.floor((items.length - 1) / BLOCK) * BLOCK
  let below: Block<A> | undefined = undefined
  for (let end = BLOCK; end <= top; end += BLOCK) below = { items: items.slice(end - BLOCK, end), below, size: end }
  return wrap(items.slice(top), below)
}

/* eslint-enable functional/immutable-data, functional/no-let */

/** Copies `values`, so a later change to the caller's array can't reach the Stack. */
const StackConstructor = <A extends Type>(values: readonly A[] = []): Stack<A> => fromItems([...values])

/** Rebuilds a Stack from a parsed envelope. */
const stackFromEnvelope = <A>(parsed: ParsedEnvelope, method: string): Stack<A> => {
  expectMarker(parsed, "Stack", method)
  return Stack<A>((parsed.value ?? []) as A[])
}

const StackCompanion = {
  /**
   * Creates an empty stack
   * @returns An empty Stack instance
   */
  empty: <A extends Type>(): Stack<A> => wrap<A>([]),

  /**
   * Creates a Stack from values, like `Stack([...values])`
   * @example
   * Stack.of(1, 2, 3) // same as Stack([1, 2, 3])
   * @param values - The values to create the stack with
   * @returns A Stack holding the values
   */
  of: <A extends Type>(...values: A[]): Stack<A> => fromItems<A>(values),

  /**
   * Creates a Stack from JSON string
   * @param json - The JSON string
   * @returns Stack instance
   */
  fromJSON: <A>(json: string): Stack<A> => stackFromEnvelope<A>(JSON.parse(json) as ParsedEnvelope, "fromJSON"),

  /**
   * Creates a Stack from binary string
   * @param binary - The binary string
   * @returns Stack instance
   */
  fromBinary: <A>(binary: string): Stack<A> => {
    const json = base64ToUtf8(binary)
    return StackCompanion.fromJSON<A>(json)
  },
}

// The statics under a second name: the .d.ts then declares no value called StackCompanion beside the interface
const StackStatics = StackCompanion

export const Stack: StackCompanion = Companion(StackConstructor, StackStatics)

/** The type of `Stack`: its constructor and its statics, named so that errors and hovers print `StackCompanion`. */
export interface StackCompanion extends StackConstructorType, StackStaticsType {}
type StackConstructorType = typeof StackConstructor
type StackStaticsType = typeof StackStatics
