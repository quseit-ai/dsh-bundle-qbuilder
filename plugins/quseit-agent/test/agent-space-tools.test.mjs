import assert from 'node:assert/strict'
import { test } from 'node:test'

import { SaasError } from '../src/store/skill-pack/index.ts'
import { ContentChangedError } from '../src/store/agent-space/push.ts'
import { registerAgentSpaceTools } from '../src/store/agent-space/tools.ts'

const SIGNAL = new AbortController().signal

/** One locally-authored skill as `ctx.skills.list` reports it. */
const LOCAL_SKILL = {
  name: 'PDF Report',
  description: 'Build a PDF report.',
  path: '/skills/pdf-report/SKILL.md',
  source: 'user-dsh',
  provider: 'local',
  invocation: { modelInvocable: true, userInvocable: true },
}

/** The bundle `previewLocal` would return for `LOCAL_SKILL`. */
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

/**
 * Build a context, deps, and the registered tool definition.
 * @param options - approval service, skills, and deps overrides.
 */
function harness(options = {}) {
  const defs = new Map()
  const calls = {
    preview: [], push: [], warnings: [],
    lookups: [], workingDirectories: [],
  }
  const ctx = {
    tools: {
      register(definition) {
        defs.set(definition.name, definition)
        return () => defs.delete(definition.name)
      },
    },
    skills: {
      async list(lookup) {
        calls.lookups.push(lookup)
        // The real registry is layered: `globalSkills` is what a lookup with no
        // scope sees (nothing on an install whose skills are agent-scoped).
        if (lookup?.scope === undefined && options.globalSkills !== undefined) return options.globalSkills
        return options.skills ?? [LOCAL_SKILL]
      },
    },
    workingDirectory: {
      async ensure(agent, signal) {
        calls.workingDirectories.push([agent, signal])
        return options.cwd ?? '/work/project'
      },
    },
    get(name) {
      return name === 'approval' ? options.approval : undefined
    },
    logger: { warn: (...args) => calls.warnings.push(args.join(' ')) },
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
    ...options.deps,
  }
  registerAgentSpaceTools(ctx, deps)
  return { defs, deps, calls }
}

/** One approval service that records its requests in `requests` and answers `outcome`. */
function answerer(outcome, requests, error) {
  return {
    async request(request) {
      requests.push(request)
      if (error !== undefined) throw error
      return outcome
    },
  }
}

const EXEC = { agent: { id: 'agent-1' }, callId: 'call-1', signal: SIGNAL }
const TOOL = 'publish_skill_to_agentspace'

// ── registration ───────────────────────────────────────────────────────────

test('registerAgentSpaceTools registers the tool and disposes it', () => {
  const registered = new Map()
  const ctx = {
    tools: {
      register: definition => {
        registered.set(definition.name, definition)
        return () => registered.delete(definition.name)
      },
    },
    skills: { list: async () => [] },
    get: () => undefined,
    logger: { warn() {} },
  }
  const dispose = registerAgentSpaceTools(ctx, { previewLocal: async () => PREVIEW, pushLocal: async () => PREVIEW })
  assert.deepEqual([...registered.keys()], [TOOL])
  dispose()
  assert.equal(registered.size, 0)
})

// ── preview ────────────────────────────────────────────────────────────────

test('preview discovers the agent-scoped catalog and reports the archive without pushing', async () => {
  const { defs, calls } = harness({ globalSkills: [] })
  const result = await defs.get(TOOL).execute({ action: 'preview', skill_name: 'PDF Report' }, EXEC)

  assert.equal(result.ok, true)
  assert.deepEqual(result.skill, { name: 'PDF Report', slug: 'pdf-report', version: '0.1.0' })
  assert.deepEqual(result.preview, {
    fileCount: 2,
    totalBytes: 2048,
    zipBytes: 1024,
    sha256: 'hash-preview',
    files: ['SKILL.md', 'scripts/build.py'],
  })
  assert.match(result.note, /PRIVATE AgentSpace library/u)
  assert.equal(calls.lookups.length, 1)
  assert.equal(calls.lookups[0].scope, EXEC.agent)
  assert.equal(calls.lookups[0].cwd, '/work/project')
  assert.equal(calls.lookups[0].signal, SIGNAL)
  assert.deepEqual(calls.workingDirectories, [[EXEC.agent, SIGNAL]])
  assert.deepEqual(calls.preview, [['/skills/pdf-report', {}]])
  assert.deepEqual(calls.push, [])
})

