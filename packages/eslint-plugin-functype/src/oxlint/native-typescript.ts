import { createRequire } from "node:module"
import { join } from "node:path"
import { pathToFileURL } from "node:url"

import type * as NativeTypeScript from "@typescript/native/sync"

/** TypeScript 7.1's synchronous API, the first with a checker a Node process can call. */
export type NativeApi = typeof NativeTypeScript

/** `@typescript/native` is TypeScript 7 installed beside 6; `typescript` is TypeScript 7 on its own. */
const SPECIFIERS = ["@typescript/native/sync", "typescript/sync"] as const

const resolveFrom = (base: string, specifier: string): string | undefined => {
  try {
    return createRequire(base).resolve(specifier)
  } catch {
    return undefined
  }
}

/**
 * Loads TypeScript 7.1's API: the linted project's own copy first, so lint and `tsc` agree on types,
 * then one installed next to this plugin.
 *
 * @interop Oxlint reports a plugin that fails to load only by its rejection. Going on without types would
 * turn the type-aware rules off with nothing said.
 */
export const loadNativeApi = async (cwd: string): Promise<NativeApi> => {
  const found = [join(cwd, "package.json"), import.meta.url]
    .flatMap((base) => SPECIFIERS.map((specifier) => resolveFrom(base, specifier)))
    .find((path) => path !== undefined)
  if (found === undefined) {
    throw new Error(
      "eslint-plugin-functype/oxlint needs TypeScript 7.1 or later. Install it as `typescript`, or beside " +
        "TypeScript 6 as `@typescript/native` (npm:typescript@^7.1.2).",
    )
  }
  return (await import(pathToFileURL(found).href)) as NativeApi
}
