import assert from 'node:assert/strict'
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { SaasError } from '../src/store/skill-pack/index.ts'
import { registerStoreTools } from '../src/store/store/tools.ts'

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

/** The bundle `previewSkill` would return for `LOCAL_SKILL`. */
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

/** One library row. */
function row(overrides = {}) {
  return {
    id: 'sk-1',
    slug: 'pdf-report',
    name: 'PDF Report',
    description: 'Build a PDF report.',
    version: '0.1.0',
    category: 'documents',
    tags: [],
    triggers: [],
    pricing_tier: 'FREE',
    price_pts: 0,
    ...overrides,
  }
}

/** A client that answers the library and the owned-skill listing. */
function fakeClient({ library = [row()], mine = [] } = {}) {
  const requests = []
  return {
    requests,
    async request(method, path) {
      requests.push([method, path])
      if (path === '/api/v1/skills/library') return { items: library }
      if (path === '/api/v1/skills/mine') return { items: mine }
      return {}
    },
  }
}

/**
 * Build a context, deps, and the two registered tool definitions.
 * @param options - approval service, skills, client, records, and deps overrides.
 */
function harness(options = {}) {
  const defs = new Map()
  const calls = {
    approvals: [], preview: [], publish: [], install: [], uninstall: [], warnings: [],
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
    client: options.client ?? fakeClient(),
    email: () => 'dev@example.com',
    previewSkill: async (dir, overrides) => {
      calls.preview.push([dir, overrides])
      return PREVIEW
    },
    publishSkill: async (dir, hash, overrides, signal) => {
      calls.publish.push({ dir, hash, overrides, signal })
      return { skillId: 'sk-1', version: PREVIEW.manifest.version, sha256: hash, status: 'IN_REVIEW' }
    },
    installSkill: async (id, version, signal) => {
      calls.install.push({ id, version, signal })
      return { installed: 'pdf-report', version, sha256: 'hash-zip' }
    },
    uninstallSkill: async slug => { calls.uninstall.push(slug) },
    installedRecords: async () => options.records ?? [],
    ...options.deps,
  }
  registerStoreTools(ctx, deps)
  return { defs, deps, calls }
}

/** One approval service that records its requests and answers `outcome`. */
function answerer(outcome, calls, error) {
  return {
    async request(request) {
      calls.approvals.push(request)
      if (error !== undefined) throw error
      return outcome
    },
  }
}

const EXEC = { agent: { id: 'agent-1' }, callId: 'call-1', signal: SIGNAL }

// ── registration ───────────────────────────────────────────────────────────

test('registerStoreTools registers both tools and disposes both', () => {
  const registered = new Map()
  const ctx = {
    tools: { register: definition => { registered.set(definition.name, definition); return () => registered.delete(definition.name) } },
    skills: { list: async () => [] },
    get: () => undefined,
    logger: { warn() {} },
  }
  const dispose = registerStoreTools(ctx, harness().deps)
  assert.deepEqual([...registered.keys()].sort(), ['publish_skill_to_store', 'skill_market'])
  dispose()
  assert.equal(registered.size, 0)
})

// ── publish_skill_to_store ─────────────────────────────────────────────────

test('publish fails closed when no approval service is composed', async () => {
  const { defs, calls } = harness()
  const result = await defs.get('publish_skill_to_store').execute(
    { action: 'publish', skill_name: 'PDF Report' },
    EXEC,
  )
  assert.equal(result.ok, false)
  assert.equal(result.cancelled, true)
  assert.match(result.error, /Skill Store settings section/u)
  assert.equal(calls.publish.length, 0)
})

test('publish fails closed without an agent session', async () => {
  const { defs, calls } = harness({ approval: { request: async () => 'allowed-once' } })
  const result = await defs.get('publish_skill_to_store').execute(
    { action: 'publish', skill_name: 'pdf-report' },
    { callId: 'call-1', signal: SIGNAL },
  )
  assert.equal(result.ok, false)
  assert.match(result.error, /no agent session/u)
  assert.equal(calls.publish.length, 0)
})

test('publish treats the never policy (rejected) as a denial', async () => {
  const calls = { approvals: [] }
  const { defs } = harness({ approval: answerer('rejected', calls) })
  const result = await defs.get('publish_skill_to_store').execute(
    { action: 'publish', skill_name: 'pdf-report' },
    EXEC,
  )
  assert.equal(result.ok, false)
  assert.equal(result.cancelled, true)
  assert.match(result.error, /did not confirm/u)
  assert.equal(calls.approvals.length, 1)
})

