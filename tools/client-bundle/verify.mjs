/**
 * Integrity and upstream-drift check for the vendored client build preset.
 *
 *   node tools/client-bundle/verify.mjs
 *     Verifies every vendored file still matches the localSha256 recorded in
 *     upstream.json and that metadata is self-consistent. No network needed.
 *
 *   node tools/client-bundle/verify.mjs --upstream <deepseek-harness checkout>
 *     Additionally hashes the mapped files in that checkout's working tree and
 *     reports every file whose content differs from the recorded baseline tag.
 *     Drift means "review the upstream change", not "overwrite blindly".
 */
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const manifestPath = join(here, 'upstream.json')

function sha256(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex')
}

function short(hash) {
  return `${hash.slice(0, 12)}…`
}

const args = process.argv.slice(2)
let upstreamDir
for (let index = 0; index < args.length; index += 1) {
  if (args[index] === '--upstream') {
    upstreamDir = args[index + 1]
    index += 1
    if (upstreamDir === undefined || upstreamDir.startsWith('--')) {
      console.error('verify.mjs: --upstream requires a path to a deepseek-harness checkout')
      process.exit(2)
    }
  } else if (args[index] === '--help' || args[index] === '-h') {
    console.log('Usage: node tools/client-bundle/verify.mjs [--upstream <deepseek-harness checkout>]')
    process.exit(0)
  } else {
    console.error(`verify.mjs: unknown argument ${args[index]}`)
    process.exit(2)
  }
}

let manifest
try {
  manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
} catch (error) {
  console.error(`verify.mjs: cannot read ${manifestPath}: ${error.message}`)
  process.exit(1)
}

const errors = []
const files = Array.isArray(manifest.files) ? manifest.files : []
if (files.length === 0) errors.push('upstream.json lists no vendored files')
if (typeof manifest.baseline?.tag !== 'string' || typeof manifest.baseline?.commit !== 'string') {
  errors.push('upstream.json baseline tag/commit missing')
}

for (const entry of files) {
  for (const field of ['local', 'upstream', 'status', 'localSha256', 'upstreamSha256']) {
    if (typeof entry[field] !== 'string' || entry[field].trim() === '') {
      errors.push(`entry ${JSON.stringify(entry.local)}: missing "${field}"`)
    }
  }
  if (typeof entry.local !== 'string') continue
  const localFile = join(here, entry.local)
  if (!existsSync(localFile) || !statSync(localFile).isFile()) {
    errors.push(`${entry.local}: vendored file is missing`)
    continue
  }
  const actual = sha256(localFile)
  if (actual !== entry.localSha256) {
    errors.push(`${entry.local}: local content changed since the hash was recorded (recorded ${short(entry.localSha256)}, actual ${short(actual)})`)
  }
  const identical = entry.localSha256 === entry.upstreamSha256
  if (entry.status === 'identical' && !identical) {
    errors.push(`${entry.local}: status "identical" but local and upstream hashes differ in upstream.json`)
  }
  if (entry.status !== 'identical' && identical) {
    errors.push(`${entry.local}: status "${entry.status}" but hashes are identical in upstream.json`)
  }
}

const counts = files.reduce((acc, entry) => {
  acc[entry.status] = (acc[entry.status] ?? 0) + 1
  return acc
}, {})
const summary = Object.entries(counts).map(([status, count]) => `${count} ${status}`).join(', ')

if (errors.length > 0) {
  console.error(`Vendored client bundle verification failed (${errors.length} issue(s)):`)
  for (const error of errors) console.error(`  - ${error}`)
  process.exit(1)
}
console.log(`Vendored client bundle OK: ${files.length} files (${summary}) match upstream.json, baseline ${manifest.baseline.tag} @ ${manifest.baseline.commit.slice(0, 12)}.`)

if (upstreamDir !== undefined) {
  const checkout = resolve(upstreamDir)
  if (!existsSync(checkout) || !statSync(checkout).isDirectory()) {
    console.error(`verify.mjs: upstream checkout not found: ${checkout}`)
    process.exit(2)
  }
  const drifted = []
  for (const entry of files) {
    const upstreamFile = join(checkout, ...entry.upstream.split('/'))
    if (!existsSync(upstreamFile) || !statSync(upstreamFile).isFile()) {
      drifted.push(`${entry.local} <- ${entry.upstream}: file is missing in the checkout`)
      continue
    }
    const actual = sha256(upstreamFile)
    if (actual !== entry.upstreamSha256) {
      drifted.push(`${entry.local} <- ${entry.upstream}: upstream ${short(actual)} != baseline ${short(entry.upstreamSha256)}`)
    }
  }
  if (drifted.length > 0) {
    console.error(`Upstream drift detected against baseline ${manifest.baseline.tag} (${drifted.length} of ${files.length} mapped files):`)
    for (const line of drifted) console.error(`  - ${line}`)
    console.error('Review the upstream changes before considering a resync; see docs/development.md.')
    process.exit(1)
  }
  console.log(`Upstream checkout matches the recorded ${manifest.baseline.tag} baseline for all ${files.length} mapped files.`)
}
