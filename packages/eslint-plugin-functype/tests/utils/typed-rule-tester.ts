import { join } from "node:path"

import tsParser from "@typescript-eslint/parser"
import { RuleTester } from "@typescript-eslint/rule-tester"
import * as vitest from "vitest"

import { loadNativeApi } from "../../src/oxlint/native-typescript"
import { openTypedFiles } from "../../src/oxlint/typed-files"
import { withTypes } from "../../src/oxlint/with-types"
import { forPluginRules, type PluginRuleTester, ruleTester } from "./rule-tester"

RuleTester.afterAll = vitest.afterAll
RuleTester.it = vitest.it
RuleTester.itOnly = vitest.it.only
RuleTester.describe = vitest.describe

const fixtures = join(import.meta.dirname, "..", "fixtures", "typed")

const typescriptEslint = forPluginRules(
  new RuleTester({
    languageOptions: {
      parser: tsParser,
      parserOptions: {
        ecmaFeatures: { jsx: true },
        projectService: true,
        tsconfigRootDir: fixtures,
      },
    },
  }),
)

const typedFiles = openTypedFiles(await loadNativeApi(import.meta.dirname), fixtures)

/**
 * RuleTester with type information, for rules that consult the type checker. Test code is linted as
 * `tests/fixtures/typed/file.ts`, so `import … from "functype"` resolves to the workspace package.
 *
 * Every case runs twice: with typescript-eslint's type information, as under ESLint, and with TypeScript
 * 7.1's, as under Oxlint. The second parses without a project, so its types can only come from 7.1.
 */
export const typedRuleTester: PluginRuleTester = {
  run: (ruleName, rule, tests) => {
    typescriptEslint.run(ruleName, rule, tests)
    ruleTester.run(`${ruleName} (TypeScript 7.1)`, withTypes(rule, typedFiles), tests)
  },
}

export const typedFilename = join(fixtures, "file.ts")
export const typedTsxFilename = join(fixtures, "component.tsx")
