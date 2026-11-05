import assert from 'node:assert/strict'
import { Readable } from 'node:stream'
import { test } from 'node:test'
import { handleChat } from '../src/studio/chat.ts'
import { ModelUnavailableError } from '../src/studio/model.ts'

function request(body) {
  return Readable.from([Buffer.from(JSON.stringify(body))])
}

function response() {
  const state = { status: 0, headers: {}, chunks: [], ended: false }
  return {
    state,
    writeHead(status, headers) { state.status = status; state.headers = headers },
    write(chunk) { state.chunks.push(String(chunk)); return true },
    end(chunk) { if (chunk !== undefined) state.chunks.push(String(chunk)); state.ended = true },
    on() { return this },
    get headersSent() { return state.status !== 0 },
    text() { return state.chunks.join('') },
  }
}

function streamingPort(chunks) {
  return {
    async prepare() {
      return { config: { provider: 'p', model: 'm' }, stream: () => (async function* () { yield* chunks })() }
    },
  }
}

const BODY = { messages: [{ role: 'user', content: '你好' }] }

test('chat relays deltas and terminates with [DONE]', async () => {
  const res = response()
  const deps = {
    port: streamingPort([
      { type: 'text-delta', index: 0, text: '你' },
      { type: 'text-delta', index: 0, text: '好' },
    ]),
    route: () => ({ provider: 'p', model: 'm' }),
    maxBodyBytes: 64 * 1024,
    timeoutMs: 5_000,
    logger: { warn() {} },
  }
  await handleChat(request(BODY), res, deps)
  const text = res.text()
  assert.equal(res.state.status, 200)
  assert.ok(text.includes('"content":"你"'))
  assert.ok(text.includes('"content":"好"'))
  assert.ok(text.includes('data: [DONE]'))
  assert.equal(res.state.ended, true)
})

test('a missing model answers an SSE error frame', async () => {
  const res = response()
  await handleChat(request(BODY), res, {
    port: streamingPort([]),
    route: () => { throw new ModelUnavailableError() },
    maxBodyBytes: 64 * 1024,
    timeoutMs: 5_000,
    logger: { warn() {} },
  })
  assert.ok(res.text().includes('event: error'))
  assert.ok(res.text().includes('model_not_configured'))
})

test('an empty provider stream is reported instead of a blank reply', async () => {
  const res = response()
  await handleChat(request(BODY), res, {
    port: streamingPort([]),
    route: () => ({ provider: 'p', model: 'm' }),
    maxBodyBytes: 64 * 1024,
    timeoutMs: 5_000,
    logger: { warn() {} },
  })
  assert.ok(res.text().includes('empty_response'))
  assert.equal(res.text().includes('data: [DONE]'), false)
})

test('a provider failure becomes provider_error', async () => {
  const res = response()
  await handleChat(request(BODY), res, {
    port: { async prepare() { throw new Error('401 unauthorized') } },
    route: () => ({ provider: 'p', model: 'm' }),
    maxBodyBytes: 64 * 1024,
    timeoutMs: 5_000,
    logger: { warn() {} },
  })
  assert.ok(res.text().includes('provider_error'))
  assert.ok(res.text().includes('401 unauthorized'))
})

test('a malformed body is rejected before the stream starts', async () => {
  const res = response()
  await handleChat(request({ messages: [{ role: 'system', content: 'x' }] }), res, {
    port: streamingPort([]),
    route: () => ({ provider: 'p', model: 'm' }),
    maxBodyBytes: 64 * 1024,
    timeoutMs: 5_000,
    logger: { warn() {} },
  })
  assert.equal(res.state.status, 400)
  assert.ok(res.text().includes('bad_request'))
})
