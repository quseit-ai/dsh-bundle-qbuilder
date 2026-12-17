import assert from 'node:assert/strict'
import { test } from 'node:test'
import { admitRoute } from '../src/shared/route-admission.ts'

function responseRecorder() {
  const calls = { writeHead: [], end: [] }
  return {
    calls,
    res: {
      writeHead(status, headers) { calls.writeHead.push([status, headers]) },
      end(body) { calls.end.push(body) },
    },
  }
}

test('DSH 0.3 pre-admitted route handlers do not touch the old connection.admit(req) path', () => {
  const { calls, res } = responseRecorder()
  const peer = { signal: { aborted: false } }
  const ctx = {
    get connection() { throw new Error('cannot get property "connection.authentication" without inject') },
  }
  assert.equal(admitRoute(ctx, { method: 'GET' }, res, peer), true)
  assert.deepEqual(calls, { writeHead: [], end: [] })
})

test('0.2.x route handlers still call connection.admit(req) when no peer is supplied', () => {
  const { res } = responseRecorder()
  const req = { method: 'GET' }
  const seen = []
  const peer = { signal: { aborted: false } }
  const ctx = { connection: { admit(value) { seen.push(value); return { peer } } } }
  assert.equal(admitRoute(ctx, req, res), true)
  assert.deepEqual(seen, [req])
})

for (const [rejection, body] of [[401, 'unauthorized'], [403, 'forbidden']]) {
  test(`0.2.x rejection ${String(rejection)} is written exactly as before`, () => {
    const { calls, res } = responseRecorder()
    const ctx = { connection: { admit: () => ({ rejection }) } }
    assert.equal(admitRoute(ctx, {}, res), false)
    assert.deepEqual(calls.writeHead, [[rejection, { 'cache-control': 'no-store' }]])
    assert.deepEqual(calls.end, [body])
  })
}
