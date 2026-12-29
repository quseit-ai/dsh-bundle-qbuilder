import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { unzipSync, zipSync } from 'fflate'
import { DEFAULT_LIMITS, scanSecrets, type PackLimits } from '../skill-pack/index.ts'

export type PluginType = 'DSH' | 'QBUILDER'

export interface PluginManifest {
  name: string
  slug: string
  version: string
  description: string
  pluginType: PluginType
  packageName?: string
  extensionId?: string
}

export interface PackedPlugin {
  manifest: PluginManifest
  files: string[]
  zip: Uint8Array
  sha256: string
  totalBytes: number
}

const FIXED_MTIME = new Date('1980-01-01T00:00:00.000Z')
const SKIPPED_DIRECTORIES = new Set(['.git', 'node_modules', '.ds_store'])
const EXTENSION_ID = /^[a-z0-9]+(?:-[a-z0-9]+)*$/u
const PLUGIN_VERSION = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/u

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

async function readJson(directory: string, name: string): Promise<Record<string, unknown> | undefined> {
  let text: string
  try {
    text = await readFile(join(directory, name), 'utf8')
  } catch {
    return undefined
  }
  try {
    const parsed: unknown = JSON.parse(text)
    return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined
  } catch {
    throw new Error(`${name} is not valid JSON.`)
  }
}

function nonEmpty(value: unknown): string {
  return typeof value === 'string' ? value.trim() : ''
}

export function pluginSlug(name: string): string {
  return name.trim().toLowerCase()
    .replace(/^@/u, '')
    .replace(/[^a-z0-9._-]+/gu, '-')
    .replace(/^-+|-+$/gu, '')
}

function manifestFromJson(
  extension: Record<string, unknown> | undefined,
  runtime: Record<string, unknown> | undefined,
  pkg: Record<string, unknown> | undefined,
  plugin: Record<string, unknown> | undefined,
): PluginManifest | undefined {
  if (extension !== undefined) {
    const id = nonEmpty(extension.id)
    const version = nonEmpty(extension.version)
    if (!EXTENSION_ID.test(id)) throw new Error('extension.json "id" must be lowercase kebab-case.')
    if (!PLUGIN_VERSION.test(version)) throw new Error('extension.json "version" must be a semver string.')
    const name = nonEmpty(extension.name) || id
    return {
      name,
      slug: pluginSlug(id),
      version,
      description: nonEmpty(extension.description),
      pluginType: 'QBUILDER',
      extensionId: id,
    }
  }
  if (runtime !== undefined) {
    const id = nonEmpty(runtime.id)
    if (EXTENSION_ID.test(id) && nonEmpty(runtime.version) !== '') {
      const version = nonEmpty(runtime.version)
      if (!PLUGIN_VERSION.test(version)) throw new Error('manifest.json "version" must be a semver string.')
      const name = nonEmpty(runtime.name) || id
      return {
        name,
        slug: pluginSlug(id),
        version,
        description: nonEmpty(runtime.description),
        pluginType: 'QBUILDER',
        extensionId: id,
      }
    }
  }
  if (pkg !== undefined && typeof pkg.dsh === 'object' && pkg.dsh !== null
    && typeof (pkg.dsh as Record<string, unknown>).bundle === 'object') {
    const name = nonEmpty(pkg.name)
    if (name === '') throw new Error('package.json "name" is required for a DSH plugin.')
    const version = nonEmpty(pkg.version)
    if (!PLUGIN_VERSION.test(version)) throw new Error('package.json "version" must be a semver string.')
    return {
      name,
      slug: pluginSlug(name),
      version,
      description: nonEmpty(pkg.description),
      pluginType: 'DSH',
      packageName: name,
    }
  }
  if (plugin !== undefined) {
    const name = nonEmpty(plugin.name)
    if (name === '') throw new Error('plugin.json "name" is required.')
    const version = nonEmpty(plugin.version) || '0.1.0'
    if (!PLUGIN_VERSION.test(version)) throw new Error('plugin.json "version" must be a semver string.')
    return {
      name,
      slug: pluginSlug(name),
      version,
      description: nonEmpty(plugin.description),
      pluginType: 'DSH',
      packageName: name,
    }
  }
  return undefined
}

export async function detectPluginManifest(directory: string): Promise<PluginManifest | undefined> {
  return manifestFromJson(
    await readJson(directory, 'extension.json'),
    await readJson(directory, 'manifest.json'),
    await readJson(directory, 'package.json'),
    await readJson(directory, 'plugin.json'),
  )
}

const MANIFEST_FILES = ['extension.json', 'manifest.json', 'package.json', 'plugin.json']

function parseJsonBytes(bytes: Uint8Array | undefined, name: string): Record<string, unknown> | undefined {
  if (bytes === undefined) return undefined
  let parsed: unknown
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes))
  } catch {
    throw new Error(`${name} is not valid JSON.`)
  }
  return typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)
    ? parsed as Record<string, unknown>
    : undefined
}

