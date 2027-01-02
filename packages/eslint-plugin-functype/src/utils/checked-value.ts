import type { SourceCode } from "eslint"

import type { ASTNode } from "../types/ast"
import { provesWhen } from "./functype-predicates"

/**
 * Does control never reach the statement after this one? A labeled `break` or `continue` may land right
 * there, so it doesn't count.
 */
const alwaysExits = (statement: ASTNode | null | undefined): boolean => {
  switch (statement?.type) {
    case "ReturnStatement":
    case "ThrowStatement":
      return true
    case "BreakStatement":
    case "ContinueStatement":
      return !statement.label
    case "BlockStatement":
      return (statement.body as ReadonlyArray<ASTNode>).some(alwaysExits)
    case "IfStatement":
      return alwaysExits(statement.consequent) && alwaysExits(statement.alternate)
    default:
      return false
  }
}

/** The statements `node` holds directly, for the nodes that hold a list of them. */
const statementsOf = (node: ASTNode): ReadonlyArray<ASTNode> =>
  node.type === "BlockStatement" || node.type === "Program"
    ? node.body
    : node.type === "SwitchCase"
      ? node.consequent
      : []

/**
 * Has the code already checked that `receiver` holds a value, on every path that reaches it?
 * `if (e.isLeft()) return …; e.orThrow()` and `o.isSome() ? o.orThrow() : …` both have.
 *
 * Only a variable that is never reassigned counts: a property (`this.user`) or a call (`find()`) can
 * give a different value the second time. functype values don't change, so the check then holds for good,
 * callbacks included. A function declaration is the exception: it's hoisted, so it can run before the check.
 */
export const isCheckedValue = (receiver: ASTNode, sourceCode: SourceCode): boolean => {
  if (receiver.type !== "Identifier") return false
  const variable = sourceCode
    .getScope(receiver as never)
    .references.find((reference) => reference.identifier === (receiver as unknown))?.resolved
  if (variable?.defs.length !== 1) return false
  if (variable.references.some((reference) => reference.isWrite() && !reference.init)) return false

  const name = receiver.name as string
  const proves = (test: ASTNode, outcome: boolean): boolean => provesWhen(test, outcome, name, sourceCode) === "present"

  /** Does getting past `statement` prove the value is there? */
  const provesAfter = (statement: ASTNode): boolean =>
    statement.type === "IfStatement" &&
    ((alwaysExits(statement.consequent) && proves(statement.test, false)) ||
      (alwaysExits(statement.alternate) && proves(statement.test, true)))

  /** Does reaching `child`, directly inside `parent`, prove the value is there? */
  const provesInside = (parent: ASTNode, child: ASTNode): boolean => {
    if (parent.type === "IfStatement" || parent.type === "ConditionalExpression") {
      return (
        (child === parent.consequent && proves(parent.test, true)) ||
        (child === parent.alternate && proves(parent.test, false))
      )
    }
    if (parent.type === "LogicalExpression") {
      return (
        child === parent.right &&
        ((parent.operator === "&&" && proves(parent.left, true)) ||
          (parent.operator === "||" && proves(parent.left, false)))
      )
    }
    const statements = statementsOf(parent)
    return statements.slice(0, Math.max(0, statements.indexOf(child))).some(provesAfter)
  }

  // Outside the variable's own scope the same name is another variable, so the walk ends there.
  const isChecked = (child: ASTNode): boolean => {
    const parent = child.parent as ASTNode | undefined
    if (!parent || child === (variable.scope.block as unknown) || child.type === "FunctionDeclaration") return false
    return provesInside(parent, child) || isChecked(parent)
  }
  return isChecked(receiver)
}
