import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'
import { apply as applyCarrier } from '../src/index.ts'
import {
  META_SKILL_INLINE_REFERENCES,
  buildMetaSkillGuidance,
  loadVendoredMetaSkill,
  registerVendoredMetaSkill,
  resolveVendoredMetaSkillDir,
} from '../src/shared/meta-skill.ts'
import { GENERATION_SYSTEM_PROMPT, buildGenerationSystemPrompt } from '../src/shared/prompts.ts'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
const pkgRoot = fileURLToPath(new URL('..', import.meta.url))

test('the vendored skill is part of the packaged files', () => {
  assert.ok(pkg.files.includes('skills'), 'package.json files must ship the skills directory')
  assert.ok(existsSync(join(pkgRoot, 'skills', 'yao-meta-skill', 'SKILL.md')))
  for (const name of META_SKILL_INLINE_REFERENCES) {
    assert.ok(
      existsSync(join(pkgRoot, 'skills', 'yao-meta-skill', 'references', name)),
      `inline reference ${name} is missing from the bundle`,
    )
  }
})

test('the vendored skill resolves from the src tree, not a fixed relative path', () => {
  const dir = resolveVendoredMetaSkillDir(import.meta.url)
  assert.ok(dir.endsWith(join('skills', 'yao-meta-skill')), dir)
  assert.ok(existsSync(join(dir, 'SKILL.md')))
})

test('loading splits frontmatter from the body and keeps the registry fields', () => {
  const skill = loadVendoredMetaSkill()
  assert.ok(skill !== undefined)
  assert.equal(skill.frontmatter.name, 'yao-meta-skill')
  assert.match(skill.frontmatter.description, /skill/iu)
  assert.equal(skill.content.includes('name: yao-meta-skill'), false)
  assert.match(skill.content, /^# Yao Meta Skill/u)
  assert.equal(skill.references.length, META_SKILL_INLINE_REFERENCES.length)
})

test('the guidance inlines the selected references only', () => {
  const skill = loadVendoredMetaSkill()
  const guidance = buildMetaSkillGuidance(skill)
  for (const name of META_SKILL_INLINE_REFERENCES) {
    assert.ok(guidance.includes(`### references/${name}`), `${name} is not inlined`)
  }
  assert.equal(guidance.includes('### references/telemetry-drift-method.md'), false)
  assert.ok(guidance.includes('skill-engineering-method'))
})

test('the guidance re-scopes the meta skill to a single SKILL.md', () => {
  const guidance = buildMetaSkillGuidance(loadVendoredMetaSkill())
  assert.ok(guidance.includes('本阶段只产出一个 SKILL.md'))
  assert.ok(guidance.includes('agents/interface.yaml'))
  assert.ok(guidance.includes('不要输出追问卡或覆盖率 JSON'))
  assert.ok(guidance.includes('以硬性要求为准'))
})

test('the generation system prompt keeps the hard contract first', () => {
  assert.equal(buildGenerationSystemPrompt(), GENERATION_SYSTEM_PROMPT)
  assert.equal(buildGenerationSystemPrompt('  '), GENERATION_SYSTEM_PROMPT)
  const withGuidance = buildGenerationSystemPrompt('## 规范')
  assert.ok(withGuidance.startsWith(GENERATION_SYSTEM_PROMPT))
  assert.ok(withGuidance.endsWith('## 规范'))
})

test('registration is a lowest-precedence provider carrying the packaged copy', async () => {
  const skill = loadVendoredMetaSkill()
  let provider
  const ctx = { skills: { registerProvider: (create) => { provider = create({ invalidate() {} }); return () => {} } } }
  const dispose = registerVendoredMetaSkill(ctx, skill)
  assert.equal(typeof dispose, 'function')
  assert.equal(provider.name, 'dshx-bundled-meta-skill')
  const candidates = await provider.list({ signal: undefined })
  assert.equal(candidates.length, 1)
  const candidate = candidates[0]
  // 600 = BUNDLED_SKILL_RANK, above the store provider's 300, so a user's
  // store installation wins the name whenever one exists.
  assert.equal(candidate.rank, 600)
  assert.equal(candidate.name, 'yao-meta-skill')
  assert.equal(candidate.source, 'bundled')
  assert.equal(candidate.invocation.modelInvocable, true)
  assert.equal(candidate.path, join(skill.dir, 'SKILL.md'))
  assert.deepEqual(candidate.resourceBase, { kind: 'directory', path: skill.dir })
  assert.equal(candidate.metadata.version, '1.1.0')
  assert.equal(candidate.metadata.author, 'Yao Team')
  const definition = await provider.get(candidate, { signal: undefined })
  assert.equal(definition.content, skill.content)
  assert.equal(definition.provider, 'dshx-bundled-meta-skill')
  assert.equal(definition.source, 'bundled')
})

test('the carrier row registers the provider independently of the component rows', async () => {
  const providers = []
  const ctx = {
    effect: (factory) => factory(),
    skills: { registerProvider: (create) => { providers.push(create({ invalidate() {} })); return () => {} } },
  }
  applyCarrier(ctx)
  assert.equal(providers.length, 1)
  const candidates = await providers[0].list({ signal: undefined })
  assert.equal(candidates[0].name, 'yao-meta-skill')
  assert.equal(candidates[0].rank, 600)
  const definition = await providers[0].get(candidates[0], { signal: undefined })
  assert.ok(definition.content.includes('# Yao Meta Skill'))
})
