/** Matching for the globs in an Oxlint config, over paths with `/` between their parts. */

const escape = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")

/** `**`, `*`, `?`, `[abc]` and `{a,b}`, nested braces included. Anything else stands for itself. */
const TOKEN = /\*\*\/|\*\*|\*|\?|\[!?[^\]]+\]|[{},]|[^*?[{},]+|\[/g

const SPECIAL: Readonly<Record<string, string>> = {
  "**/": "(?:.*/)?",
  "**": ".*",
  "*": "[^/]*",
  "?": "[^/]",
  "{": "(?:",
  "}": ")",
  ",": "|",
}

const toSource = (glob: string): string =>
  (glob.match(TOKEN) ?? [])
    .map((token) =>
      token.length > 1 && token.startsWith("[") ? token.replace(/^\[!/, "[^") : (SPECIAL[token] ?? escape(token)),
    )
    .join("")

const matches = (glob: string, path: string): boolean => new RegExp(`^${toSource(glob)}$`).test(path)

/** Whether an override's `files` names this path. A glob with no `/` matches the file name in any directory. */
export const appliesTo = (globs: ReadonlyArray<string>, path: string): boolean =>
  globs.some((glob) => {
    const plain = glob.replace(/^\.\//, "")
    return matches(plain.includes("/") ? plain : `**/${plain}`, path)
  })

/** Whether `ignorePatterns`, which work as in a `.gitignore`, leave this path out: later ones win, and `!` takes back. */
export const isIgnored = (patterns: ReadonlyArray<string>, path: string): boolean => {
  const parts = path.split("/")
  const selfAndParents = parts.map((_, index) => parts.slice(0, index + 1).join("/"))
  return patterns.reduce((ignored, pattern) => {
    const plain = pattern.replace(/^!/, "").replace(/\/$/, "")
    // A `/` anywhere but the end ties the pattern to the config's directory.
    const glob = plain.includes("/") ? plain.replace(/^\.?\//, "") : `**/${plain}`
    return selfAndParents.some((candidate) => matches(glob, candidate)) ? !pattern.startsWith("!") : ignored
  }, false)
}
