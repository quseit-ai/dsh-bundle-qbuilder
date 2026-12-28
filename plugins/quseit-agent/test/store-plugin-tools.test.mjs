import assert from 'node:assert/strict'
import { test } from 'node:test'

import { registerStoreTools } from '../src/store/store/tools.ts'
import { registerStoreCommands } from '../src/store/store/commands.ts'

const SIGNAL = new AbortController().signal
const EXEC = { agent: { id: 'agent-1' }, callId: 'call-1', signal: SIGNAL }

const PLUGIN_ROW = {
  id: 'pl-1',
  slug: 'demo-plugin',
  name: 'Demo Plugin',
  description: 'A plugin',
  version: '1.0.0',
  kind: 'PLUGIN',
  plugin_type: 'DSH',
  pricing_tier: 'FREE',
  price_pts: 0,
}

const PREVIEW = {
  manifest: {
    name: 'Demo Plugin',
    slug: 'demo-plugin',
    version: '1.0.0',
    description: 'A plugin',
    pluginType: 'DSH',
    packageName: 'demo-plugin',
  },
  files: ['package.json', 'index.js'],
  sha256: 'plugin-hash',
  totalBytes: 100,
  zipBytes: 80,
}

function harness(overrides = {}) {
  const defs = new Map()
  const commands = new Map()
  const calls = { install: [], uninstall: [], publish: [], preview: [] }
  let installed = overrides.installed ?? []
  const ctx = {
    tools: {
      register(definition) {
        defs.set(definition.name, definition)
        return () => defs.delete(definition.name)
      },
    },
    commands: {
      register(definition) {
        commands.set(definition.name, definition)
        return () => commands.delete(definition.name)
      },
    },
    skills: { list: async () => [] },
    get(name) {
      return name === 'approval' ? { request: async () => 'allowed-once' } : undefined
    },
    logger: { warn() {} },
  }
  const deps = {
    client: { request: async () => ({}) },
    email: () => 'dev@example.com',
    previewSkill: async () => { throw new Error('unused') },
    publishSkill: async () => { throw new Error('unused') },
    installSkill: async () => { throw new Error('unused') },
    uninstallSkill: async () => { throw new Error('unused') },
    installedRecords: async () => [],
    marketLibrary: async kind => kind === 'PLUGIN' ? [PLUGIN_ROW] : [],
    backendId: () => 'quseit',
    capabilities: () => ({ pricing: true }),
    installedPlugins: async () => installed,
    previewPlugin: async (dir) => {
      calls.preview.push(dir)
      return PREVIEW
    },
    publishPlugin: async (dir, hash, category) => {
      calls.publish.push({ dir, hash, category })
      return { skillId: 'pl-1', version: '1.0.0', sha256: hash, status: 'IN_REVIEW', kind: 'PLUGIN', pluginType: 'DSH' }
    },
    installPlugin: async (id, version) => {
      calls.install.push({ id, version })
      const record = {
        backend: 'quseit', id, slug: 'demo-plugin', name: 'Demo Plugin', version,
        pluginType: 'DSH', packageName: 'demo-plugin', sha256: 'plugin-hash',
        cachePath: '/tmp/demo-plugin', installedAt: 1,
      }
      installed = [record]
      return { installed: 'demo-plugin', version, sha256: 'plugin-hash', plugin: record, restartRequired: false }
    },
    uninstallPlugin: async (slug) => {
      calls.uninstall.push(slug)
      installed = []
    },
    ...overrides,
  }
  const disposeTools = registerStoreTools(ctx, deps)
  const disposeCommands = registerStoreCommands(ctx, deps)
  return { defs, commands, calls, deps, disposeTools, disposeCommands }
}

test('plugin tools and command register conditionally and dispose together', () => {
  const { defs, commands, disposeTools, disposeCommands } = harness()
  assert.deepEqual([...defs.keys()].sort(), [
    'plugin_market', 'publish_plugin_to_store', 'publish_skill_to_store', 'skill_market',
  ])
  assert.deepEqual([...commands.keys()].sort(), [
    'quseit-plugin-publish-to-hub', 'quseit-skill-publish-to-hub',
  ])
  disposeTools()
  disposeCommands()
  assert.equal(defs.size, 0)
  assert.equal(commands.size, 0)

  const withoutPlugins = harness({ previewPlugin: undefined, publishPlugin: undefined, installedPlugins: undefined })
  assert.deepEqual([...withoutPlugins.defs.keys()].sort(), ['publish_skill_to_store', 'skill_market'])
  assert.deepEqual([...withoutPlugins.commands.keys()], ['quseit-skill-publish-to-hub'])
})

test('plugin_market searches, installs and uninstalls through the approval gate', async () => {
  const { defs, calls } = harness()
  const tool = defs.get('plugin_market')
  const search = await tool.execute({ action: 'search' }, EXEC)
  assert.equal(search.ok, true)
  assert.equal(search.results[0].slug, 'demo-plugin')
  assert.equal(search.results[0].pluginType, 'DSH')

  const installed = await tool.execute({ action: 'install', plugin: 'demo-plugin' }, EXEC)
  assert.equal(installed.ok, true)
  assert.deepEqual(calls.install, [{ id: 'pl-1', version: '1.0.0' }])
  assert.equal(installed.restartRequired, false)

  const listed = await tool.execute({ action: 'list_installed' }, EXEC)
  assert.equal(listed.installed[0].slug, 'demo-plugin')

  const removed = await tool.execute({ action: 'uninstall', plugin: 'demo-plugin' }, EXEC)
  assert.equal(removed.ok, true)
  assert.deepEqual(calls.uninstall, ['demo-plugin'])
})

test('publish_plugin_to_store previews without uploading and publishes only after confirmation', async () => {
  const { defs, calls } = harness()
  const tool = defs.get('publish_plugin_to_store')
  const preview = await tool.execute({ action: 'preview', dir: '/plugins/demo', category: 'tools' }, EXEC)
  assert.equal(preview.ok, true)
  assert.equal(preview.manifest.pluginType, 'DSH')
  assert.equal(calls.publish.length, 0)

  const published = await tool.execute({ action: 'publish', dir: '/plugins/demo', category: 'tools' }, EXEC)
  assert.equal(published.ok, true)
  assert.deepEqual(calls.publish, [{ dir: '/plugins/demo', hash: 'plugin-hash', category: 'tools' }])
})

test('plugin publish command previews and uploads only with --yes', async () => {
  const { commands, calls } = harness()
  const command = commands.get('quseit-plugin-publish-to-hub')
  const preview = await command.handler({ rawInput: ' /plugins/demo --category=tools', signal: SIGNAL })
  assert.equal(preview.kind, 'success')
  assert.match(preview.text, /预演/u)
  assert.equal(calls.publish.length, 0)

  const published = await command.handler({ rawInput: ' /plugins/demo --category=tools --yes', signal: SIGNAL })
  assert.equal(published.kind, 'success')
  assert.deepEqual(calls.publish, [{ dir: '/plugins/demo', hash: 'plugin-hash', category: 'tools' }])
})