test('preview passes slug and version overrides to the packer', async () => {
  const { defs, calls } = harness()
  const result = await defs.get(TOOL).execute(
    { action: 'preview', skill_name: 'PDF Report', slug: 'pdf-report-en', version: '2.0.0' },
    EXEC,
  )

  assert.equal(result.ok, true)
  assert.deepEqual(calls.preview, [['/skills/pdf-report', { slug: 'pdf-report-en', version: '2.0.0' }]])
})

test('an ambiguous name lists the candidates instead of guessing', async () => {
  const { defs, calls } = harness({
    skills: [
      LOCAL_SKILL,
      { ...LOCAL_SKILL, name: 'PDF Report Pro', path: '/skills/pdf-report-pro/SKILL.md' },
    ],
  })
  const result = await defs.get(TOOL).execute({ action: 'preview', skill_name: 'pdf' }, EXEC)

  assert.equal(result.ok, false)
  assert.match(result.error, /matches more than one local skill/u)
  assert.equal(calls.preview.length, 0)
})

test('store-installed and bundled skills are not publishable', async () => {
  const { defs } = harness({
    skills: [
      { ...LOCAL_SKILL, provider: 'dshx-skill-store' },
      { ...LOCAL_SKILL, name: 'Bundled', source: 'bundled', path: '/bundle/SKILL.md' },
    ],
  })
  const result = await defs.get(TOOL).execute({ action: 'preview', skill_name: 'anything' }, EXEC)

  assert.equal(result.ok, false)
  assert.match(result.error, /No locally-authored skills/u)
})

// ── push ───────────────────────────────────────────────────────────────────

test('push asks for confirmation, then pushes the reviewed archive hash', async () => {
  const approvals = []
  const { defs, calls } = harness({ approval: answerer('allowed-once', approvals) })
  const result = await defs.get(TOOL).execute({ action: 'push', skill_name: 'PDF Report', slug: 'pdf-report' }, EXEC)

  assert.equal(result.ok, true)
  assert.deepEqual(result.pushed, { slug: 'pdf-report', version: '0.1.0', status: 'pushed' })
  assert.match(result.note, /private AgentSpace library/u)
  assert.equal(approvals.length, 1)
  assert.equal(approvals[0].toolName, TOOL)
  assert.equal(approvals[0].callId, 'call-1')
  assert.match(approvals[0].displayReason.en, /private library/iu)
  assert.match(approvals[0].displayReason.zh, /智空间/u)
  assert.deepEqual(calls.push, [{
    dir: '/skills/pdf-report',
    hash: 'hash-preview',
    overrides: { slug: 'pdf-report' },
    signal: SIGNAL,
  }])
})

test('a rejected card pushes nothing', async () => {
  const approvals = []
  const { defs, calls } = harness({ approval: answerer('rejected', approvals) })
  const result = await defs.get(TOOL).execute({ action: 'push', skill_name: 'PDF Report' }, EXEC)

  assert.equal(result.ok, false)
  assert.equal(result.cancelled, true)
  assert.match(result.error, /nothing was pushed/u)
  assert.equal(calls.push.length, 0)
})

test('a missing approval service fails closed', async () => {
  const { defs, calls } = harness()
  const result = await defs.get(TOOL).execute({ action: 'push', skill_name: 'PDF Report' }, EXEC)

  assert.equal(result.ok, false)
  assert.equal(result.cancelled, true)
  assert.match(result.error, /No approval service/u)
  assert.equal(calls.push.length, 0)
})

test('an agent-less call fails closed', async () => {
  const { defs, calls } = harness()
  const result = await defs.get(TOOL).execute({ action: 'push', skill_name: 'PDF Report' }, { callId: 'c', signal: SIGNAL })

  assert.equal(result.ok, false)
  assert.equal(result.cancelled, true)
  assert.match(result.error, /no agent session/u)
  assert.equal(calls.push.length, 0)
})

test('a preview hash that no longer matches refuses with a re-preview message', async () => {
  const { defs } = harness({
    approval: answerer('allowed-once', []),
    pushError: new ContentChangedError(),
  })
  const result = await defs.get(TOOL).execute({ action: 'push', skill_name: 'PDF Report' }, EXEC)

  assert.equal(result.ok, false)
  assert.match(result.error, /changed after preview/u)
})

test('an unlinked platform account is explained, not leaked', async () => {
  const { defs } = harness({
    approval: answerer('allowed-once', []),
    pushError: new SaasError(401, 'saas_account_unlinked', 'raw detail'),
  })
  const result = await defs.get(TOOL).execute({ action: 'push', skill_name: 'PDF Report' }, EXEC)

  assert.equal(result.ok, false)
  assert.match(result.error, /No AgentSpace account is linked/u)
  assert.doesNotMatch(result.error, /raw detail/u)
})
