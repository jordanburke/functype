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

const own = (names: Readonly<Record<string, string>> | undefined, name: string): string | undefined =>
  names !== undefined && Object.hasOwn(names, name) ? names[name] : undefined

/** Names the functype method to use, when `diagnostic` is about a name another library uses for it. */
export const aliasHint = (program: ts.Program, diagnostic: ts.Diagnostic): string | undefined => {
  if (!MISSING_PROPERTY.includes(diagnostic.code) || diagnostic.file === undefined) return undefined
  const access = accessAt(diagnostic.file, diagnostic.start ?? 0)
  if (access === undefined) return undefined

  const type = program.getTypeChecker().getTypeAtLocation(access.expression)
  // `symbol` is undefined for a union without an alias, which its type doesn't say.
  const symbol: ts.Symbol | undefined = type.aliasSymbol ?? (type.symbol as ts.Symbol | undefined)
  if (symbol === undefined || !isImported(program, symbol, diagnostic.file)) return undefined
  const typeName = symbol.name
  const isStatic = typeName.endsWith(COMPANION)
  const name = isStatic ? typeName.slice(0, -COMPANION.length) : typeName
  if (!Object.hasOwn(ALIASES, name)) return undefined

  const replacement = own(isStatic ? ALIASES[name]?.static : ALIASES[name]?.instance, access.name.text)
  return replacement === undefined ? undefined : `functype's ${name} has no ${access.name.text}. Use ${replacement}.`
}
