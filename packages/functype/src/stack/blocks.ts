import { freezeInDevelopment } from "@/internal/freeze"

/** How many items a block holds. A push copies at most this many, whatever the Stack's size. */
const BLOCK = 32

/**
 * A Stack's items: the top ones, bottom first, and under them the full blocks of 32, themselves kept the
 * same way. So each level down holds 32 times as much, and a million items are four levels deep.
 *
 * Stacks share what lies below their top block, which makes push and pop cost the same at any size. Every
 * level but an empty Stack's holds 1 to 32 items, so a number of items has one shape, however it was
 * reached, and a deep comparison finds equal Stacks equal.
 */
export type Blocks<T> = {
  readonly items: readonly T[]
  readonly below: Blocks<readonly T[]> | undefined
}

/**
 * Blocks to put under others, frozen in development. The top ones aren't: a Stack copies their fields and
 * freezes itself, so freezing them too would double what building one costs.
 */
const under = <T>(stack: Blocks<T>): Blocks<T> => freezeInDevelopment(stack)

/** Any number of items, bottom first. It may keep the array, so nothing may change it afterwards. */
export const fromItems = <T>(items: readonly T[]): Blocks<T> => {
  if (items.length <= BLOCK) return { items, below: undefined }
  const full = Math.floor((items.length - 1) / BLOCK)
  const filled = Array.from({ length: full }, (_, i) => items.slice(i * BLOCK, (i + 1) * BLOCK))
  return { items: items.slice(full * BLOCK), below: under(fromItems<readonly T[]>(filled)) }
}

export const push = <T>({ items, below }: Blocks<T>, item: T): Blocks<T> =>
  items.length < BLOCK
    ? { items: [...items, item], below }
    : {
        items: [item],
        below: under(below === undefined ? { items: [items], below: undefined } : push<readonly T[]>(below, items)),
      }

/** All but the top item. */
export const pop = <T>({ items, below }: Blocks<T>): Blocks<T> => {
  const block = below?.items[below.items.length - 1]
  if (items.length > 1 || below === undefined || block === undefined) return { items: items.slice(0, -1), below }
  const rest = pop<readonly T[]>(below)
  return { items: block, below: rest.items.length === 0 ? undefined : under(rest) }
}

export const sizeOf = <T>({ items, below }: Blocks<T>): number =>
  items.length + (below === undefined ? 0 : BLOCK * sizeOf(below))

/* eslint-disable functional/immutable-data, functional/no-let -- fills the one array it creates; `flat()` takes about 15 times as long */

/** Every item, bottom first. The array may be the Stack's own, so don't change it or hand it out. */
export const itemsOf = <T>({ items, below }: Blocks<T>): readonly T[] => {
  if (below === undefined) return items
  const filled = itemsOf<readonly T[]>(below)
  const all = new Array<T>(filled.length * BLOCK + items.length)
  let at = 0
  for (const block of filled) for (let i = 0; i < block.length; i++) all[at++] = block[i]!
  for (const item of items) all[at++] = item
  return all
}

/* eslint-enable functional/immutable-data, functional/no-let */

/** Whether an item is `value`, compared as `Array.prototype.includes` does. Looks at the top items first. */
export const includes = <T>({ items, below }: Blocks<T>, value: unknown): boolean =>
  (items as readonly unknown[]).includes(value) ||
  (below !== undefined && itemsOf(below).some((block) => (block as readonly unknown[]).includes(value)))

/** Every item, bottom first, in an array of its own. */
export const copyOf = <T>(stack: Blocks<T>): T[] =>
  stack.below === undefined ? [...stack.items] : (itemsOf(stack) as T[])
