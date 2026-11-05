import assert from 'node:assert/strict'
import { test } from 'node:test'

import { SaasError } from '../src/store/skill-pack/index.ts'
import { ContentChangedError } from '../src/store/agent-space/push.ts'
import { registerStoreCommands } from '../src/store/store/commands.ts'
import { registerAgentSpaceCommands } from '../src/store/agent-space/commands.ts'

const SIGNAL = new AbortController().signal
const HUB = 'quseit-skill-publish-to-hub'
const SPACE = 'quseit-skill-publish-to-space'

/** One locally-authored skill as `ctx.skills.list` reports it. */
const LOCAL_SKILL = {
  name: 'PDF Report',
  description: 'Build a PDF report.',
  path: '/skills/pdf-report/SKILL.md',
  source: 'user-dsh',
  provider: 'local',
  invocation: { modelInvocable: true, userInvocable: true },
}

/** The bundle preview both surfaces would return for `LOCAL_SKILL`. */
const PREVIEW = {
  manifest: {
    name: 'PDF Report',
    slug: 'pdf-report',
    description: 'Build a PDF report.',
    version: '0.1.0',
    category: 'documents',
    triggers: [],
  },
  files: ['SKILL.md', 'scripts/build.py'],
  sha256: 'hash-preview',
  totalBytes: 2048,
  zipBytes: 1024,
}

/** A command definition registry that records what a plugin registers. */
function commandRegistry(definitions) {
  return {
    register(definition) {
      definitions.set(definition.name, definition)
      return () => definitions.delete(definition.name)
    },
  }
}

/**
 * Build a store-command context and the store internals it shares with tools.
 * @param options - catalog, publish failure, and platform rows.
 */
function storeHarness(options = {}) {
  const definitions = new Map()
  const calls = { preview: [], publish: [], requests: [], lookups: [] }
  const ctx = {
    commands: commandRegistry(definitions),
    skills: {
      async list(lookup) {
        calls.lookups.push(lookup)
        return options.skills ?? [LOCAL_SKILL]
      },
    },
    workingDirectory: { async ensure() { return '/work/project' } },
    logger: { warn() {} },
  }
  const deps = {
    client: {
      async request(method, path) {
        calls.requests.push([method, path])
        if (path === '/api/v1/skills/mine') return { items: [{ id: 'sk-1', slug: 'pdf-report' }] }
        return {}
      },
    },
    email: () => 'dev@example.com',
    previewSkill: async (dir, overrides) => {
      calls.preview.push([dir, overrides])
      return PREVIEW
    },
    publishSkill: async (dir, hash, overrides, signal) => {
      calls.publish.push({ dir, hash, overrides, signal })
      if (options.publishError !== undefined) throw options.publishError
      return { skillId: 'sk-1', version: PREVIEW.manifest.version, sha256: hash, status: 'IN_REVIEW' }
    },
    installSkill: async () => { throw new Error('unexpected install') },
    uninstallSkill: async () => { throw new Error('unexpected uninstall') },
    installedRecords: async () => [],
  }
  registerStoreCommands(ctx, deps)
  return { definitions, calls }
}

/**
 * Build an AgentSpace-command context and the push internals it shares with tools.
 * @param options - catalog and push failure.
 */
function spaceHarness(options = {}) {
  const definitions = new Map()
  const calls = { preview: [], push: [], lookups: [] }
  const ctx = {
    commands: commandRegistry(definitions),
    skills: {
      async list(lookup) {
        calls.lookups.push(lookup)
        return options.skills ?? [LOCAL_SKILL]
      },
    },
    workingDirectory: { async ensure() { return '/work/project' } },
    logger: { warn() {} },
  }
  const deps = {
    previewLocal: async (dir, overrides) => {
      calls.preview.push([dir, overrides])
      return PREVIEW
    },
    pushLocal: async (dir, hash, overrides, signal) => {
      calls.push.push({ dir, hash, overrides, signal })
      if (options.pushError !== undefined) throw options.pushError
      return { ...PREVIEW, status: 'pushed' }
    },
  }
  registerAgentSpaceCommands(ctx, deps)
  return { definitions, calls }
}

/** Invoke one registered command the way the host executor would. */
function run(definitions, name, rawInput) {
  return definitions.get(name).handler({
    commandId: 'cmd-1',
    agent: { id: 'agent-1' },
    rawInput,
    attachments: [],
    signal: SIGNAL,
  })
}

// ── registration ───────────────────────────────────────────────────────────

test('registerStoreCommands registers the hub command and disposes it', () => {
  const definitions = new Map()
  const dispose = registerStoreCommands({
    commands: commandRegistry(definitions),
    skills: { list: async () => [] },
    logger: { warn() {} },
  }, {
    client: { request: async () => ({}) },
    email: () => null,
    previewSkill: async () => PREVIEW,
    publishSkill: async () => PREVIEW,
    installSkill: async () => PREVIEW,
    uninstallSkill: async () => {},
    installedRecords: async () => [],
  })
  assert.deepEqual([...definitions.keys()], [HUB])
  dispose()
  assert.equal(definitions.size, 0)
})