test('publish raises one bilingual card naming the archive before uploading', async () => {
  const calls = { approvals: [] }
  const { defs, calls: toolCalls } = harness({ approval: answerer('allowed-once', calls) })
  await defs.get('publish_skill_to_store').execute({ action: 'publish', skill_name: 'pdf-report' }, EXEC)
  const request = calls.approvals[0]
  assert.equal(request.toolName, 'publish_skill_to_store')
  assert.equal(request.callId, 'call-1')
  assert.equal(request.reason, request.displayReason.en)
  assert.match(request.displayReason.en, /PDF Report → pdf-report · v0\.1\.0/u)
  assert.match(request.displayReason.zh, /发布技能到技能商店/u)
  assert.equal(toolCalls.preview.length, 1)
})

test('publish uploads only after allowed-once, with the preview hash', async () => {
  const calls = { approvals: [] }
  const { defs, calls: toolCalls } = harness({ approval: answerer('allowed-once', calls) })
  const result = await defs.get('publish_skill_to_store').execute(
    { action: 'publish', skill_name: 'PDF Report', slug: 'pdf-report', version: '1.0.0' },
    EXEC,
  )
  assert.equal(result.ok, true)
  assert.deepEqual(result.published, { skillId: 'sk-1', version: '0.1.0', sha256: 'hash-preview', status: 'IN_REVIEW' })
  assert.match(result.note, /waiting for review/u)
  assert.equal(toolCalls.publish.length, 1)
  const upload = toolCalls.publish[0]
  assert.equal(upload.dir, '/skills/pdf-report')
  assert.equal(upload.hash, 'hash-preview')
  assert.deepEqual(upload.overrides, { slug: 'pdf-report', version: '1.0.0' })
  assert.equal(upload.signal, SIGNAL)
})

test('preview is a dry run: no card, no upload', async () => {
  const calls = { approvals: [] }
  const { defs, calls: toolCalls } = harness({ approval: answerer('allowed-once', calls) })
  const result = await defs.get('publish_skill_to_store').execute(
    { action: 'preview', skill_name: 'pdf-report' },
    EXEC,
  )
  assert.equal(result.ok, true)
  assert.deepEqual(result.preview, {
    fileCount: 2,
    totalBytes: 2048,
    zipBytes: 1024,
    sha256: 'hash-preview',
    files: ['SKILL.md', 'scripts/build.py'],
  })
  assert.equal(calls.approvals.length, 0)
  assert.equal(toolCalls.publish.length, 0)
})

test('publish reports an unknown local skill with the available names', async () => {
  const { defs, calls } = harness()
  const result = await defs.get('publish_skill_to_store').execute(
    { action: 'publish', skill_name: 'kubernetes' },
    EXEC,
  )
  assert.equal(result.ok, false)
  assert.match(result.error, /No local skill matching 'kubernetes'/u)
  assert.match(result.error, /PDF Report/u)
  assert.equal(calls.preview.length, 0)
})

test('publish discovers the agent-scoped catalog, not the empty global layer', async () => {
  const { defs, calls } = harness({ globalSkills: [] })
  const result = await defs.get('publish_skill_to_store').execute(
    { action: 'preview', skill_name: 'PDF Report' },
    EXEC,
  )
  assert.equal(result.ok, true)
  assert.equal(calls.lookups.length, 1)
  assert.equal(calls.lookups[0].scope, EXEC.agent)
  assert.equal(calls.lookups[0].cwd, '/work/project')
  assert.equal(calls.lookups[0].signal, SIGNAL)
  assert.deepEqual(calls.workingDirectories, [[EXEC.agent, SIGNAL]])
})

test('publish excludes store-installed and bundled skills from the local catalog', async () => {
  const { defs } = harness({
    skills: [
      { ...LOCAL_SKILL, name: 'store-skill', path: '/store/store-skill/SKILL.md', provider: 'dshx-skill-store' },
      { ...LOCAL_SKILL, name: 'bundled-skill', path: '/bundled/bundled-skill/SKILL.md', source: 'bundled' },
    ],
  })
  const result = await defs.get('publish_skill_to_store').execute(
    { action: 'preview', skill_name: 'store-skill' },
    EXEC,
  )
  assert.equal(result.ok, false)
  assert.match(result.error, /No locally-authored skills/u)
})

