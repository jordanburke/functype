import { execFileSync } from "node:child_process"
import { posix } from "node:path"

import { describe, expect, it } from "vitest"

/** AGENTS.md ships in the npm package and is generated from the functype skill, whose examples are type-checked. */

const { join } = posix
const REPO_ROOT = join(import.meta.dirname.split("\\").join("/"), "..", "..", "..", "..")

describe("the packaged AGENTS.md", () => {
  it("matches the functype skill", () => {
    const run = (): string =>
      execFileSync(
        join(REPO_ROOT, "node_modules/.bin/tsx"),
        [join(REPO_ROOT, "scripts/sync-agents-md.ts"), "--check"],
        { cwd: REPO_ROOT, encoding: "utf8", stdio: "pipe" },
      )
    expect(run).not.toThrow()
  })
})
