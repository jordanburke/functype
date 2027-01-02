/**
 * Core validation function — type-checks functype code snippets using the TypeScript Compiler API.
 */

import ts from "typescript"

import { compilerOptions, createCompilerHost, VIRTUAL_FILENAME } from "./compiler-host"
import { aliasHint } from "./hint"
import { lintCode } from "./lint"
import type { LintDiagnostic, ValidateOptions, ValidationDiagnostic, ValidationResult } from "./types"

const DEFAULT_IMPORTS = `import { Option, Some, None, Either, Right, Left, Try, List, Set, Map, Lazy, LazyList, IO, Cond, Match, Brand, ValidatedBrand, Tuple, Stack, Identity, Ref, TracedOption, invariant, type Wire, type Tracer, type TraceEvent } from "functype"\n`

const hasFunctypeImport = (code: string): boolean => /from\s+["']functype(?:\/[^"']*)?["']/.test(code)

export const validateCode = (code: string, options: ValidateOptions = {}): ValidationResult => {
  const autoImport = options.autoImport ?? true
  const shouldPrepend = autoImport && !hasFunctypeImport(code)
  const importLineCount = shouldPrepend ? 1 : 0
  const fullCode = shouldPrepend ? DEFAULT_IMPORTS + code : code

  const host = createCompilerHost(fullCode)
  const program = ts.createProgram([VIRTUAL_FILENAME], compilerOptions, host)
  const allDiagnostics = ts.getPreEmitDiagnostics(program)

  const fileDiagnostics = allDiagnostics.filter((d) => d.file?.fileName === VIRTUAL_FILENAME)

  const rawDiagnostics = fileDiagnostics.map((d) => {
    const hint = aliasHint(program, d)
    const { line, character } = d.file!.getLineAndCharacterOfPosition(d.start ?? 0)
    return {
      originalLine: line,
      line: line - importLineCount + 1,
      column: character + 1,
      message: ts.flattenDiagnosticMessageText(d.messageText, "\n"),
      code: d.code,
      severity: (d.category === ts.DiagnosticCategory.Error ? "error" : "warning") as "error" | "warning",
      ...(hint === undefined ? {} : { hint }),
    }
  })

  // Filter out diagnostics from the prepended import line(s) and map to final type
  const userDiagnostics: ValidationDiagnostic[] = rawDiagnostics
    .filter((d) => !shouldPrepend || d.originalLine >= importLineCount)
    .map(({ originalLine: _, ...rest }) => rest)

  const typeErrors = userDiagnostics.filter((d) => d.severity === "error").length
  // Lint only code that type-checks: the type-aware rules read types an erroring snippet may lack.
  const lint: LintDiagnostic[] | undefined =
    (options.lint ?? true) && typeErrors === 0
      ? lintCode(fullCode, VIRTUAL_FILENAME, program)
          // Drop findings on the prepended import line; a line-0 message is a config problem, kept.
          .filter((d) => d.line === 0 || d.line > importLineCount)
          .map((d) => (d.line === 0 ? d : { ...d, line: d.line - importLineCount }))
      : undefined
  const lintErrors = lint?.filter((d) => d.severity === "error").length ?? 0

  return {
    success: typeErrors === 0 && lintErrors === 0,
    diagnostics: userDiagnostics,
    ...(lint === undefined ? {} : { lint }),
    importsPrepended: shouldPrepend,
  }
}