test('registerAgentSpaceCommands registers the space command and disposes it', () => {
  const definitions = new Map()
  const dispose = registerAgentSpaceCommands({
    commands: commandRegistry(definitions),
    skills: { list: async () => [] },
    logger: { warn() {} },
  }, {
    previewLocal: async () => PREVIEW,
    pushLocal: async () => PREVIEW,
  })
  assert.deepEqual([...definitions.keys()], [SPACE])
  dispose()
  assert.equal(definitions.size, 0)
})

// ── /quseit-skill-publish-to-hub ───────────────────────────────────────────

test('a bare hub command lists publishable local skills without packing', async () => {
  const { definitions, calls } = storeHarness()
  const result = await run(definitions, HUB, '')
  assert.equal(result.kind, 'success')
  assert.match(result.text, /PDF Report/u)
  assert.equal(calls.preview.length, 0)
  assert.equal(calls.publish.length, 0)
})

test('a hub skill name without --yes previews and never uploads', async () => {
  const { definitions, calls } = storeHarness()
  const result = await run(definitions, HUB, ' pdf-report')
  assert.equal(result.kind, 'success')
  assert.equal(calls.preview.length, 1)
  assert.equal(calls.publish.length, 0)
  assert.match(result.text, /hash-preview/u)
  assert.match(result.text, /--yes/u)
})

test('--yes uploads the previewed archive to the store', async () => {
  const { definitions, calls } = storeHarness()
  const result = await run(definitions, HUB, ' pdf-report --yes')
  assert.equal(result.kind, 'success')
  assert.equal(calls.publish.length, 1)
  assert.equal(calls.publish[0].hash, 'hash-preview')
  assert.match(result.text, /IN_REVIEW/u)
})

test('--slug and --version reach the archive overrides', async () => {
  const { definitions, calls } = storeHarness()
  await run(definitions, HUB, ' pdf-report --slug=report-en --version=9.9.9')
  assert.deepEqual(calls.preview[0][1], { slug: 'report-en', version: '9.9.9' })
})

test('--submit-review without --yes changes nothing', async () => {
  const { definitions, calls } = storeHarness()
  const result = await run(definitions, HUB, ' pdf-report --submit-review')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /--yes/u)
  assert.equal(calls.requests.length, 0)
})

test('--submit-review --yes posts the existing upload to review', async () => {
  const { definitions, calls } = storeHarness()
  const result = await run(definitions, HUB, ' pdf-report --submit-review --yes')
  assert.equal(result.kind, 'success')
  assert.deepEqual(calls.requests.at(-1), ['POST', '/api/v1/skills/sk-1/submit_review'])
})

test('an unresolvable skill is an error and never reaches the platform', async () => {
  const { definitions, calls } = storeHarness({ skills: [] })
  const result = await run(definitions, HUB, ' missing --yes')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /No locally-authored skills/u)
  assert.equal(calls.publish.length, 0)
})

test('a failed upload is reported as a command error', async () => {
  const { definitions } = storeHarness({
    publishError: new SaasError(401, 'saas_account_unlinked', 'not linked'),
  })
  const result = await run(definitions, HUB, ' pdf-report --yes')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /sign in to the skill store/u)
})

// ── /quseit-skill-publish-to-space ─────────────────────────────────────────

test('a bare space command lists publishable local skills without packing', async () => {
  const { definitions, calls } = spaceHarness()
  const result = await run(definitions, SPACE, '')
  assert.equal(result.kind, 'success')
  assert.match(result.text, /PDF Report/u)
  assert.equal(calls.preview.length, 0)
})

test('a space skill name without --yes previews and never pushes', async () => {
  const { definitions, calls } = spaceHarness()
  const result = await run(definitions, SPACE, ' pdf-report')
  assert.equal(result.kind, 'success')
  assert.equal(calls.preview.length, 1)
  assert.equal(calls.push.length, 0)
  assert.match(result.text, /--yes/u)
})

test('--yes pushes the previewed archive to AgentSpace', async () => {
  const { definitions, calls } = spaceHarness()
  const result = await run(definitions, SPACE, ' pdf-report --yes')
  assert.equal(result.kind, 'success')
  assert.equal(calls.push.length, 1)
  assert.equal(calls.push[0].hash, 'hash-preview')
  assert.match(result.text, /pushed/u)
})

test('a changed archive is reported as a space command error', async () => {
  const { definitions } = spaceHarness({ pushError: new ContentChangedError() })
  const result = await run(definitions, SPACE, ' pdf-report --yes')
  assert.equal(result.kind, 'error')
  assert.match(result.text, /changed after preview/u)
})
