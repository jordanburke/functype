import { existsSync } from "node:fs"
import { dirname, join } from "node:path"

import type { Project, Snapshot } from "@typescript/native/sync"

import type { ASTNode } from "../types/ast"
import type { CheckerLike, TypedServices } from "../utils/type-aware"
import { checkerFor } from "./checker"
import type { NativeApi } from "./native-typescript"
import { findNativeNode } from "./node-lookup"

/** Type information for one file, whose text is the text being linted. `undefined` when TypeScript can't give any. */
export type TypedFiles = (fileName: string, text: string) => TypedServices | undefined

type Opened = { readonly fileName: string; readonly text: string; readonly services: TypedServices | undefined }

/** What TypeScript opens. It refuses a `.vue` or `.astro` file, whose script Oxlint lints on its own. */
const TYPESCRIPT_OPENS = /\.[cm]?[jt]sx?$/

const servicesFor = (project: Project, checker: CheckerLike, fileName: string): TypedServices => {
  const sourceFile = project.program.getSourceFile(fileName)
  return {
    program: { getTypeChecker: () => checker },
    esTreeNodeToTSNodeMap: {
      get: (node: unknown) => (sourceFile ? findNativeNode(sourceFile, node as ASTNode) : undefined),
    },
  }
}

const nearestConfigDirectory = (directory: string): string | undefined => {
  if (existsSync(join(directory, "tsconfig.json"))) return directory
  const parent = dirname(directory)
  return parent === directory ? undefined : nearestConfigDirectory(parent)
}

type Session = { readonly typesFor: (fileName: string, text: string) => TypedServices; readonly close: () => void }

/** One TypeScript process, with the projects it has loaded. */
const startSession = ({ API }: Pick<NativeApi, "API">, cwd: string): Session => {
  const api = new API({ cwd })
  const checkers = new WeakMap<Project, CheckerLike>()
  const openedFiles = new Set<string>()
  const state: { snapshot?: Snapshot } = {}

  const advance = (params: Parameters<Snapshot["update"]>[0]): Snapshot => {
    const previous = state.snapshot
    const next = previous === undefined ? api.createSnapshot(params) : previous.update(params)
    previous?.dispose()
    state.snapshot = next
    return next
  }

  const textIn = (project: Project | undefined, fileName: string): string | undefined =>
    project?.program.getSourceFile(fileName)?.text

  /**
   * The project already holding this file, if it's the file's own. Another package's project can hold it too, by
   * importing it, and would check it with the wrong options. Opening the file finds the right one, but makes
   * TypeScript's answers so far unusable, so it's done only when needed.
   */
  const loadedProjectOf = (fileName: string): Project | undefined => {
    const loaded = state.snapshot?.getDefaultProjectForFile(fileName)
    if (loaded === undefined || openedFiles.has(fileName)) return loaded
    const nearest = nearestConfigDirectory(dirname(fileName))?.replaceAll("\\", "/")
    const config = loaded.configFileName
    return nearest === (config === undefined ? undefined : dirname(config)) ? loaded : undefined
  }

  const projectOf = (fileName: string, text: string): Project => {
    const opened = loadedProjectOf(fileName) ?? advance({ openFiles: [fileName] }).getDefaultProjectForFile(fileName)
    openedFiles.add(fileName)
    if (opened !== undefined && textIn(opened, fileName) === text) return opened
    const current = advance({
      // Without this a loaded project keeps the text it has.
      openFiles: [fileName],
      fileSystem: { kind: "layer", files: { [fileName]: text } },
      // Layers add up, so other files keep the last unsaved text linted. The rest are read from disk again.
      fileNotifications: { invalidateAll: true },
    }).getDefaultProjectForFile(fileName)
    if (current === undefined || textIn(current, fileName) !== text) {
      // Going on would report on another version's positions.
      throw new Error("it could not be opened with the text being linted")
    }
    return current
  }

  /** One per project, so what it has learned about a type serves every file that uses the type. */
  const checkerOf = (project: Project): CheckerLike => {
    const checker = checkers.get(project) ?? checkerFor(project)
    checkers.set(project, checker)
    return checker
  }

  return {
    typesFor: (fileName, text) => {
      const project = projectOf(fileName, text)
      return servicesFor(project, checkerOf(project), fileName)
    },
    close: () => api.close(),
  }
}

/**
 * Opens files in TypeScript 7.1 as Oxlint reaches them. Each file gets the tsconfig that contains it,
 * found the way an editor finds it, and projects stay loaded for the files that follow.
 *
 * TypeScript reads files from disk. When the linted text differs (unsaved in an editor, or a byte-order
 * mark Oxlint has stripped), it gets the linted text instead, or positions and types would be another version's.
 *
 * @interop TypeScript's process can die while opening a file: 7.1.2 does for one that no project includes, under a
 * tsconfig with `"files": []`. An error here would lose every rule's findings for that file and all after it, so
 * the file goes without types, `warn` says so, and the next file gets a new process.
 */
export const openTypedFiles = (
  native: Pick<NativeApi, "API">,
  cwd: string,
  warn: (message: string) => void = console.error,
): TypedFiles => {
  const state: { session?: Session; last?: Opened } = {}

  const endSession = (): void => {
    try {
      state.session?.close()
    } catch {
      // The process is already gone.
    }
    state.session = undefined
  }

  const attempt = (fileName: string, text: string): TypedServices | Error => {
    try {
      state.session ??= startSession(native, cwd)
      return state.session.typesFor(fileName, text)
    } catch (error) {
      endSession()
      return error instanceof Error ? error : new Error(String(error))
    }
  }

  const typesFor = (fileName: string, text: string): TypedServices | undefined => {
    if (!TYPESCRIPT_OPENS.test(fileName)) return undefined
    const hadSession = state.session !== undefined
    const first = attempt(fileName, text)
    // The process may have died on an earlier file, which says nothing about this one.
    const result = first instanceof Error && hadSession ? attempt(fileName, text) : first
    if (!(result instanceof Error)) return result
    warn(`eslint-plugin-functype: no type information for ${fileName}, so type-aware rules skip it: ${result.message}`)
    return undefined
  }

  return (fileName, text) => {
    const { last } = state
    if (last !== undefined && last.fileName === fileName && last.text === text) return last.services
    const services = typesFor(fileName, text)
    state.last = { fileName, text, services }
    return services
  }
}
