import assert from 'node:assert/strict'
import { mkdtemp, readdir, rm, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { unzipSync, zipSync } from 'fflate'

import {
  detectPluginManifest,
  extractPackage,
  inspectPluginZip,
  packPlugin,
  pluginSlug,
} from '../src/store/store/plugin-pack.ts'
import { installPlugin, uninstallPlugin } from '../src/store/store/plugin-install.ts'

async function tempDir() {
  return mkdtemp(join(tmpdir(), 'dshx-plugin-'))
}

test('pluginSlug normalizes scoped and spaced names', () => {
  assert.equal(pluginSlug('@Scope/My Plugin!'), 'scope-my-plugin')
  assert.equal(pluginSlug('  Plain_Name  '), 'plain_name')
})

test('packPlugin detects and deterministically packs a QBUILDER extension', async () => {
  const dir = await tempDir()
  try {
    await writeFile(join(dir, 'extension.json'), JSON.stringify({
      id: 'my-extension',
      name: 'My Extension',
      version: '1.2.3',
      description: 'Demo',
    }))
    await writeFile(join(dir, 'index.js'), 'export default {}')
    await mkdir(join(dir, '.hidden'))
    await writeFile(join(dir, '.hidden', 'secret.txt'), 'ignored')
    await mkdir(join(dir, 'node_modules'))
    await writeFile(join(dir, 'node_modules', 'x.js'), 'ignored')

    const first = await packPlugin(dir)
    const second = await packPlugin(dir)
    assert.equal(first.manifest.pluginType, 'QBUILDER')
    assert.equal(first.manifest.slug, 'my-extension')
    assert.equal(first.manifest.extensionId, 'my-extension')
    assert.deepEqual(first.files, ['extension.json', 'index.js'])
    assert.equal(first.sha256, second.sha256)
    assert.deepEqual(Object.keys(unzipSync(first.zip)).sort(), ['extension.json', 'index.js'])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('packPlugin prefers manifest.json with id/version, then package.json dsh.bundle, then plugin.json', async () => {
  const manifestDir = await tempDir()
  const dshDir = await tempDir()
  const pluginDir = await tempDir()
  try {
    await writeFile(join(manifestDir, 'manifest.json'), JSON.stringify({ id: 'runtime-ext', version: '2.0.0' }))
    await writeFile(join(manifestDir, 'package.json'), JSON.stringify({ name: 'ignored', version: '1.0.0' }))
    assert.deepEqual(
      { slug: (await detectPluginManifest(manifestDir)).slug, type: (await detectPluginManifest(manifestDir)).pluginType },
      { slug: 'runtime-ext', type: 'QBUILDER' },
    )

    await writeFile(join(dshDir, 'package.json'), JSON.stringify({
      name: '@scope/dsh-plugin', version: '0.2.0', dsh: { bundle: {} },
    }))
    const dsh = await detectPluginManifest(dshDir)
    assert.equal(dsh.pluginType, 'DSH')
    assert.equal(dsh.packageName, '@scope/dsh-plugin')
    assert.equal(dsh.slug, 'scope-dsh-plugin')

    await writeFile(join(pluginDir, 'plugin.json'), JSON.stringify({ name: 'agent-tools', version: '0.1.0' }))
    const plugin = await detectPluginManifest(pluginDir)
    assert.equal(plugin.pluginType, 'DSH')
    assert.equal(plugin.slug, 'agent-tools')
  } finally {
    await rm(manifestDir, { recursive: true, force: true })
    await rm(dshDir, { recursive: true, force: true })
    await rm(pluginDir, { recursive: true, force: true })
  }
})

test('packPlugin blocks secrets and rejects non-plugin directories', async () => {
  const dir = await tempDir()
  const empty = await tempDir()
  try {
    await writeFile(join(dir, 'plugin.json'), JSON.stringify({ name: 'leaky', version: '0.1.0' }))
    await writeFile(join(dir, 'index.js'), 'const key = "sk-123456789012345678901234";')
    await assert.rejects(() => packPlugin(dir), /secret scan blocked/u)
    await assert.rejects(() => packPlugin(empty), /not a plugin package/u)
  } finally {
    await rm(dir, { recursive: true, force: true })
    await rm(empty, { recursive: true, force: true })
  }
})

test('inspectPluginZip finds a nested manifest and extractPackage rejects traversal', async () => {
  const zip = zipSync({
    'wrapper/extension.json': new TextEncoder().encode(JSON.stringify({ id: 'wrapped', version: '1.0.0' })),
    'wrapper/index.js': new TextEncoder().encode('x'),
  })
  assert.equal(inspectPluginZip(zip).slug, 'wrapped')

  const bad = zipSync({ '../escape.txt': new TextEncoder().encode('x') })
  const dir = await tempDir()
  try {
    await assert.rejects(() => extractPackage(bad, dir), /not safe to extract/u)
    assert.deepEqual(await readdir(dir), [])
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
})

test('installPlugin installs, replaces and rolls back DSH plugins', async () => {
  const root = await tempDir()
  try {
    const makeZip = (name, version) => zipSync({
      'plugin.json': new TextEncoder().encode(JSON.stringify({ name, version })),
      'index.js': new TextEncoder().encode('x'),
    })
    const calls = []
    let failPath = ''
    const services = {
      pluginManager: {
        async installBundle(path) {
          calls.push(['install', path])
          if (path === failPath) throw new Error('boom')
          return { application: 'restart-required', bundle: 'demo' }
        },
        async removeBundle(name) {
          calls.push(['remove', name])
          return { ok: true }
        },
      },
    }
    const targetOld = join(root, 'cache', 'old')
    const old = await installPlugin({
      zip: makeZip('demo', '0.1.0'),
      sha256: 'old-hash',
      targetDir: targetOld,
      backend: 'quseit',
      id: 'id-1',
      services,
      previousFor: () => undefined,
    })
    assert.equal(old.outcome.restartRequired, true)

    const targetNew = join(root, 'cache', 'new')
    const replaced = await installPlugin({
      zip: makeZip('demo', '0.2.0'),
      sha256: 'new-hash',
      targetDir: targetNew,
      backend: 'quseit',
      id: 'id-2',
      services,
      previousFor: () => old.record,
    })
    assert.equal(replaced.record.version, '0.2.0')
    assert.deepEqual(calls, [['install', targetOld], ['remove', 'demo'], ['install', targetNew]])
    await assert.rejects(() => readdir(targetOld), { code: 'ENOENT' })

    const failingTarget = join(root, 'cache', 'new-fail')
    failPath = failingTarget
    await assert.rejects(() => installPlugin({
      zip: makeZip('demo', '0.3.0'),
      sha256: 'fail-hash',
      targetDir: failingTarget,
      backend: 'quseit',
      id: 'id-3',
      services,
      previousFor: () => ({ ...replaced.record, cachePath: targetNew }),
    }), /boom/u)
    assert.equal(calls.at(-1)[0], 'install')
    assert.equal(calls.at(-1)[1], targetNew)

    await uninstallPlugin({ ...replaced.record, cachePath: targetNew }, services)
    await assert.rejects(() => readdir(targetNew), { code: 'ENOENT' })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('installPlugin reports missing host services', async () => {
  const root = await tempDir()
  try {
    const zip = zipSync({ 'plugin.json': new TextEncoder().encode(JSON.stringify({ name: 'demo', version: '1.0.0' })) })
    await assert.rejects(() => installPlugin({
      zip,
      sha256: 'hash',
      targetDir: join(root, 'nested', 'target'),
      backend: 'quseit',
      id: 'id-1',
      services: {},
      previousFor: () => undefined,
    }), error => error.code === 'plugin_host_unsupported')
    await assert.rejects(readdir(join(root, 'nested', 'target')), { code: 'ENOENT' })
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
