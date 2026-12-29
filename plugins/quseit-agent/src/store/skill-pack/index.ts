export {
  SAAS_ACCOUNT_SERVICE,
  SaasClient,
  SaasError,
  type SaasAccount,
  type SaasAccountService,
  type SaasClientOptions,
  type SaasSession,
  type UploadTicket,
} from './saas.ts'
export * from './discovery.ts'

/**
 * Skill archive building shared by the skill-store and AgentSpace plugins:
 * deterministic zip output, a frontmatter-derived manifest, file and size
 * limits, a blocking secret scan, and zip-slip-safe extraction.
 */
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { mkdir, readdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join, relative, sep } from 'node:path'
import { unzipSync, zipSync } from 'fflate'
import { load as loadYaml } from 'js-yaml'

/** Archive limits enforced before any network write. */
export interface PackLimits {
  maxFiles: number
  maxTotalBytes: number
  maxZipBytes: number
}

export const DEFAULT_LIMITS: PackLimits = {
  maxFiles: 20_000,
  maxTotalBytes: 500 * 1024 * 1024,
  maxZipBytes: 50 * 1024 * 1024,
}

/** Parsed `SKILL.md` frontmatter plus derived identity. */
export interface SkillManifest {
  name: string
  slug: string
  description: string
  version: string
  category: string | null
  triggers: string[]
}

/**
 * Manifest field overrides applied after frontmatter parsing. The chat publish
 * path uses them when the skill's name cannot produce an ASCII slug.
 */
export interface PackOverrides {
  /** ASCII kebab-case slug; replaces the name-derived one. */
  slug?: string
  /** Semver version; replaces the frontmatter value. */
  version?: string
}

export interface PackedSkill {
  manifest: SkillManifest
  /** POSIX-style relative paths, sorted, as they appear in the archive. */
  files: string[]
  zip: Uint8Array
  sha256: string
  totalBytes: number
}

export interface SecretFinding {
  file: string
  pattern: string
}

const SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const VERSION_PATTERN = /^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/
const FIXED_MTIME = new Date('1980-01-01T00:00:00.000Z')
const SKIPPED_DIRECTORIES = new Set(['.git', 'node_modules', '.ds_store'])

/** High-confidence credential shapes that always block a publish. */
const BLOCKING_SECRETS: readonly { pattern: RegExp; label: string }[] = [
  { pattern: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/u, label: 'private key block' },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/u, label: 'AWS access key id' },
  { pattern: /\bsk-(?:proj-)?[A-Za-z0-9_-]{20,}\b/u, label: 'API token' },
  { pattern: /\bgh[pousr]_[A-Za-z0-9]{20,}\b/u, label: 'GitHub token' },
]

function sha256Hex(bytes: Uint8Array): string {
  return createHash('sha256').update(bytes).digest('hex')
}

function normalizeSlug(value: string): string {
  return value.trim().toLowerCase()
}

/**
 * Read one `SKILL.md` and derive its manifest.
 * @param directory - skill root directory.
 * @param overrides - slug and version replacements (chat publish path).
 * @returns the parsed manifest.
 * @throws {Error} when the file is missing, has no frontmatter, or carries an
 * invalid name, slug, description, or version.
 */
export async function readManifest(directory: string, overrides: PackOverrides = {}): Promise<SkillManifest> {
  let text: string
  try {
    text = await readFile(join(directory, 'SKILL.md'), 'utf8')
  } catch {
    throw new Error('SKILL.md is missing from the skill directory.')
  }
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/u.exec(text.replace(/^\uFEFF/u, ''))
  if (match === null) throw new Error('SKILL.md must start with a YAML frontmatter block.')
  const front = loadYaml(match[1] ?? '')
  if (typeof front !== 'object' || front === null || Array.isArray(front)) {
    throw new Error('SKILL.md frontmatter must be a YAML mapping.')
  }
  const fields = front as Record<string, unknown>
  const name = fields.name
  if (typeof name !== 'string' || name.trim() === '') throw new Error('frontmatter "name" must be a non-empty string.')
  const slug = overrides.slug === undefined ? normalizeSlug(name) : normalizeSlug(overrides.slug)
  if (!SLUG_PATTERN.test(slug)) {
    throw new Error(overrides.slug === undefined
      ? 'frontmatter "name" must be kebab-case (for example "pdf-report"), or an explicit slug override must be passed.'
      : 'the slug override must be kebab-case (for example "pdf-report").')
  }
  const description = fields.description
  if (typeof description !== 'string' || description.trim() === '') {
    throw new Error('frontmatter "description" must be a non-empty string.')
  }
  const rawVersion = overrides.version ?? fields.version ?? '0.1.0'
  if (typeof rawVersion !== 'string' || !VERSION_PATTERN.test(rawVersion)) {
    throw new Error('frontmatter "version" must be a semver string such as 0.1.0.')
  }
  const category = typeof fields.category === 'string' && fields.category.trim() !== '' ? fields.category.trim() : null
  const triggers = Array.isArray(fields.triggers)
    ? fields.triggers.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
    : []
  return { name: name.trim(), slug, description: description.trim(), version: rawVersion, category, triggers }
}

