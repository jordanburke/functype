import { readFileSync } from "node:fs"

import { defineConfig, mergeConfig } from "vitest/config"
import baseConfig from "ts-builds/vitest"

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8")) as { version: string }

// Some tests lint with type information, which starts a TypeScript program: 2-4 s on CI, and
// past Vitest's 5 s default on a slow runner. publish.yml runs these again in prepublishOnly,
// so a timeout there would stop a release partway.
export default mergeConfig(
  baseConfig,
  defineConfig({ define: { __VERSION__: JSON.stringify(pkg.version) }, test: { testTimeout: 30_000 } }),
)