test('submit_review requires an upload on the platform', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dshx-store-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = join(root, 'pdf-report')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'SKILL.md'), '---\nname: pdf-report\ndescription: Build a PDF report.\n---\nBody.\n')
  const calls = { approvals: [] }
  const { defs } = harness({
    skills: [{ ...LOCAL_SKILL, name: 'pdf-report', path: join(dir, 'SKILL.md') }],
    approval: answerer('allowed-once', calls),
    client: fakeClient({ mine: [] }),
  })
  const result = await defs.get('publish_skill_to_store').execute(
    { action: 'submit_review', skill_name: 'pdf-report' },
    EXEC,
  )
  assert.equal(result.ok, false)
  assert.match(result.error, /has no upload on the platform yet/u)
  assert.equal(calls.approvals.length, 0)
})

test('submit_review re-sends a DRAFT behind its own card', async t => {
  const root = await mkdtemp(join(tmpdir(), 'dshx-store-'))
  t.after(() => rm(root, { recursive: true, force: true }))
  const dir = join(root, 'pdf-report')
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'SKILL.md'), '---\nname: pdf-report\ndescription: Build a PDF report.\n---\nBody.\n')
  const calls = { approvals: [] }
  const client = fakeClient({ mine: [{ id: 'sk-1', slug: 'pdf-report' }] })
  const { defs } = harness({
    skills: [{ ...LOCAL_SKILL, name: 'pdf-report', path: join(dir, 'SKILL.md') }],
    approval: answerer('allowed-once', calls),
    client,
  })
  const result = await defs.get('publish_skill_to_store').execute(
    { action: 'submit_review', skill_name: 'pdf-report' },
    EXEC,
  )
  assert.equal(result.ok, true)
  assert.deepEqual(result.published, { skillId: 'sk-1', version: '0.1.0', status: 'IN_REVIEW', sha256: '' })
  assert.match(calls.approvals[0].displayReason.zh, /提交技能审核/u)
  assert.ok(client.requests.some(([method, path]) => method === 'POST' && path === '/api/v1/skills/sk-1/submit_review'))
})

// ── skill_market: search ───────────────────────────────────────────────────

test('search lists the market read-only with installed flags', async () => {
  const { defs } = harness({
    client: fakeClient({ library: [row(), row({ id: 'sk-2', slug: 'notes', name: 'Notes' })] }),
    records: [{ skillId: 'sk-2', slug: 'notes', version: '1.0.0', zipHash: 'h', installedAt: 1 }],
  })
  const result = await defs.get('skill_market').execute({ action: 'search' }, EXEC)
  assert.equal(result.ok, true)
  assert.equal(result.totalAvailable, 2)
  assert.equal(result.returned, 2)
  assert.deepEqual(result.results.map(entry => [entry.slug, entry.installed]), [['notes', true], ['pdf-report', false]])
})

test('search gives anti-retry guidance on a zero hit', async () => {
  const { defs } = harness()
  const result = await defs.get('skill_market').execute({ action: 'search', query: 'kubernetes' }, EXEC)
  assert.equal(result.ok, true)
  assert.deepEqual(result.results, [])
  assert.match(result.note, /Do NOT retry/u)
  assert.match(result.note, /1 skills in total/u)
})

test('search surfaces an unlinked account as a sign-in instruction', async () => {
  const { defs } = harness({
    client: { request: async () => { throw new SaasError(401, 'saas_account_unlinked', 'no account') } },
  })
  const result = await defs.get('skill_market').execute({ action: 'search' }, EXEC)
  assert.equal(result.ok, false)
  assert.match(result.error, /sign in/u)
})

// ── skill_market: install ──────────────────────────────────────────────────

test('install never spends balance: a paid, unbought skill returns purchase_required without a card', async () => {
  const calls = { approvals: [] }
  const { defs, calls: toolCalls } = harness({
    approval: answerer('allowed-once', calls),
    client: fakeClient({ library: [row({ pricing_tier: 'PRO_INDIVIDUAL', price_pts: '120' })] }),
  })
  const result = await defs.get('skill_market').execute({ action: 'install', skill: 'sk-1' }, EXEC)
  assert.equal(result.ok, false)
  assert.equal(result.purchaseRequired, true)
  assert.equal(result.price, '120')
  assert.match(result.error, /never spends/u)
  assert.equal(calls.approvals.length, 0)
  assert.equal(toolCalls.install.length, 0)
})

