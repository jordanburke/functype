import type { Project, Snapshot } from "@typescript/native/sync"

import type { ASTNode } from "../types/ast"
import type { CheckerLike, TypedServices } from "../utils/type-aware"
import { checkerFor } from "./checker"
import type { NativeApi } from "./native-typescript"
import { findNativeNode } from "./node-lookup"

/** Type information for one file, whose text is the text being linted. */
export type TypedFiles = (fileName: string, text: string) => TypedServices

type Opened = { readonly fileName: string; readonly text: string; readonly services: TypedServices }

const servicesFor = (project: Project, checker: CheckerLike, fileName: string): TypedServices => {
  const sourceFile = project.program.getSourceFile(fileName)
  return {
    program: { getTypeChecker: () => checker },
    esTreeNodeToTSNodeMap: {
      get: (node: unknown) => (sourceFile ? findNativeNode(sourceFile, node as ASTNode) : undefined),
    },
  }
}

/**
 * Opens files in TypeScript 7.1 as Oxlint reaches them. Each file gets the tsconfig that contains it,
 * found the way an editor finds it, and projects stay loaded for the files that follow.
 *
 * TypeScript reads files from disk. When the linted text differs (unsaved in an editor, or a byte-order
 * mark Oxlint has stripped), it gets the linted text instead, or positions and types would be another version's.
 */
export const openTypedFiles = ({ API }: Pick<NativeApi, "API">, cwd: string): TypedFiles => {
  const api = new API({ cwd })
  const checkers = new WeakMap<Project, CheckerLike>()
  const state: { snapshot?: Snapshot; last?: Opened } = {}

  const advance = (params: Parameters<Snapshot["update"]>[0]): Snapshot => {
    const previous = state.snapshot
    const next = previous === undefined ? api.createSnapshot(params) : previous.update(params)
    previous?.dispose()
    state.snapshot = next
    return next
  }

  const textIn = (project: Project | undefined, fileName: string): string | undefined =>
    project?.program.getSourceFile(fileName)?.text

  const projectOf = (fileName: string, text: string): Project => {
    const loaded = state.snapshot?.getDefaultProjectForFile(fileName)
    if (loaded !== undefined && textIn(loaded, fileName) === text) return loaded
    const opened = loaded ?? advance({ openFiles: [fileName] }).getDefaultProjectForFile(fileName)
    if (opened !== undefined && textIn(opened, fileName) === text) return opened
    const current = advance({
      // Without this a loaded project keeps the text it has.
      openFiles: [fileName],
      fileSystem: { kind: "layer", files: { [fileName]: text } },
      // Layers add up, so other files keep the last unsaved text linted. The rest are read from disk again.
      fileNotifications: { invalidateAll: true },
    }).getDefaultProjectForFile(fileName)
    if (current === undefined || textIn(current, fileName) !== text) {
      // Going on would report on another version's positions, or on nothing at all.
      throw new Error(`TypeScript could not open ${fileName} with the text being linted`)
    }
    return current
  }

  /** One per project, so what it has learned about a type serves every file that uses the type. */
  const checkerOf = (project: Project): CheckerLike => {
    const checker = checkers.get(project) ?? checkerFor(project)
    checkers.set(project, checker)
    return checker
  }

  return (fileName, text) => {
    const { last } = state
    if (last !== undefined && last.fileName === fileName && last.text === text) return last.services
    const project = projectOf(fileName, text)
    const services = servicesFor(project, checkerOf(project), fileName)
    state.last = { fileName, text, services }
    return services
  }
}
