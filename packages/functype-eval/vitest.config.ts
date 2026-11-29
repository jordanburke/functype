import { defineConfig, mergeConfig } from "vitest/config"
import baseConfig from "ts-builds/vitest"

// The type-coverage scorer's test builds a TypeScript program: 2-4 s on CI, close to Vitest's 5 s
// default. publish.yml runs it again in prepublishOnly, so a timeout there would stop a release
// partway.
export default mergeConfig(baseConfig, defineConfig({ test: { testTimeout: 30_000 } }))
