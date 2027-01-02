#!/usr/bin/env tsx
/**
 * Writes `packages/functype/AGENTS.md`, the usage guide that ships in the npm package, from the
 * `functype` skill, so there is one guide to keep right. The skill's own examples are type-checked.
 *
 * Usage:
 *   pnpm sync:agents-md          — rewrites the file
 *   pnpm sync:agents-md --check  — fails if the file doesn't match the skill.
 *                                  packages/functype/test/docs/agents-md.spec.ts runs it
 */

import { readFileSync, writeFileSync } from "node:fs"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"

import { format, resolveConfig } from "prettier"

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), "..")
const SKILL = ".claude/skills/functype/SKILL.md"
const TARGET = "packages/functype/AGENTS.md"

/** Sections about the skill itself, or that point at files only the skill has. */
const SKILL_ONLY = [
  "## When to Use This Skill",
  "### Feature Matrix Reference",
  "## Additional Resources",
  "## Resources",
]

const HEADER = `<!-- Generated from ${SKILL} by \`pnpm sync:agents-md\`. Edit the skill, not this file. -->

# Using functype

A guide for agents writing code that uses functype. To work on functype itself, read [CLAUDE.md](https://github.com/jordanburke/functype/blob/main/packages/functype/CLAUDE.md) in its repository instead.

## Look up the API first

These match the installed version, so prefer them to memory:

- \`npx functype\` lists every type, \`npx functype Option\` lists one type's methods, and \`npx functype Option --full\` prints its TypeScript interface with its docs.
- \`npx functype doctor\` checks that the lint rules that catch lost errors are running in this project.

These cover the latest release, so check a name you find there with \`npx functype\`:

- [functype.org](https://functype.org) has a page for each type, and [the feature matrix](https://github.com/jordanburke/functype/blob/main/packages/functype/docs/FUNCTYPE_FEATURE_MATRIX.md) shows which methods each type has.
- [Upgrading to 2.0](https://functype.org/upgrading-to-2) says what to change in code written for functype 1.x.
`

const fail = (message: string): never => {
  console.error(`✗ ${message}`)
  process.exit(1)
}

type Line = { readonly text: string; readonly level: number }

/** Each line with its heading level, or 0. A `#` inside a code block is a comment, not a heading. */
const withLevels = (text: string): readonly Line[] => {
  let inCode = false
  return text.split("\n").map((line) => {
    if (/^\s*```/.test(line)) inCode = !inCode
    return {
      text: line,
      level: inCode ? 0 : (/^(#+) /.exec(line)?.[1]?.length ?? 0),
    }
  })
}

const dropSection = (lines: readonly Line[], heading: string): readonly Line[] => {
  const start = lines.findIndex(({ text, level }) => level > 0 && text === heading)
  if (start === -1) return fail(`${SKILL} has no "${heading}" section. Update SKILL_ONLY in scripts/sync-agents-md.ts.`)
  const level = lines[start]?.level ?? 0
  const length = lines.slice(start + 1).findIndex((line) => line.level > 0 && line.level <= level)
  return [...lines.slice(0, start), ...(length === -1 ? [] : lines.slice(start + 1 + length))]
}

const skill = readFileSync(join(repoRoot, SKILL), "utf8").replace(/\r\n/g, "\n")
const withoutFrontmatter = skill.replace(/^---\n[\s\S]*?\n---\n/, "")
const sections = SKILL_ONLY.reduce(dropSection, withLevels(withoutFrontmatter))
// The title and overview introduce the skill, so the guide starts at the section after them.
const first = sections.findIndex(({ text }) => text === "## Quick Start")
if (first === -1) fail(`${SKILL} has no "## Quick Start" section. Update scripts/sync-agents-md.ts.`)
const body = sections
  .slice(first)
  .map(({ text }) => text)
  .join("\n")
  .trimEnd()

const leftover = /.*(?:\bskills?\b|\bMCP\b|\breferences\/).*/i.exec(body)
if (leftover) fail(`${SKILL} mentions something only the skill has: "${leftover[0].trim()}". Update SKILL_ONLY.`)

// Formatted as `pnpm format` would, which covers the package but not the skill.
const target = join(repoRoot, TARGET)
const expected = await format(`${HEADER}\n${body}\n`, { ...(await resolveConfig(target)), filepath: target })

if (process.argv.includes("--check")) {
  if (readFileSync(target, "utf8").replace(/\r\n/g, "\n") !== expected) {
    fail(`${TARGET} is out of date with ${SKILL}. Run \`pnpm sync:agents-md\`.`)
  }
  console.log(`✓ ${TARGET} matches the functype skill`)
} else {
  writeFileSync(target, expected)
  console.log(`✓ Wrote ${TARGET}`)
}
