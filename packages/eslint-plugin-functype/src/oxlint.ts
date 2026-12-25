import plugin from "./index"
import { loadNativeApi } from "./oxlint/native-typescript"
import { openTypedFiles, type TypedFiles } from "./oxlint/typed-files"
import { withTypes } from "./oxlint/with-types"

/**
 * This plugin for Oxlint, with its type-aware rules working. Oxlint gives JS plugins no type
 * information, so this entry gets it from TypeScript 7.1 directly.
 */
const api = await loadNativeApi(process.cwd())

const state: { typedFiles?: TypedFiles } = {}
/** Starts TypeScript on the first question about a type, so a run that asks none starts nothing. */
const typedFiles: TypedFiles = (fileName, text) =>
  (state.typedFiles ??= openTypedFiles(api, process.cwd()))(fileName, text)

export default {
  meta: { ...plugin.meta, name: "functype" },
  rules: Object.fromEntries(Object.entries(plugin.rules).map(([name, rule]) => [name, withTypes(rule, typedFiles)])),
}
