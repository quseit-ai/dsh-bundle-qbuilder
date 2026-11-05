import assert from 'node:assert/strict'
import { mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import {
  SkillFileError, extractSkillMd, skillExists, validateSkillFile, writeSkillFile,
} from '../src/studio/skill-file.ts'

const VALID = '---\nname: compile-skill\ndescription: 把对话编译成技能。\nwhenToUse: 用户想创建技能时\n---\n\n# Compile Skill\n\n## Verification\n- [ ] 通过\n'

test('a markdown fence is stripped', () => {
  assert.equal(extractSkillMd('```markdown\n' + VALID + '```\n'), VALID.trim())
  assert.equal(extractSkillMd('```\n' + VALID + '```'), VALID.trim())
  assert.equal(extractSkillMd(VALID), VALID.trim())
})

test('valid frontmatter parses and the slug defaults to name', () => {
  const parsed = validateSkillFile(VALID)
  assert.equal(parsed.slug, 'compile-skill')
  assert.equal(parsed.frontmatter.description, '把对话编译成技能。')
  assert.equal(parsed.frontmatter.whenToUse, '用户想创建技能时')
  assert.ok(parsed.body.includes('# Compile Skill'))
})

test('a slug hint wins over the frontmatter name', () => {
  assert.equal(validateSkillFile(VALID, 'other-slug').slug, 'other-slug')
})

test('missing or invalid frontmatter is rejected with a stable code', () => {
  assert.throws(() => validateSkillFile('# no frontmatter'), (error) => {
    assert.ok(error instanceof SkillFileError)
    assert.equal(error.code, 'invalid_frontmatter')
    return true
  })
  assert.throws(
    () => validateSkillFile('---\nname: Bad Name\ndescription: x\n---\nbody'),
    error => error instanceof SkillFileError && error.code === 'invalid_slug',
  )
  assert.throws(
    () => validateSkillFile('---\nname: ok\n---\nbody'),
    error => error instanceof SkillFileError && error.code === 'invalid_frontmatter',
  )
})

test('an over-long description is rejected', () => {
  const long = 'a'.repeat(1025)
  assert.throws(
    () => validateSkillFile(`---\nname: ok\ndescription: ${long}\n---\nbody`),
    error => error.code === 'invalid_frontmatter',
  )
})

test('an over-size file is rejected', () => {
  const huge = VALID + 'x'.repeat(256 * 1024)
  assert.throws(() => validateSkillFile(huge), error => error.code === 'skill_too_large')
})

test('writing lands SKILL.md and refuses to overwrite by default', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-skill-'))
  try {
    const path = await writeSkillFile(root, 'compile-skill', VALID, false)
    assert.equal(path, join(root, 'compile-skill', 'SKILL.md'))
    assert.equal(await readFile(path, 'utf8'), VALID)
    assert.equal(await skillExists(root, 'compile-skill'), true)
    await assert.rejects(
      () => writeSkillFile(root, 'compile-skill', VALID, false),
      error => error instanceof SkillFileError && error.code === 'name_conflict',
    )
    await writeFile(join(root, 'compile-skill', 'extra.txt'), 'old')
    await writeSkillFile(root, 'compile-skill', VALID.replace('Compile Skill', 'Updated Skill'), true)
    assert.ok((await readFile(path, 'utf8')).includes('Updated Skill'))
    const entries = await readdir(root)
    assert.equal(
      entries.some(entry => entry.startsWith('.bak-') || entry.startsWith('.tmp-')),
      false,
      `staging entries were left behind: ${entries.join(', ')}`,
    )
    const bundleEntries = await readdir(join(root, 'compile-skill'))
    assert.equal(
      bundleEntries.some(entry => entry.startsWith('.tmp-')),
      false,
      `staging files were left behind in the bundle: ${bundleEntries.join(', ')}`,
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('writing rejects a path-traversal slug', async () => {
  const root = await mkdtemp(join(tmpdir(), 'studio-skill-'))
  try {
    await assert.rejects(
      () => writeSkillFile(root, '../escape', VALID, false),
      error => error instanceof SkillFileError && error.code === 'invalid_slug',
    )
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
