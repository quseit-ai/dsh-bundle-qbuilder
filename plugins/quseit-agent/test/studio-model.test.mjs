import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  ModelUnavailableError, ctxLlmPort, resolveDefaultRoute,
} from '../src/studio/model.ts'

test('the default selection becomes the route', () => {
  const ctx = { get: () => ({ currentSelection: () => ({ provider: 'deepseek', model: 'chat', reasoningEffort: 'high' }) }) }
  assert.deepEqual(resolveDefaultRoute(ctx), { provider: 'deepseek', model: 'chat', reasoningEffort: 'high' })
})

test('a missing service or empty selection raises model_not_configured', () => {
  assert.throws(() => resolveDefaultRoute({ get: () => undefined }), ModelUnavailableError)
  assert.throws(
    () => resolveDefaultRoute({ get: () => ({ currentSelection: () => ({ provider: '', model: '' }) }) }),
    error => error instanceof ModelUnavailableError && error.code === 'model_not_configured',
  )
})

test('the adapter forwards prepareCall and its stream', async () => {
  const chunk = { type: 'text-delta', index: 0, text: 'hi' }
  const stream = () => (async function* () { yield chunk })()
  const ctx = { llm: { prepareCall: async () => ({ config: { provider: 'p', model: 'm' }, stream }) } }
  const port = ctxLlmPort(ctx)
  const call = await port.prepare({ provider: 'p', model: 'm' })
  assert.deepEqual(call.config, { provider: 'p', model: 'm' })
  const seen = []
  for await (const value of call.stream()) seen.push(value)
  assert.deepEqual(seen, [chunk])
})
