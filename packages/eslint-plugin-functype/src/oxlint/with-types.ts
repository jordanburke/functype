import type { Rule } from "eslint"

import type { TypedFiles } from "./typed-files"

/**
 * `target`, with some properties answered by `overrides`. A `Proxy` over an empty object, because Oxlint
 * freezes its context and source code, and a proxy over a frozen object may not change what it answers.
 */
const overriding = <T extends object>(target: () => T, overrides: Readonly<Record<string, () => unknown>>): T =>
  new Proxy({} as T, {
    get: (_, key) => {
      if (typeof key === "string" && Object.hasOwn(overrides, key)) return overrides[key]!()
      const original = target()
      const value: unknown = Reflect.get(original, key, original)
      return typeof value === "function" ? value.bind(original) : value
    },
    has: (_, key) => key in target(),
  })

/**
 * The same rule, with type information where a type-aware rule looks for it: `sourceCode.parserServices`,
 * which typescript-eslint fills in under ESLint and Oxlint leaves empty. TypeScript is asked only when the
 * rule reads it, so a rule that needs no types costs nothing extra.
 */
export const withTypes = (rule: Rule.RuleModule, typedFiles: TypedFiles): Rule.RuleModule => ({
  ...rule,
  create: (context) => {
    const sourceCode = overriding(() => context.sourceCode, {
      parserServices: () => typedFiles(context.filename, context.sourceCode.text) ?? context.sourceCode.parserServices,
    })
    return rule.create(overriding(() => context, { sourceCode: () => sourceCode }))
  },
})
