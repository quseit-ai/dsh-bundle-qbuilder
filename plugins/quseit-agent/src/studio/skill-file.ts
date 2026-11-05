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

const RETRYABLE_RENAME_CODES: ReadonlySet<string> = new Set(['EPERM', 'EBUSY', 'EACCES'])

/**
 * Rename with a short backoff. Windows hands a freshly written file to the
 * AV scanner or indexer, whose transient handle makes the rename fail with
 * EPERM/EBUSY; retrying a few times clears it.
 */
async function renameWithRetry(from: string, to: string, attempts = 6): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      await rename(from, to)
      return
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code ?? ''
      if (attempt >= attempts || !RETRYABLE_RENAME_CODES.has(code)) throw error
      await new Promise(resolve => setTimeout(resolve, attempt * 40))
    }
  }
}

/**
 * Write one skill bundle without renaming a directory. Windows rejects a
 * directory rename while any handle (AV, indexer, media scanner) sits on the
 * staging directory, so the swap happens at file level instead: the new text
 * goes to `<target>/.tmp-*`, then a file rename replaces `<target>/SKILL.md`.
 * Readers only ever see the old or the new file, never a partial write.
 * @param directory - skills root.
 * @param slug - validated bundle directory name.
 * @param content - validated SKILL.md text.
 * @param overwrite - replace an existing SKILL.md instead of failing.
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
  const existed = await skillExists(directory, slug)
  if (existed && !overwrite) {
    throw new SkillFileError('name_conflict', `The skill "${slug}" already exists.`, content)
  }
  let createdTarget = false
  try {
    if (!existed) {
      await mkdir(target, { recursive: true, mode: 0o700 })
      createdTarget = true
    }
    const temp = join(target, `.tmp-${randomUUID()}`)
    try {
      await writeFile(temp, content, 'utf8')
      await renameWithRetry(temp, join(target, 'SKILL.md'))
    } catch (error) {
      await rm(temp, { force: true }).catch(() => {})
      throw error
    }
    return join(target, 'SKILL.md')
  } catch (error) {
    if (createdTarget) await rm(target, { recursive: true, force: true }).catch(() => {})
    throw error
  }
}