export function inspectPluginZip(zip: Uint8Array): PluginManifest | undefined {
  const entries = unzipSync(zip)
  const roots = new Set<string>()
  for (const path of Object.keys(entries)) {
    if (path.startsWith('__MACOSX/')) continue
    const parts = path.split('/')
    const base = parts[parts.length - 1] ?? ''
    if (!MANIFEST_FILES.includes(base)) continue
    roots.add(parts.slice(0, -1).join('/'))
  }
  const ordered = [...roots].sort((left, right) => left.split('/').length - right.split('/').length || left.localeCompare(right))
  for (const root of ordered) {
    const prefix = root === '' ? '' : `${root}/`
    const manifest = manifestFromJson(
      parseJsonBytes(entries[`${prefix}extension.json`], 'extension.json'),
      parseJsonBytes(entries[`${prefix}manifest.json`], 'manifest.json'),
      parseJsonBytes(entries[`${prefix}package.json`], 'package.json'),
      parseJsonBytes(entries[`${prefix}plugin.json`], 'plugin.json'),
    )
    if (manifest !== undefined) return manifest
  }
  return undefined
}

async function collectFiles(
  root: string,
  directory: string,
  limits: PackLimits,
  collected: { path: string; bytes: Uint8Array }[],
  total: { bytes: number },
): Promise<void> {
  const entries = await readdir(directory, { withFileTypes: true })
  entries.sort((left, right) => left.name.localeCompare(right.name))
  for (const entry of entries) {
    if (entry.name.startsWith('.')) continue
    if (entry.isDirectory() && SKIPPED_DIRECTORIES.has(entry.name.toLowerCase())) continue
    const absolute = join(directory, entry.name)
    if (entry.isDirectory()) {
      await collectFiles(root, absolute, limits, collected, total)
      continue
    }
    if (!entry.isFile()) continue
    const info = await stat(absolute)
    total.bytes += info.size
    if (total.bytes > limits.maxTotalBytes) {
      throw new Error(`The plugin exceeds the ${String(limits.maxTotalBytes)}-byte unpacked size limit.`)
    }
    if (collected.length >= limits.maxFiles) {
      throw new Error(`The plugin exceeds the ${String(limits.maxFiles)}-file limit.`)
    }
    collected.push({
      path: relative(root, absolute).split(sep).join('/'),
      bytes: new Uint8Array(await readFile(absolute)),
    })
  }
}

export async function packPlugin(directory: string, limits: PackLimits = DEFAULT_LIMITS): Promise<PackedPlugin> {
  const manifest = await detectPluginManifest(directory)
  if (manifest === undefined) {
    throw new Error('The directory is not a plugin package: add extension.json, manifest.json, plugin.json, or package.json with dsh.bundle.')
  }
  if (manifest.slug === '') throw new Error('The plugin name does not yield a valid kebab-case slug.')
  const collected: { path: string; bytes: Uint8Array }[] = []
  const total = { bytes: 0 }
  await collectFiles(directory, directory, limits, collected, total)
  if (collected.length === 0) throw new Error('The plugin directory is empty.')
  const findings = scanSecrets(collected)
  if (findings.length > 0) {
    const summary = findings.map(finding => `${finding.file} (${finding.pattern})`).join(', ')
    throw new Error(`The secret scan blocked this publish: ${summary}.`)
  }
  const zipInput: Record<string, [Uint8Array, { mtime: Date; level: 0 }]> = {}
  for (const file of collected) zipInput[file.path] = [file.bytes, { mtime: FIXED_MTIME, level: 0 }]
  const zip = zipSync(zipInput, { level: 0 })
  if (zip.byteLength > limits.maxZipBytes) {
    throw new Error(`The plugin exceeds the ${String(limits.maxZipBytes)}-byte archive limit.`)
  }
  return {
    manifest,
    files: collected.map(file => file.path),
    zip,
    sha256: sha256Hex(zip),
    totalBytes: total.bytes,
  }
}

export async function extractPackage(zip: Uint8Array, target: string, limits: PackLimits = DEFAULT_LIMITS): Promise<string[]> {
  const entries = unzipSync(zip)
  const names = Object.keys(entries)
  if (names.length > limits.maxFiles) throw new Error('The plugin archive contains too many files.')
  let total = 0
  for (const name of names) total += entries[name]!.byteLength
  if (total > limits.maxTotalBytes) throw new Error('The plugin archive expands to an unsupported size.')
  const written: string[] = []
  for (const path of names) {
    if (path.includes('\\') || path.includes('..') || path.startsWith('/') || /^[A-Za-z]:/u.test(path)) {
      throw new Error(`Archive entry is not safe to extract: ${path}`)
    }
    // Explicit directory entries (`agents/`) are created by their files below;
    // writing them as files would make later mkdir calls fail with EEXIST.
    if (path.endsWith('/')) continue
    const absolute = join(target, path.split('/').join(sep))
    await mkdir(join(absolute, '..'), { recursive: true })
    await writeFile(absolute, entries[path]!)
    written.push(path)
  }
  return written
}

export async function findPackageRoot(directory: string): Promise<string> {
  if (await detectPluginManifest(directory) !== undefined) return directory
  const entries = await readdir(directory, { withFileTypes: true })
  const dirs = entries.filter(entry => entry.isDirectory())
  if (dirs.length === 1) {
    const child = join(directory, dirs[0]!.name)
    if (await detectPluginManifest(child) !== undefined) return child
  }
  return directory
}
