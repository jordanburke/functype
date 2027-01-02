import ts from "typescript"

import { ALIASES } from "../docs/data"

/** TypeScript's "Property 'x' does not exist on type 'T'", without and with its own suggestion. */
const MISSING_PROPERTY: readonly number[] = [2339, 2551]

const COMPANION = "Companion"

/** The property access whose name starts at `position`. */
const accessAt = (node: ts.Node, position: number): ts.PropertyAccessExpression | undefined =>
  ts.isPropertyAccessExpression(node) && node.name.getStart() === position
    ? node
    : ts.forEachChild(node, (child) =>
        child.pos <= position && position < child.end ? accessAt(child, position) : undefined,
      )

/** False for a native type, such as the built-in `Set`, and for a type the snippet declares itself. */
const isImported = (program: ts.Program, symbol: ts.Symbol, snippet: ts.SourceFile): boolean =>
  (symbol.declarations ?? []).every((declaration) => {
    const file = declaration.getSourceFile()
    return file !== snippet && !program.isSourceFileDefaultLibrary(file)
  })

/** The variants a check such as `isRight()` narrows to, and the type each belongs to. */
const VARIANTS: Readonly<Record<string, string>> = {
  SomeOf: "Option",
  NoneOf: "Option",
  LeftOf: "Either",
  RightOf: "Either",
  SuccessOf: "Try",
  FailureOf: "Try",
}

/** The functype type `expression` has, by name. `undefined` when it has none, or a union of several. */
const functypeName = (program: ts.Program, expression: ts.Expression, snippet: ts.SourceFile): string | undefined => {
  const checker = program.getTypeChecker()
  const nameOf = (type: ts.Type): string | undefined => {
    const alias = type.aliasSymbol
    if (alias !== undefined && isImported(program, alias, snippet)) return VARIANTS[alias.name] ?? alias.name
    // No alias, or the snippet's own, such as `type Result<T> = Either<Error, T>`: ask the variants.
    if (type.isUnion()) {
      const names = new globalThis.Set(type.types.map(nameOf))
      return names.size === 1 ? [...names][0] : undefined
    }
    // Typed as always there, but some types have none.
    const symbol = type.symbol as ts.Symbol | undefined
    return symbol !== undefined && isImported(program, symbol, snippet)
      ? (VARIANTS[symbol.name] ?? symbol.name)
      : undefined
  }
  return nameOf(checker.getNonNullableType(checker.getTypeAtLocation(expression)))
}

const own = (names: Readonly<Record<string, string>> | undefined, name: string): string | undefined =>
  names !== undefined && Object.hasOwn(names, name) ? names[name] : undefined

/** Names the functype method to use, when `diagnostic` is about a name another library uses for it. */
export const aliasHint = (program: ts.Program, diagnostic: ts.Diagnostic): string | undefined => {
  if (!MISSING_PROPERTY.includes(diagnostic.code) || diagnostic.file === undefined) return undefined
  const access = accessAt(diagnostic.file, diagnostic.start ?? 0)
  if (access === undefined) return undefined

  const typeName = functypeName(program, access.expression, diagnostic.file)
  if (typeName === undefined) return undefined
  const isStatic = typeName.endsWith(COMPANION)
  const name = isStatic ? typeName.slice(0, -COMPANION.length) : typeName
  if (!Object.hasOwn(ALIASES, name)) return undefined

  const replacement = own(isStatic ? ALIASES[name]?.static : ALIASES[name]?.instance, access.name.text)
  return replacement === undefined ? undefined : `functype's ${name} has no ${access.name.text}. Use ${replacement}.`
}
