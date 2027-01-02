/**
 * A Stack keeps its items in nested blocks of 32, so push and pop cost the same at any size. These tests
 * check it against a plain array around the block edges, and that equal Stacks still compare equal.
 */
import { isDeepStrictEqual } from "node:util"

import fc from "fast-check"
import { describe, expect, it } from "vitest"

import { Stack } from "@/index"

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i)
const pushAll = (items: readonly number[]): Stack<number> =>
  items.reduce<Stack<number>>((stack, item) => stack.push(item), Stack.empty<number>())

describe("Stack blocks", () => {
  it.each([0, 1, 31, 32, 33, 63, 64, 65, 1024, 1055, 1056, 1057, 1088, 1089, 33_825])(
    "holds %s items, however it was built",
    (n) => {
      const items = range(n)
      for (const stack of [Stack(items), Stack.of(...items), pushAll(items), pushAll(range(n + 40)).map((x) => x)]) {
        const trimmed = range(stack.size - n).reduce<Stack<number>>((s) => s.pop()[0], stack)
        expect(trimmed.toArray()).toEqual(items)
        expect(trimmed.size).toBe(n)
        expect(trimmed.isEmpty).toBe(n === 0)
        expect(trimmed.peek().orUndefined()).toBe(items[n - 1])
        expect(trimmed).toEqual(Stack(items))
        expect(JSON.parse(JSON.stringify(trimmed))).toEqual({ "@functype": "Stack", _tag: "Stack", value: items })
      }
    },
  )

  it("matches an array through any run of pushes and pops", () => {
    const steps = fc.array(
      fc.oneof({ weight: 3, arbitrary: fc.integer() }, { weight: 2, arbitrary: fc.constant("pop") }),
      {
        maxLength: 300,
      },
    )
    fc.assert(
      fc.property(fc.array(fc.integer(), { maxLength: 100 }), steps, (start, run) => {
        const end = run.reduce<{ readonly stack: Stack<number>; readonly items: readonly number[] }>(
          ({ stack, items }, step) => {
            if (typeof step === "number") return { stack: stack.push(step), items: [...items, step] }
            const [rest, top] = stack.pop()
            expect(top.orUndefined()).toBe(items[items.length - 1])
            return { stack: rest, items: items.slice(0, -1) }
          },
          { stack: Stack(start), items: start },
        )
        expect(end.stack.toArray()).toEqual(end.items)
        expect(end.stack.size).toBe(end.items.length)
        expect(end.stack.fold(0, (sum, x) => sum + x)).toBe(end.items.reduce((sum, x) => sum + x, 0))
        expect(end.stack).toEqual(Stack(end.items))
      }),
    )
  })

  it("finds an item in any block, and NaN as an array's includes does", () => {
    const stack = Stack([NaN, ...range(2_000)])
    for (const item of [0, 31, 32, 1_000, 1_999, NaN]) expect(stack.contains(item)).toBe(true)
    expect(stack.contains(2_000)).toBe(false)
    expect(Stack(range(2_000)).contains(NaN)).toBe(false)
  })

  it("leaves a Stack as it was when others are pushed or popped from it", () => {
    const base = Stack(range(64))
    const [a, b, c] = [base.push(-1), base.push(-2), base.pop()[0]]
    expect(base.toArray()).toEqual(range(64))
    expect(a.toArray()).toEqual([...range(64), -1])
    expect(b.toArray()).toEqual([...range(64), -2])
    expect(c.push(-3).toArray()).toEqual([...range(63), -3])
  })

  it("matches an array while crossing where the blocks gain a level", () => {
    for (const start of [1040, 33_810]) {
      const grown = range(40).reduce<Stack<number>>((s, i) => s.push(start + i), Stack(range(start)))
      expect(grown.toArray()).toEqual(range(start + 40))
      expect(grown).toEqual(Stack(range(start + 40)))
      const shrunk = range(60).reduce<Stack<number>>((s) => s.pop()[0], grown)
      expect(shrunk.toArray()).toEqual(range(start - 20))
      expect(shrunk).toEqual(Stack(range(start - 20)))
    }
  })

  it("compares a million items without overflowing the call stack", () => {
    const items = range(1_000_000)
    expect(isDeepStrictEqual(Stack(items), Stack(items).push(1).pop()[0])).toBe(true)
    expect(isDeepStrictEqual(Stack(items), Stack([-1, ...items.slice(1)]))).toBe(false)
  })

  it("gives a new array each time, which doesn't reach the Stack", () => {
    for (const n of [3, 40]) {
      const stack = Stack(range(n))
      stack.toArray().push(-1)
      expect(stack.toArray()).toEqual(range(n))
    }
  })

  it("keeps array items whole", () => {
    const items = range(40).map((n) => [n, [n]])
    expect(Stack(items).toArray()).toEqual(items)
  })

  // Copying the whole Stack on each push took 20 s for 50,000 items.
  it("pushes and pops 100,000 items without copying the whole Stack", { timeout: 5_000 }, () => {
    const full = pushAll(range(100_000))
    expect(full.size).toBe(100_000)
    const empty = range(100_000).reduce<Stack<number>>((stack) => stack.pop()[0], full)
    expect(empty.isEmpty).toBe(true)
  })
})
