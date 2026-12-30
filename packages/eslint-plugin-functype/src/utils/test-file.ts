/** ESLint and Oxlint can supply either path separator, regardless of the host running the rule. */
export const isTestFile = (filename: string): boolean =>
  /\.(test|spec)\.(ts|js|tsx|jsx)$/.test(filename) ||
  filename.includes("__tests__") ||
  /(?:^|[\\/])tests?[\\/]/.test(filename)
