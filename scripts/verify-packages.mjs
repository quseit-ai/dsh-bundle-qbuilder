/**
 * Static gate for the repository's "formal bundle package" baseline.
 *
 * Run from the repository root after `pnpm install` (whose prepare scripts
 * build lib/) or after `pnpm run bundle`. It reads manifests and files only;
 * it never imports plugin code. See docs/development.md (section 新增插件)
 * for the checklist this enforces.
 */
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, extname, isAbsolute, join, normalize, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const pluginsDir = join(root, 'plugins')
const ICON_TYPES = new Set(['.svg', '.png', '.jpg', '.jpeg', '.webp'])
const MAX_ICON_BYTES = 256 * 1024
const LANGUAGE_ID = /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u
const GLOB = /[*?[\]{}]/

const errors = []
const packages = []

function inside(base, target) {
  const rel = relative(base, target)
  return rel !== '' && !rel.startsWith(`..${sep}`) && rel !== '..' && !isAbsolute(rel)
}

function fileOf(dir, label, value) {
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${label}: expected a non-empty relative path, got ${JSON.stringify(value)}`)
    return undefined
  }
  if (isAbsolute(value) || value.split(/[\\/]/u).includes('..')) {
    errors.push(`${label}: path must stay inside the package: ${value}`)
    return undefined
  }
  const target = resolve(dir, normalize(value))
  if (!inside(dir, target)) {
    errors.push(`${label}: path escapes the package: ${value}`)
    return undefined
  }
  if (!existsSync(target)) {
    errors.push(`${label}: missing ${value}`)
    return undefined
  }
  return target
}

function nonEmptyString(pkgLabel, pkg, field) {
  const value = field.split('.').reduce((current, key) => (current == null ? undefined : current[key]), pkg)
  if (typeof value !== 'string' || value.trim() === '') {
    errors.push(`${pkgLabel}: package.json "${field}" must be a non-empty string`)
  }
}

function exportTargets(value) {
  if (typeof value === 'string') return [value]
  if (value !== null && typeof value === 'object' && !Array.isArray(value)) {
    return Object.values(value).flatMap(exportTargets)
  }
  return []
}

function checkLocaleDirectory(pkgDir, pkgLabel, dirRel) {
  const dir = join(pkgDir, dirRel)
  const where = `${pkgLabel}: ${dirRel || 'locale'}/`
  if (!existsSync(dir) || !statSync(dir).isDirectory()) {
    errors.push(`${where} directory is missing`)
    return
  }
  const names = readdirSync(dir).filter(name => name.endsWith('.json')).sort()
  if (!names.includes('en.json')) errors.push(`${where} must contain en.json`)
  if (!names.includes('zh.json')) errors.push(`${where} must contain zh.json`)
  for (const name of names) {
    const language = name.slice(0, -5)
    if (!LANGUAGE_ID.test(language)) {
      errors.push(`${where}${name}: filenames must be language ids only`)
      continue
    }
    let parsed
    try {
      parsed = JSON.parse(readFileSync(join(dir, name), 'utf8'))
    } catch (error) {
      errors.push(`${where}${name}: invalid JSON (${error.message})`)
      continue
    }
    if (typeof parsed?.meta?.title !== 'string' || parsed.meta.title.trim() === '') {
      errors.push(`${where}${name}: meta.title must be a non-empty string`)
    }
    if (typeof parsed?.meta?.description !== 'string' || parsed.meta.description.trim() === '') {
      errors.push(`${where}${name}: meta.description must be a non-empty string`)
    }
  }
}

function verifyPackage(dirName) {
  const pkgDir = join(pluginsDir, dirName)
  const pkgLabel = `plugins/${dirName}`
  let pkg
  try {
    pkg = JSON.parse(readFileSync(join(pkgDir, 'package.json'), 'utf8'))
  } catch (error) {
    errors.push(`${pkgLabel}: cannot read package.json (${error.message})`)
    return
  }
  packages.push(pkg.name ?? pkgLabel)

  for (const field of ['name', 'version', 'description', 'license', 'author']) {
    nonEmptyString(pkgLabel, pkg, field)
  }
  nonEmptyString(pkgLabel, pkg, 'engines.node')
  nonEmptyString(pkgLabel, pkg, 'engines.dsh')
  nonEmptyString(pkgLabel, pkg, 'repository.url')
  if (pkg.repository?.directory !== pkgLabel) {
    errors.push(`${pkgLabel}: package.json "repository.directory" must equal "${pkgLabel}"`)
  }
  for (const file of ['README.md', 'README.en.md', 'CHANGELOG.md', 'LICENSE', 'THIRD_PARTY_NOTICES.md']) {
    const target = join(pkgDir, file)
    if (!existsSync(target) || statSync(target).size === 0) {
      errors.push(`${pkgLabel}: ${file} is missing or empty`)
    }
  }

  // Every shipped entry point must exist on disk after a build.
  if (pkg.exports === null || typeof pkg.exports !== 'object' || Array.isArray(pkg.exports)) {
    errors.push(`${pkgLabel}: package.json "exports" must be an object`)
  } else {
    for (const [specifier, value] of Object.entries(pkg.exports)) {
      const targets = exportTargets(value)
      if (targets.length === 0) {
        errors.push(`${pkgLabel}: exports["${specifier}"] has no file target`)
        continue
      }
      for (const target of targets) fileOf(pkgDir, `${pkgLabel}: exports["${specifier}"]`, target)
    }
  }

  // Literal `files` entries must exist; globs/negations are left to npm pack.
  if (!Array.isArray(pkg.files) || pkg.files.length === 0) {
    errors.push(`${pkgLabel}: package.json "files" must be a non-empty array`)
  } else {
    for (const entry of pkg.files) {
      if (typeof entry !== 'string' || entry === '') {
        errors.push(`${pkgLabel}: "files" contains an empty or non-string entry`)
        continue
      }
      if (entry.startsWith('!') || GLOB.test(entry)) continue
      fileOf(pkgDir, `${pkgLabel}: files[]`, entry)
    }
  }

  // Host icon: relative, supported type, bounded size (same limits as DSH app-boot).
  const iconTarget = fileOf(pkgDir, `${pkgLabel}: icon`, pkg.icon)
  if (iconTarget !== undefined) {
    if (!ICON_TYPES.has(extname(iconTarget).toLowerCase())) {
      errors.push(`${pkgLabel}: icon must be SVG, PNG, JPEG, or WebP: ${pkg.icon}`)
    }
    if (!statSync(iconTarget).isFile() || statSync(iconTarget).size > MAX_ICON_BYTES) {
      errors.push(`${pkgLabel}: icon must be a regular file no larger than ${MAX_ICON_BYTES} bytes: ${pkg.icon}`)
    }
  }

  const scripts = pkg.scripts ?? {}
  for (const script of ['bundle', 'check', 'test', 'prepack', 'prepare']) {
    if (typeof scripts[script] !== 'string' || scripts[script].trim() === '') {
      errors.push(`${pkgLabel}: package.json "scripts.${script}" is required`)
    }
  }

  if (pkg.dsh?.bundle?.patch === undefined) {
    errors.push(`${pkgLabel}: package.json "dsh.bundle.patch" is required`)
  } else {
    const patches = Array.isArray(pkg.dsh.bundle.patch) ? pkg.dsh.bundle.patch : [pkg.dsh.bundle.patch]
    if (patches.length === 0) errors.push(`${pkgLabel}: "dsh.bundle.patch" must not be empty`)
    for (const patch of patches) fileOf(pkgDir, `${pkgLabel}: dsh.bundle.patch`, patch)
  }

  if (pkg.dsh?.client !== undefined) {
    if (pkg.exports?.['./client'] === undefined) {
      errors.push(`${pkgLabel}: dsh.client requires exports["./client"]`)
    }
    nonEmptyString(pkgLabel, pkg, 'dsh.client.platform')
    if (pkg.dsh.client.inject !== undefined) {
      const inject = pkg.dsh.client.inject
      if (!Array.isArray(inject) || inject.some(item => typeof item !== 'string' || item.trim() === '')) {
        errors.push(`${pkgLabel}: dsh.client.inject must be an array of package specifiers`)
      }
    }
  }

  // Every exported locale directory: language-id filenames only, meta fields present.
  const localeDirs = new Set()
  for (const specifier of Object.keys(pkg.exports ?? {})) {
    const match = /^\.\/(.*)locale\/en\.json$/u.exec(specifier)
    if (match !== null) localeDirs.add(match[1] === '' ? 'locale' : `${match[1]}locale`)
  }
  if (localeDirs.size === 0) errors.push(`${pkgLabel}: export at least one <dir>/locale/en.json`)
  for (const dir of localeDirs) checkLocaleDirectory(pkgDir, pkgLabel, dir)
}

for (const entry of readdirSync(pluginsDir, { withFileTypes: true })) {
  if (!entry.isDirectory()) continue
  if (existsSync(join(pluginsDir, entry.name, 'package.json'))) verifyPackage(entry.name)
}
if (packages.length === 0) errors.push('no plugin packages found under plugins/')

if (errors.length > 0) {
  console.error(`Package verification failed for ${errors.length} issue(s):`)
  for (const error of errors) console.error(`  - ${error}`)
  process.exit(1)
}
console.log(`Package verification passed: ${packages.join(', ')}`)