test('install maps a 402 from the platform to purchase_required', async () => {
  const calls = { approvals: [] }
  const { defs } = harness({
    approval: answerer('allowed-once', calls),
    deps: { installSkill: async () => { throw new SaasError(402, 'skill_not_purchased', 'buy it') } },
  })
  const result = await defs.get('skill_market').execute({ action: 'install', skill: 'PDF Report' }, EXEC)
  assert.equal(result.ok, false)
  assert.equal(result.purchaseRequired, true)
  assert.equal(calls.approvals.length, 1)
})

test('install downloads only after allowed-once', async () => {
  const calls = { approvals: [] }
  const { defs, calls: toolCalls } = harness({ approval: answerer('allowed-once', calls) })
  const result = await defs.get('skill_market').execute({ action: 'install', skill: 'PDF Report' }, EXEC)
  assert.equal(result.ok, true, JSON.stringify(result))
  assert.deepEqual(result.installed, [{ slug: 'pdf-report', skillId: 'sk-1', name: 'PDF Report', version: '0.1.0' }])
  assert.equal(result.sha256, 'hash-zip')
  assert.match(result.note, /next message/u)
  assert.deepEqual(toolCalls.install, [{ id: 'sk-1', version: '0.1.0', signal: SIGNAL }])
})

test('install denied by the user downloads nothing', async () => {
  const calls = { approvals: [] }
  const { defs, calls: toolCalls } = harness({ approval: answerer('rejected', calls) })
  const result = await defs.get('skill_market').execute({ action: 'install', skill: 'sk-1' }, EXEC)
  assert.equal(result.ok, false)
  assert.equal(result.cancelled, true)
  assert.equal(toolCalls.install.length, 0)
})

test('install reports an already-installed skill without a card', async () => {
  const calls = { approvals: [] }
  const { defs } = harness({
    approval: answerer('allowed-once', calls),
    records: [{ skillId: 'sk-1', slug: 'pdf-report', version: '0.1.0', zipHash: 'h', installedAt: 1 }],
  })
  const result = await defs.get('skill_market').execute({ action: 'install', skill: 'sk-1' }, EXEC)
  assert.equal(result.ok, true)
  assert.equal(result.alreadyInstalled, true)
  assert.equal(calls.approvals.length, 0)
})

test('install never guesses between ambiguous names', async () => {
  const { defs } = harness({
    client: fakeClient({ library: [row({ id: 'sk-2', slug: 'sheet-a', name: 'Sheet A' }), row({ id: 'sk-3', slug: 'sheet-b', name: 'Sheet B' })] }),
  })
  const result = await defs.get('skill_market').execute({ action: 'install', skill: 'sheet' }, EXEC)
  assert.equal(result.ok, false)
  assert.match(result.error, /matches more than one skill/u)
  assert.match(result.error, /sk-2/u)
})

// ── skill_market: uninstall ────────────────────────────────────────────────

const RECORD = { skillId: 'sk-1', slug: 'pdf-report', version: '0.1.0', zipHash: 'h', installedAt: 1 }

test('uninstall of an installed skill is gated, then removes it', async () => {
  const calls = { approvals: [] }
  const { defs, calls: toolCalls } = harness({
    approval: answerer('allowed-once', calls),
    records: [RECORD],
  })
  const result = await defs.get('skill_market').execute({ action: 'uninstall', skill: 'pdf-report' }, EXEC)
  assert.equal(result.ok, true)
  assert.equal(result.uninstalled, 'pdf-report')
  assert.deepEqual(toolCalls.uninstall, ['pdf-report'])
  assert.match(calls.approvals[0].displayReason.zh, /卸载技能/u)
})

test('uninstall refuses anything not in the installation records', async () => {
  const calls = { approvals: [] }
  const { defs, calls: toolCalls } = harness({ approval: answerer('allowed-once', calls), records: [RECORD] })
  const result = await defs.get('skill_market').execute({ action: 'uninstall', skill: 'locally-authored' }, EXEC)
  assert.equal(result.ok, false)
  assert.match(result.error, /list_installed/u)
  assert.equal(calls.approvals.length, 0)
  assert.equal(toolCalls.uninstall.length, 0)
})

test('list_installed is read-only and marks locally-authored skills out of scope', async () => {
  const { defs } = harness({ records: [RECORD] })
  const result = await defs.get('skill_market').execute({ action: 'list_installed' }, EXEC)
  assert.equal(result.ok, true)
  assert.deepEqual(result.installed, [{ slug: 'pdf-report', skillId: 'sk-1', version: '0.1.0', installedAt: 1 }])
  assert.match(result.note, /Locally-authored skills are not listed/u)
})
