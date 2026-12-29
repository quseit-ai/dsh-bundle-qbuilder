import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { zipSync } from 'fflate'

import { extractSkill, readManifest, resolveSkillRoot } from '../src/store/skill-pack/index.ts'
import { detectPluginManifest, extractPackage, findPackageRoot } from '../src/store/store/plugin-pack.ts'

function zip(entries) {
  const input = {}
  for (const [path, text] of Object.entries(entries)) input[path] = [Buffer.from(text), { level: 0 }]
  return zipSync(input)
}

test('a nested skill archive with explicit directory entries extracts and resolves its root', async () => {
  const archive = zip({
    'demo-skill/': '',
    'demo-skill/agents/': '',
    'demo-skill/agents/interface.yaml': 'name: demo\n',
    'demo-skill/SKILL.md': '---\nname: demo-skill\ndescription: A demo skill.\nversion: 1.0.0\n---\n\nBody.\n',
  })
  const dir = await mkdtemp(join(tmpdir(), 'dshx-skill-archive-'))
  try {
    const files = await extractSkill(archive, dir)
    assert.ok(files.includes('demo-skill/SKILL.md'))
    assert.ok(!files.includes('demo-skill/'))
    const root = await resolveSkillRoot(dir)
    assert.equal(root, join(dir, 'demo-skill'))
    const manifest = await readManifest(root)
    assert.equal(manifest.slug, 'demo-skill')
    assert.equal(manifest.version, '1.0.0')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a flat skill archive resolves its own extraction directory as the root', async () => {
  const archive = zip({
    'SKILL.md': '---\nname: flat-skill\ndescription: A flat skill.\nversion: 0.1.0\n---\n\nBody.\n',
  })
  const dir = await mkdtemp(join(tmpdir(), 'dshx-skill-flat-'))
  try {
    await extractSkill(archive, dir)
    assert.equal(await resolveSkillRoot(dir), dir)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('a nested plugin archive with explicit directory entries extracts and resolves its root', async () => {
  const archive = zip({
    'demo-plugin/': '',
    'demo-plugin/assets/': '',
    'demo-plugin/assets/icon.txt': 'icon',
    'demo-plugin/extension.json': JSON.stringify({
      id: 'demo-plugin',
      name: 'Demo Plugin',
      version: '1.0.0',
      description: 'A demo plugin.',
    }),
  })
  const dir = await mkdtemp(join(tmpdir(), 'dshx-plugin-archive-'))
  try {
    const files = await extractPackage(archive, dir)
    assert.ok(files.includes('demo-plugin/extension.json'))
    assert.ok(!files.includes('demo-plugin/'))
    const root = await findPackageRoot(dir)
    assert.equal(root, join(dir, 'demo-plugin'))
    const manifest = await detectPluginManifest(root)
    assert.equal(manifest.slug, 'demo-plugin')
    assert.equal(manifest.pluginType, 'QBUILDER')
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})
