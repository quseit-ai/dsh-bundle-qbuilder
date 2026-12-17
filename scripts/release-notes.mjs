/**
 * Print the CHANGELOG section for the release tag/version to stdout.
 * Usage: node scripts/release-notes.mjs v0.2.13   (or 0.2.13)
 * Fails when the version does not match plugins/quseit-agent/package.json or
 * when CHANGELOG.md has no released section for that version.
 */
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pkgDir = join(root, 'plugins', 'quseit-agent')
const pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
const arg = process.argv[2] ?? `v${pkg.version}`
const version = arg.replace(/^v/u, '')

if (version !== pkg.version) {
  console.error(`release-notes: tag ${arg} does not match package.json version ${pkg.version}`)
  process.exit(1)
}

const changelog = readFileSync(join(pkgDir, 'CHANGELOG.md'), 'utf8').replace(/\r\n/gu, '\n')

// Refuse to publish a version while there are still unclassified Unreleased entries.
const unreleasedAt = changelog.indexOf('## [Unreleased]')
if (unreleasedAt !== -1) {
  const after = unreleasedAt + '## [Unreleased]'.length
  const nextHeading = changelog.indexOf('\n## [', after)
  const unreleased = changelog.slice(after, nextHeading === -1 ? undefined : nextHeading).replace(/\n---\s*$/u, '').trim()
  if (unreleased !== '') {
    console.error('release-notes: CHANGELOG.md still has entries under [Unreleased]; bump package.json to the next version and move those entries under a dated released heading first')
    process.exit(1)
  }
}

const heading = `## [${version}]`
const start = changelog.indexOf(`${heading} `)
if (start === -1) {
  console.error(`release-notes: CHANGELOG.md has no released section for ${version}; move the [Unreleased] entries under a dated "## [${version}] - YYYY-MM-DD" heading first`)
  process.exit(1)
}
const lineEnd = changelog.indexOf('\n', start)
const from = lineEnd === -1 ? changelog.length : lineEnd + 1
const next = changelog.indexOf('\n## [', from)
let section = changelog.slice(from, next === -1 ? undefined : next)
section = section.replace(/\n---\s*$/u, '').trim()
if (section.trim() === '') {
  console.error(`release-notes: CHANGELOG.md section for ${version} is empty`)
  process.exit(1)
}

console.log(`Release notes for dsh-quseit-agent ${version}. See the attached tarball and SHA256SUMS.txt for verification.\n`)
console.log(section)
