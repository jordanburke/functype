import type { Rule } from "eslint"

import type { ASTNode } from "../types/ast"
import { INTEROP_TAG, isInsideTaggedDeclaration } from "../utils/boundary-tags"
import { isCheckedValue } from "../utils/checked-value"
import { isTestFile } from "../utils/test-file"
import { isExtractableByType } from "../utils/type-aware"

const DEFAULT_UNSAFE_METHODS: readonly string[] = ["orThrow", "expect", "get", "getOrThrow", "unwrap"]

const rule: Rule.RuleModule = {
  meta: {
    type: "problem",
    docs: {
      description: "Avoid unsafe extractor calls on Option, Either, and other Extractable types",
      recommended: true,
    },
    hasSuggestions: true,
    schema: [
      {
        type: "object",
        properties: {
          allowInTests: {
            type: "boolean",
            default: true,
          },
          allowInteropMarker: {
            type: "boolean",
            default: true,
          },
          unsafeMethods: {
            type: "array",
            items: { type: "string" },
            default: [...DEFAULT_UNSAFE_METHODS],
          },
        },
        additionalProperties: false,
      },
    ],
    messages: {
      noUnsafeGet:
        "Avoid unsafe .{{method}}() call: it throws a generic error. Use .fold(), .map(), or .getOrElse(() => default) instead. If a host needs the throw, name the error: .orThrow((e) => new MyError(e))",
      suggestGetOrElse: "Replace with .getOrElse(() => default) for a value fallback",
      suggestFold: "Replace with .fold(onNone, onSome) for branch handling",
    },
  },

  create(context) {
    const options = context.options[0] || {}
    const allowInTests = options.allowInTests !== false
    const unsafeMethods: readonly string[] = options.unsafeMethods || DEFAULT_UNSAFE_METHODS
    // `@interop <reason>` on an enclosing declaration marks a host-contract boundary, as in prefer-either.
    const allowInteropMarker = options.allowInteropMarker !== false

    /**
     * `.orThrow(error)` / `.orThrow((e) => error)`: the caller chose the error. That is the documented way
     * to throw for a host that needs it, not an unsafe extraction; `prefer-either` and the README's
     * decision table both treat it that way. Only a bare `.orThrow()` throws a generic error.
     */
    const isChosenErrorThrow = (methodName: string, node: ASTNode): boolean =>
      methodName === "orThrow" && node.arguments.length > 0

    const inTestFile = isTestFile(context.filename)

    function isMonadicType(node: ASTNode): boolean {
      // This is a simplified check - in a real implementation, you'd want
      // more sophisticated type checking using TypeScript's type checker
      if (!node) return false

      const sourceCode = context.sourceCode

      // Check for common patterns that indicate monadic types
      const text = sourceCode.getText(node)

      // Direct type checks - constructors or type names
      if (/\b(Option|Either|Maybe|Result|Some|None|Left|Right)\b/.test(text)) {
        return true
      }

      // Method chains that suggest monadic operations
      if (/\.(map|flatMap|filter|fold)\s*\(/.test(text)) {
        return true
      }

      // Variable names that suggest monadic types (case insensitive)
      if (/\b(option|either|maybe|result|some|none|left|right)\w*\b/i.test(text)) {
        return true
      }

      // Check the specific node type and name
      if (node.type === "Identifier") {
        const varName = node.name.toLowerCase()
        if (/(option|either|maybe|result|some|none|left|right|opt)/.test(varName)) {
          return true
        }
      }

      // Check for CallExpression pattern like Some("test").map()
      if (node.type === "CallExpression" && node.callee.type === "MemberExpression" && node.callee.object) {
        return isMonadicType(node.callee.object)
      }

      return false
    }

    return {
      CallExpression(node: ASTNode) {
        if (allowInTests && inTestFile) return

        if (node.callee.type !== "MemberExpression") return

        const property = node.callee.property
        if (!property || property.type !== "Identifier") return

        const methodName = property.name
        if (!unsafeMethods.includes(methodName)) return
        if (isChosenErrorThrow(methodName, node)) return
        if (allowInteropMarker && isInsideTaggedDeclaration(node, INTEROP_TAG, context.sourceCode)) return
        // Checked first, so it can't throw. Branching before unwrapping is prefer-fold's concern.
        if (isCheckedValue(node.callee.object, context.sourceCode)) return

        // With type information, the receiver's type decides: no name guessing, so `missing.orThrow()`
        // on an Option is reported and `options.get("k")` on a native Map is not. Without it, fall
        // back to the name/shape heuristic.
        const byType = isExtractableByType(node.callee.object, context)
        if (byType ?? isMonadicType(node.callee.object)) {
          const sourceCode = context.sourceCode
          const objectText = sourceCode.getText(node.callee.object)

          // Preserve the original call's argument text in the TODO comment so a suggestion
          // applied to `.expect("Should have a user here")` or `.orThrow(new NotFound())`
          // doesn't silently drop information the developer intended to keep. Omit the
          // "was" suffix when the original call had no args (`.get()`, `.unwrap()`, etc.).
          const argsText = node.arguments.map((a: ASTNode) => sourceCode.getText(a)).join(", ")
          const wasSuffix = argsText ? `; was ${methodName}(${argsText})` : ""

          context.report({
            node,
            messageId: "noUnsafeGet",
            data: { method: methodName },
            suggest: [
              {
                messageId: "suggestGetOrElse",
                fix(fixer) {
                  return fixer.replaceText(
                    node,
                    `${objectText}.getOrElse(() => undefined /* TODO: default${wasSuffix} */)`,
                  )
                },
              },
              {
                messageId: "suggestFold",
                fix(fixer) {
                  return fixer.replaceText(
                    node,
                    `${objectText}.fold(() => undefined /* TODO: onNone${wasSuffix} */, (v) => v /* TODO: onSome */)`,
                  )
                },
              },
            ],
          })
        }
      },
    }
  },
}

export default rule
