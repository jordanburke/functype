import type { SourceFile } from "@typescript/native/ast"

import type { ASTNode } from "../types/ast"

type NativeNode = Parameters<Parameters<SourceFile["forEachChild"]>[0]>[0]

/**
 * Where TypeScript's node starts and ends. An ESTree identifier that declares something includes its
 * annotation (`acc: string[]`), and TypeScript's is the name alone.
 */
const nativeRange = (node: ASTNode): readonly [number, number] => {
  const [start, end] = node.range as readonly [number, number]
  return node.type === "Identifier" && node.typeAnnotation
    ? [start, start + (node.name as string).length]
    : [start, end]
}

/**
 * The TypeScript node an ESTree node stands for: the innermost one with the same start and end.
 * Oxlint parses the file itself, so its nodes and TypeScript's share nothing but their positions.
 */
export const findNativeNode = (sourceFile: SourceFile, node: ASTNode): NativeNode | undefined => {
  const [start, end] = nativeRange(node)
  const within = (parent: NativeNode): NativeNode | undefined =>
    parent.forEachChild((child) => {
      // `pos` includes leading comments and whitespace, so it bounds the child without reading its text.
      if (child.pos > start || child.end < end) return undefined
      return within(child) ?? (child.end === end && child.getStart(sourceFile) === start ? child : undefined)
    })
  return within(sourceFile)
}