async function collectFiles(
  root: string,
  directory: string,
  limits: PackLimits,
  collected: { path: string; absolute: string; bytes: Uint8Array }[],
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
      throw new Error(`The skill exceeds the ${String(limits.maxTotalBytes)}-byte unpacked size limit.`)
    }
    if (collected.length >= limits.maxFiles) {
      throw new Error(`The skill exceeds the ${String(limits.maxFiles)}-file limit.`)
    }
    collected.push({
      path: relative(root, absolute).split(sep).join('/'),
      absolute,
      bytes: new Uint8Array(await readFile(absolute)),
    })
  }
}

/**
 * Scan collected files for high-confidence credentials.
 * @param files - file path and content pairs.
 * @returns findings that must block the publish.
 */
export function scanSecrets(files: readonly { path: string; bytes: Uint8Array }[]): SecretFinding[] {
  const findings: SecretFinding[] = []
  for (const file of files) {
    if (file.bytes.byteLength > 2 * 1024 * 1024) continue
    const text = Buffer.from(file.bytes).toString('utf8')
    for (const { pattern, label } of BLOCKING_SECRETS) {
      if (pattern.test(text)) findings.push({ file: file.path, pattern: label })
    }
  }
  return findings
}

/**
 * Build a deterministic zip for one skill directory.
 * @param directory - absolute skill directory containing `SKILL.md`.
 * @param limits - archive limits; defaults to {@link DEFAULT_LIMITS}.
 * @param overrides - slug and version replacements (chat publish path).
 * @returns the manifest, sorted file list, archive bytes, and archive hash.
 * @throws {Error} when validation, the secret scan, or a limit fails.
 */
export async function packSkill(
  directory: string,
  limits: PackLimits = DEFAULT_LIMITS,
  overrides: PackOverrides = {},
): Promise<PackedSkill> {
  const manifest = await readManifest(directory, overrides)
  const collected: { path: string; absolute: string; bytes: Uint8Array }[] = []
  const total = { bytes: 0 }
  await collectFiles(directory, directory, limits, collected, total)
  if (collected.length === 0) throw new Error('The skill directory is empty.')
  const findings = scanSecrets(collected)
  if (findings.length > 0) {
    const summary = findings.map(finding => `${finding.file} (${finding.pattern})`).join(', ')
    throw new Error(`The secret scan blocked this publish: ${summary}.`)
  }
  // Sorted insertion order and one fixed timestamp make the archive hash a
  // function of content alone.
  const zipInput: Record<string, [Uint8Array, { mtime: Date; level: 0 }]> = {}
  for (const file of collected) zipInput[file.path] = [file.bytes, { mtime: FIXED_MTIME, level: 0 }]
  const zip = zipSync(zipInput, { level: 0 })
  if (zip.byteLength > limits.maxZipBytes) {
    throw new Error(`The skill exceeds the ${String(limits.maxZipBytes)}-byte archive limit.`)
  }
  return {
    manifest,
    files: collected.map(file => file.path),
    zip,
    sha256: sha256Hex(zip),
    totalBytes: total.bytes,
  }
}

/**
 * Extract an archive below a target directory, rejecting entries that escape it.
 * @param zip - archive bytes.
 * @param target - destination directory.
 * @returns the extracted relative paths.
 * @throws {Error} when the archive is malformed or contains an unsafe path.
 */
export async function extractSkill(zip: Uint8Array, target: string): Promise<string[]> {
  const entries = unzipSync(zip)
  const written: string[] = []
  for (const [path, bytes] of Object.entries(entries)) {
    if (path.includes('..') || path.startsWith('/') || /^[A-Za-z]:/u.test(path)) {
      throw new Error(`Archive entry is not safe to extract: ${path}`)
    }
    // Some store archives include explicit directory entries (`agents/`); they
    // are created implicitly by the files beneath them. Writing one as a file
    // would make the following mkdir fail with EEXIST.
    if (path.endsWith('/') || path.endsWith('\\')) continue
    const absolute = join(target, path.split('/').join(sep))
    await mkdir(join(absolute, '..'), { recursive: true })
    await writeFile(absolute, bytes)
    written.push(path)
  }
  return written
}

/**
 * Locate the directory holding SKILL.md inside an extracted archive. Some
 * stores (SkillHub) wrap the skill in one top-level folder (`<slug>/SKILL.md`);
 * flat archives resolve to the extraction directory itself.
 * @param directory - extraction root.
 * @returns the directory containing SKILL.md, or `directory` when none is found.
 */
export async function resolveSkillRoot(directory: string): Promise<string> {
  if (existsSync(join(directory, 'SKILL.md'))) return directory
  const entries = await readdir(directory, { withFileTypes: true })
  const dirs = entries.filter(entry => entry.isDirectory())
  if (dirs.length === 1) {
    const nested = join(directory, dirs[0]!.name)
    if (existsSync(join(nested, 'SKILL.md'))) return nested
  }
  return directory
}

/**
 * Hash an existing archive for content-change detection.
 * @param zip - archive bytes.
 * @returns the lowercase SHA-256 hex digest.
 */
export function archiveHash(zip: Uint8Array): string {
  return sha256Hex(zip)
}
