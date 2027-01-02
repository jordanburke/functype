/** Matching for the globs in an Oxlint config, over paths with `/` between their parts. */

const escape = (text: string): string => text.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&")

/** `**` between slashes, `*`, `?`, `[abc]`, `{a,b}` (nested too) and `\\` before a literal. The rest stands for itself. */
const TOKEN = /\\.|(?<=^|[/{,])\*\*\/|(?<=^|[/{,])(\*\*)(?=$|[},])|\*+|\?|\[!?[^\]]+\]|[{},]|[^*?[{},\\]+|[[\\]/g

const SPECIAL: Readonly<Record<string, string>> = {
  "**/": "(?:.*/)?",
  "?": "[^/]",
  "{": "(?:",
  "}": ")",
  ",": "|",
}

const toSource = (glob: string): string =>
  [...glob.matchAll(TOKEN)]
    .map(([token, wholeSegment]) => {
      if (wholeSegment !== undefined) return ".*"
      if (token.length === 2 && token.startsWith("\\")) return escape(token.slice(1))
      if (token.length > 1 && token.startsWith("[")) return token.replace(/^\[!/, "[^")
      return SPECIAL[token] ?? (/^\*+$/.test(token) ? "[^/]*" : escape(token))
    })
    .join("")

const matches = (glob: string, path: string): boolean => new RegExp(`^${toSource(glob)}$`).test(path)

/**
 * Whether an override's `files` names this path. A glob with no `/` matches the file name in any directory, and
 * one with a `/` can start with `!` to name every other file.
 */
export const appliesTo = (globs: ReadonlyArray<string>, path: string): boolean =>
  globs.some((glob) => {
    const plain = glob.replace(/^\.\//, "")
    if (!plain.includes("/")) return matches(`**/${plain}`, path)
    return plain.startsWith("!") ? !matches(plain.slice(1), path) : matches(plain, path)
  })

/** Whether `ignorePatterns`, which work as in a `.gitignore`, leave this path out: later ones win, and `!` takes back. */
export const isIgnored = (patterns: ReadonlyArray<string>, path: string): boolean => {
  const parts = path.split("/")
  const selfAndParents = parts.map((_, index) => parts.slice(0, index + 1).join("/"))
  return patterns.reduce((ignored, pattern) => {
    const plain = pattern.replace(/^!/, "").replace(/\/$/, "")
    // With a `/` at the end it names only directories, and the path itself is a file.
    const candidates = pattern.endsWith("/") ? selfAndParents.slice(0, -1) : selfAndParents
    // A `/` anywhere but the end ties the pattern to the config's directory.
    const glob = plain.includes("/") ? plain.replace(/^\//, "") : `**/${plain}`
    return candidates.some((candidate) => matches(glob, candidate)) ? !pattern.startsWith("!") : ignored
  }, false)
}
