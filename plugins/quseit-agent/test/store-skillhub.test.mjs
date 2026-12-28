import assert from 'node:assert/strict'
import { createServer } from 'node:http'
import { test } from 'node:test'

import { SkillHubBackend } from '../src/store/store/skillhub.ts'

function json(res, status, body, headers = {}) {
  res.writeHead(status, { 'content-type': 'application/json', ...headers })
  res.end(JSON.stringify(body))
}

async function startSkillHub() {
  const requests = []
  const server = createServer(async (req, res) => {
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    const body = Buffer.concat(chunks)
    requests.push({
      method: req.method,
      url: req.url,
      headers: req.headers,
      body: body.toString('utf8'),
    })
    if (req.method === 'POST' && req.url === '/api/v1/auth/login') {
      return json(res, 200, { ok: true }, { 'set-cookie': 'skillhub_session=sess-1; Path=/; HttpOnly' })
    }
    if (req.url === '/api/v1/auth/me') {
      return req.headers.cookie === 'skillhub_session=sess-1'
        ? json(res, 200, { email: 'dev@example.com' })
        : json(res, 401, { detail: 'expired' })
    }
    if (req.url.startsWith('/api/v1/skills/library')) {
      return json(res, 200, [{ id: 7, slug: 'demo', name: 'Demo', version: '1.0.0' }])
    }
    if (req.method === 'POST' && req.url.startsWith('/api/v1/skills/demo/versions')) {
      return json(res, 200, { id: 42, version: '1.0.0' }, { 'content-type': 'application/json' })
    }
    if (req.url === '/api/v1/versions/7/download') {
      res.writeHead(200, { 'content-type': 'application/zip' })
      res.end(Buffer.from('zip-bytes'))
      return
    }
    if (req.url === '/api/v1/versions/9/download') {
      return json(res, 401, { detail: 'expired' })
    }
    return json(res, 404, { detail: 'not found' })
  })
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    server,
    origin: `http://127.0.0.1:${port}`,
    requests,
    close: () => new Promise(resolve => server.close(resolve)),
  }
}

function makeBackend(origin, overrides = {}) {
  let baseUrl = origin
  let session
  let cleared = 0
  const backend = new SkillHubBackend({
    baseUrl: () => baseUrl,
    defaultBaseUrl: origin,
    setBaseUrl: async (value) => { baseUrl = value === '' ? origin : value },
    session: () => session,
    persist: async (value) => { session = value },
    clear: async () => { cleared += 1; session = undefined },
    timeoutMs: 5000,
    ...overrides,
  })
  return {
    backend,
    session: () => session,
    setSession: value => { session = value },
    cleared: () => cleared,
  }
}

test('SkillHubBackend logs in with a cookie and verifies through /auth/me', async () => {
  const hub = await startSkillHub()
  try {
    const { backend, session } = makeBackend(hub.origin)
    assert.deepEqual(backend.capabilities, {
      backend: 'skillhub',
      pricing: false,
      agentSpace: false,
      submitReview: false,
      pluginPublish: true,
      localPluginPublish: false,
      pluginInstall: true,
    })
    const account = await backend.login('dev@example.com', 'pw')
    assert.equal(account.email, 'dev@example.com')
    assert.equal(session().cookie, 'sess-1')
    assert.equal(session().email, 'dev@example.com')
    const login = hub.requests[0]
    assert.equal(login.headers['x-skillhub'], '1')
    assert.equal(login.headers.cookie, undefined)

    const verified = await backend.verify()
    assert.equal(verified.email, 'dev@example.com')
    assert.equal(hub.requests[1].headers.cookie, 'skillhub_session=sess-1')
  } finally {
    await hub.close()
  }
})

test('SkillHubBackend lists, publishes a raw plugin zip and downloads with the cookie', async () => {
  const hub = await startSkillHub()
  try {
    const { backend, setSession } = makeBackend(hub.origin)
    setSession({ email: 'dev@example.com', cookie: 'sess-1' })

    const library = await backend.library('PLUGIN')
    assert.equal(library[0].slug, 'demo')
    assert.equal(hub.requests[0].url, '/api/v1/skills/library?kind=PLUGIN')

    const zip = new Uint8Array([1, 2, 3])
    const published = await backend.publishPlugin({
      manifest: {
        name: 'Demo',
        slug: 'demo',
        description: '',
        version: '1.0.0',
        pluginType: 'QBUILDER',
      },
      zip,
      sha256: 'hash',
      files: ['extension.json'],
      totalBytes: 3,
      category: 'tools',
    })
    assert.equal(published.status, 'PENDING')
    assert.equal(published.skillId, '42')
    assert.equal(published.pluginType, 'QBUILDER')
    const publish = hub.requests[1]
    assert.equal(publish.method, 'POST')
    assert.equal(publish.url, '/api/v1/skills/demo/versions?kind=PLUGIN&plugin_type=QBUILDER&category=tools')
    assert.equal(publish.headers['x-skillhub'], '1')
    assert.equal(publish.headers['content-type'], 'application/zip')
    assert.equal(publish.headers.cookie, 'skillhub_session=sess-1')
    assert.equal(publish.body, '\u0001\u0002\u0003')

    const bytes = await backend.download('7', '1.0.0', 'PLUGIN')
    assert.equal(Buffer.from(bytes).toString('utf8'), 'zip-bytes')
    assert.equal(hub.requests[2].headers.cookie, 'skillhub_session=sess-1')

    await assert.rejects(() => backend.submitReview('demo'), error => error.code === 'unsupported_feature')
    await assert.rejects(() => backend.purchase('7'), error => error.code === 'unsupported_feature')
  } finally {
    await hub.close()
  }
})

test('SkillHubBackend clears the session on 401 and when the origin changes', async () => {
  const hub = await startSkillHub()
  try {
    const { backend, setSession, cleared, session } = makeBackend(hub.origin)
    setSession({ email: 'dev@example.com', cookie: 'sess-1' })
    await assert.rejects(() => backend.download('9', '1.0.0', 'PLUGIN'), error => error.code === 'skillhub_session_expired')
    assert.equal(cleared(), 1)
    assert.equal(session(), undefined)

    setSession({ email: 'dev@example.com', cookie: 'sess-1' })
    const snapshot = await backend.setNetwork('http://127.0.0.1:1')
    assert.equal(snapshot.apiBaseUrl, 'http://127.0.0.1:1')
    assert.equal(cleared(), 2)

    setSession({ email: 'dev@example.com', cookie: 'sess-1' })
    await backend.setNetwork('')
    assert.equal(cleared(), 3)
    assert.equal(backend.network().apiBaseUrl, hub.origin)
  } finally {
    await hub.close()
  }
})
