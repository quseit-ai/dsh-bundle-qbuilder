import { randomUUID } from 'node:crypto'
import { mkdir, rm, rename, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { load } from 'js-yaml'

export const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{0,63}$/u
export const MAX_SKILL_FILE_BYTES = 256 * 1024
export const MAX_DESCRIPTION_CHARS = 1024

/** A compile-stage failure carrying a stable wire code. */
export class SkillFileError extends Error {
  readonly code: string
  readonly raw: string | undefined

  constructor(code: string, message: string, raw?: string) {
    super(message)
    this.name = 'SkillFileError'
    this.code = code
    this.raw = raw
  }
}

export interface SkillFrontmatter {
  name: string
  description: string
  whenToUse?: string
  metadata?: Record<string, unknown>
}

export interface ParsedSkillFile {
  slug: string
  frontmatter: SkillFrontmatter
  body: string
  content: string
}

/**
 * Strip an optional markdown code fence models wrap the file in. Handles
 * ```markdown and bare ``` openers and a trailing fence.
 */
export function extractSkillMd(text: string): string {
  const trimmed = text.replace(/^\uFEFF/u, '').trim()
  const fenced = /^```[a-zA-Z]*\r?\n([\s\S]*?)\r?\n?```$/u.exec(trimmed)
  return (fenced === null ? trimmed : fenced[1]).trim()
}

function splitFrontmatter(text: string): { yaml: string; body: string } | null {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/u.exec(text)
  return match === null ? null : { yaml: match[1], body: match[2] }
}

/**
 * Parse and validate one generated SKILL.md. The frontmatter `name` is held to
 * the slug rule; `description` is required and bounded.
 * @param text - raw or fenced generated content.
 * @param slugHint - directory slug chosen by the caller; defaults to `name`.
 * @param maxBytes - size bound; defaults to {@link MAX_SKILL_FILE_BYTES}.
 * @returns the parsed file and its resolved slug.
 * @throws {SkillFileError} with `skill_too_large`, `invalid_frontmatter`, or
 * `invalid_slug`.
 */
export function validateSkillFile(
  text: string,
  slugHint?: string,
  maxBytes = MAX_SKILL_FILE_BYTES,
): ParsedSkillFile {
  const content = extractSkillMd(text)
  if (Buffer.byteLength(content, 'utf8') > maxBytes) {
    throw new SkillFileError('skill_too_large', `SKILL.md exceeds ${String(maxBytes)} bytes.`, content)
  }
  const split = splitFrontmatter(content)
  if (split === null) {
    throw new SkillFileError('invalid_frontmatter', 'SKILL.md must start with a YAML frontmatter block.', content)
  }
  let parsed: unknown
  try {
    parsed = load(split.yaml)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    throw new SkillFileError('invalid_frontmatter', `Frontmatter is not valid YAML: ${message}`, content)
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new SkillFileError('invalid_frontmatter', 'Frontmatter must be a YAML object.', content)
  }
  const record = parsed as Record<string, unknown>
  const name = typeof record.name === 'string' ? record.name.trim() : ''
  const description = typeof record.description === 'string' ? record.description.trim() : ''
  if (name === '') {
    throw new SkillFileError('invalid_frontmatter', 'Frontmatter must carry a name.', content)
  }
  if (description === '') {
    throw new SkillFileError('invalid_frontmatter', 'Frontmatter must carry a description.', content)
  }
  if (description.length > MAX_DESCRIPTION_CHARS) {
    throw new SkillFileError('invalid_frontmatter', `description exceeds ${String(MAX_DESCRIPTION_CHARS)} characters.`, content)
  }
  if (!SLUG_PATTERN.test(name)) {
    throw new SkillFileError('invalid_slug', 'Frontmatter name must be lowercase letters, digits, and hyphens (max 64).', content)
  }
  const slug = slugHint ?? name
  if (!SLUG_PATTERN.test(slug)) {
    throw new SkillFileError('invalid_slug', 'The skill slug must be lowercase letters, digits, and hyphens (max 64).', content)
  }
  const whenToUse = typeof record.whenToUse === 'string' && record.whenToUse.trim() !== ''
    ? record.whenToUse.trim()
    : undefined
  const metadata = typeof record.metadata === 'object' && record.metadata !== null && !Array.isArray(record.metadata)
    ? record.metadata as Record<string, unknown>
    : undefined
  return {
    slug,
    frontmatter: { name, description, ...whenToUse === undefined ? {} : { whenToUse }, ...metadata === undefined ? {} : { metadata } },
    body: split.body,
    content,
  }
}

/** Whether `<directory>/<slug>` already exists. */
export async function skillExists(directory: string, slug: string): Promise<boolean> {
  try {
    await stat(join(directory, slug))
    return true
  } catch {
    return false
  }
}

/**
 * Atomically replace one skill bundle directory: write into `.tmp-*`, move any
 * existing bundle to `.bak-*`, swap the new bundle into place, and clean the
 * temp directory on any failure. A failed swap restores the previous bundle.
 * @param directory - skills root.
 * @param slug - validated bundle directory name.
 * @param content - validated SKILL.md text.
 * @param overwrite - replace an existing bundle instead of failing.
 * @returns the absolute SKILL.md path.
 */
export async function writeSkillFile(
  directory: string,
  slug: string,
  content: string,
  overwrite: boolean,
): Promise<string> {
  if (!SLUG_PATTERN.test(slug)) {
    throw new SkillFileError('invalid_slug', 'The skill slug must be lowercase letters, digits, and hyphens (max 64).', content)
  }
  await mkdir(directory, { recursive: true })
  const target = join(directory, slug)
  const temp = join(directory, `.tmp-${randomUUID()}`)
  await mkdir(temp, { recursive: true, mode: 0o700 })
  try {
    await writeFile(join(temp, 'SKILL.md'), content, 'utf8')
    const exists = await skillExists(directory, slug)
    if (exists && !overwrite) {
      throw new SkillFileError('name_conflict', `The skill "${slug}" already exists.`, content)
    }
    const backup = join(directory, `.bak-${randomUUID()}`)
    let movedExisting = false
    try {
      if (exists) {
        await rename(target, backup)
        movedExisting = true
      }
      await rename(temp, target)
    } catch (error) {
      if (movedExisting) {
        await rename(backup, target).catch(() => {})
      }
      throw error
    }
    if (movedExisting) {
      await rm(backup, { recursive: true, force: true }).catch(() => {})
    }
    return join(target, 'SKILL.md')
  } catch (error) {
    await rm(temp, { recursive: true, force: true })
    throw error
  }
}
