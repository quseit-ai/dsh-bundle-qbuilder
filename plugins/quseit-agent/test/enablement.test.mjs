import assert from 'node:assert/strict'
import { test } from 'node:test'

import { componentOf, enabledComponents, PKG, reconcileComponents } from '../src/client/enablement.ts'

const entry = (moduleName, enabled) => ({ entryId: moduleName, moduleName, enabled, fiberPhase: 'active' })

test('componentOf maps this package subpaths only', () => {
  assert.equal(componentOf('dsh-quseit-agent/store'), 'store')
  assert.equal(componentOf('dsh-quseit-agent/studio'), 'studio')
  assert.equal(componentOf('dsh-quseit-agent'), undefined)
  assert.equal(componentOf('dsh-quseit-agent/store/deep'), undefined)
  assert.equal(componentOf('some-other-package/store'), undefined)
})

test('enabledComponents keeps enabled component rows and drops the rest', () => {
  const entries = [
    entry('dsh-quseit-agent/store', true),
    entry('dsh-quseit-agent/studio', false),
    entry('dsh-quseit-agent', true),
    entry('@deepseek-ai/dsh-llm', true),
  ]
  assert.deepEqual([...enabledComponents(entries)].sort(), ['store'])
})

test('reconcile mounts the missing, disposes the unwanted, keeps the running', () => {
  const mounted = [], disposed = []
  const fakeCtx = { plugin: (plugin) => { mounted.push(plugin.id); return { dispose: () => { disposed.push(plugin.id); return Promise.resolve() } } } }
  const components = { store: { id: 'store-ui' }, studio: undefined }
  const fibers = new Map()
  reconcileComponents(fakeCtx, components, new Set(['store']), fibers)
  assert.deepEqual(mounted, ['store-ui'])
  reconcileComponents(fakeCtx, components, new Set(), fibers)
  assert.deepEqual(disposed, ['store-ui'])
  reconcileComponents(fakeCtx, components, new Set(['store']), fibers)
  reconcileComponents(fakeCtx, components, new Set(['store']), fibers)
  assert.deepEqual(mounted, ['store-ui', 'store-ui'], 're-enabling remounts once; a running component is not remounted')
})

test('a wanted component without a plugin never mounts (studio placeholder)', () => {
  const mounted = []
  const fakeCtx = { plugin: (plugin) => { mounted.push(plugin.id); return { dispose: () => {} } } }
  const fibers = new Map()
  reconcileComponents(fakeCtx, { studio: undefined }, new Set(['studio']), fibers)
  assert.deepEqual(mounted, [])
})

test('PKG names the package the component rows extend', () => {
  assert.equal(PKG, 'dsh-quseit-agent')
})
