import type { Checker, NodeHandle, Project, Signature, Symbol as NativeSymbol, Type } from "@typescript/native/sync"

import type { CheckerLike, TypeLike } from "../utils/type-aware"

type NativeNode = Parameters<Checker["getContextualType"]>[0]

/** `SignatureKind.Call`, inlined so this module loads no TypeScript at run time. */
const CALL_SIGNATURE = 0

/**
 * Remembers `answer` per object. Every question to TypeScript is a round trip to another process, and rules ask
 * the same ones of the same types over and over. An answer holds for as long as its project does.
 */
const remembered = <K extends object, V>(answer: (key: K) => V): ((key: K) => V) => {
  const known = new WeakMap<K, { readonly value: V }>()
  return (key) => {
    const hit = known.get(key)
    if (hit !== undefined) return hit.value
    const value = answer(key)
    known.set(key, { value })
    return value
  }
}

const isUnionOrIntersection = (type: Type): boolean => type.isUnionType() || type.isIntersectionType()

/**
 * Presents a TypeScript 7.1 project's checker with the shape the rules read, which is TypeScript 6's.
 * 7.1 answers most of the same questions, but through methods (`type.getSymbol()`) where 6 has plain
 * properties (`type.symbol`), and it gives declarations as handles rather than nodes.
 *
 * Each 7.1 type has one counterpart, so the rules can compare types with `===`.
 */
export const checkerFor = (project: Project): CheckerLike => {
  const native = project.checker
  const natives = new WeakMap<object, Type | NativeSymbol | Signature>()

  const pair = <T extends object>(counterpart: T, original: Type | NativeSymbol | Signature): T => {
    natives.set(counterpart, original)
    return counterpart
  }
  const typeOf = (type: TypeLike): Type => natives.get(type) as Type

  const declaration = (handle: NodeHandle) => ({
    get parameters() {
      const { parameters } = (handle.resolve(project) ?? {}) as { readonly parameters?: Iterable<unknown> }
      return parameters === undefined ? undefined : Array.from(parameters)
    },
    getSourceFile: () => ({ fileName: handle.path as string }),
  })

  const symbol = (original: NativeSymbol | undefined) =>
    original === undefined
      ? undefined
      : pair({ name: original.name, getDeclarations: () => original.declarations.map(declaration) }, original)

  const optional = (original: Type | undefined): TypeLike | undefined =>
    original === undefined ? undefined : type(original)

  const targetOf = (original: Type): unknown => {
    if (!original.isTypeReference()) return undefined
    // A tuple's `readonly` is read off its target, which is a plain description, not a type to look up.
    return original.isTupleType() ? { readonly: original.getTarget().readonly } : type(original.getTarget())
  }

  const type: (original: Type) => TypeLike = remembered((original) =>
    pair(
      {
        flags: original.flags,
        value: (original as { readonly value?: unknown }).value,
        get types() {
          return original.isUnionType() || original.isIntersectionType() ? original.getTypes().map(type) : undefined
        },
        get symbol() {
          return symbol(original.getSymbol())
        },
        get aliasSymbol() {
          return symbol(original.getAliasSymbol())
        },
        get target() {
          return targetOf(original)
        },
        getSymbol: () => symbol(original.getSymbol()),
        getCallSignatures: () => native.getSignaturesOfType(original, CALL_SIGNATURE),
        isUnionOrIntersection: () => isUnionOrIntersection(original),
        isTypeParameter: () => original.isTypeParameter(),
      },
      original,
    ),
  )

  const properties = remembered((_: TypeLike) => new Map<string, unknown>())
  const property = (of: TypeLike, name: string): unknown => {
    const known = properties(of)
    if (!known.has(name)) known.set(name, symbol(native.getPropertyOfType(typeOf(of), name)))
    return known.get(name)
  }

  return {
    getTypeAtLocation: remembered((node: NativeNode) =>
      type(native.getTypeAtLocation(node)),
    ) as CheckerLike["getTypeAtLocation"],
    getNonNullableType: remembered((of) => type(native.getNonNullableType(typeOf(of)))),
    getApparentType: remembered((of) => type(typeOf(of).getApparentType())),
    getAwaitedType: remembered((of) => optional(native.getAwaitedType(typeOf(of)))),
    getContextualType: (node) => optional(native.getContextualType(node as NativeNode)),
    getPropertyOfType: property,
    getPropertiesOfType: remembered((of) =>
      native.getPropertiesOfType(typeOf(of)).flatMap((member) => symbol(member) ?? []),
    ),
    getTypeOfSymbolAtLocation: (of, node) =>
      type(native.getTypeOfSymbolAtLocation(natives.get(of as object) as NativeSymbol, node as NativeNode)),
    getTypeArguments: (of) => {
      const original = typeOf(of)
      return original.isTypeReference() ? native.getTypeArguments(original).map(type) : []
    },
    // The rules only ask for the string index signature (`IndexKind.String`, 0).
    getIndexInfoOfType: (of) => {
      const value = typeOf(of).getStringIndexType()
      return value === undefined ? undefined : { type: type(value) }
    },
    getResolvedSignature: (node) => {
      const original = native.getResolvedSignature(node as NativeNode)
      if (original === undefined) return undefined
      return pair(
        {
          parameters: original.getParameters().map(symbol),
          getDeclaration: () =>
            original.declaration?.resolve(project) as { readonly parameters?: ReadonlyArray<unknown> } | undefined,
        },
        original,
      )
    },
    getReturnTypeOfSignature: (signature) => type((natives.get(signature as object) as Signature).getReturnType()),
    isArrayLikeType: remembered((of) => native.isArrayLikeType(typeOf(of))),
    isTupleType: (of) => typeOf(of).isTupleType(),
    isTypeAssignableTo: (source, target) => native.isTypeAssignableTo(typeOf(source), typeOf(target)),
  }
}
