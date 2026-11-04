/**
 * Rewrite the build root out of generated `//#region` comments.
 *
 * Rolldown labels every chunk region with the absolute id it came from, and
 * both the shared client preset (virtual CSS modules) and this package's image
 * plugin (virtual PNG modules) embed paths. Those comments are debug aids, not
 * code, so no source mapping covers them.
 */

/**
 * Rolldown labels a multi-statement region `//#region <id>` and collapses a
 * single-statement one to `// <id>`. Virtual module ids carry a NUL, which it
 * writes as the two characters `\0`, so that form is matched separately.
 */
const REGION_COMMENT = /\/\/#region [^\n]*|\/\/ \\0[^\n]*/g

/** The root with its trailing separators removed, in both separator spellings. */
function rootPrefixes(root: string): string[] {
  const bare = root.replace(/[\\/]+$/, '')
  const variants = new Set([bare, bare.replaceAll('\\', '/'), bare.replaceAll('/', '\\')])
  return [...variants].flatMap(variant => [`${variant}\\`, `${variant}/`])
}

/**
 * Strip a build root from generated region comments.
 * @param code - chunk text produced by the bundler.
 * @param root - absolute build root whose leading path should disappear.
 * @returns the code with each occurrence in a region comment made relative.
 */
export function stripBuildRoot(code: string, root: string): string {
  if (root === '') return code
  const prefixes = rootPrefixes(root)
  if (!prefixes.some(prefix => code.includes(prefix))) return code
  return code.replace(REGION_COMMENT, (comment) => {
    let next = comment
    for (const prefix of prefixes) next = next.replaceAll(prefix, '')
    return next
  })
}
