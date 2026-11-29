import { defineConfig, mergeConfig } from "vitest/config"
import baseConfig from "ts-builds/vitest"

// validate_code type-checks and lints a snippet, which starts a TypeScript program: 3-4 s on CI,
// and past Vitest's 5 s default on a slow runner. publish.yml runs these again in prepublishOnly,
// so a timeout there would stop a release partway.
export default mergeConfig(baseConfig, defineConfig({ test: { testTimeout: 30_000 } }))
