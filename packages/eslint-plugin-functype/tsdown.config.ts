import { readFileSync } from "node:fs"

import { tsdown } from "ts-builds/tsdown"
import { defineConfig } from "tsdown"

const pkg = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf-8")) as { version: string }

export default defineConfig({
  ...tsdown,
  // src/oxlint.ts awaits at the top level, which ES2022 added. Every Node this package supports has it.
  target: "es2022",
  external: [
    "eslint",
    "@typescript-eslint/eslint-plugin",
    "@typescript-eslint/parser",
    "@typescript-eslint/rule-tester",
    "prettier",
  ],
  define: {
    __VERSION__: JSON.stringify(pkg.version),
  },
})
