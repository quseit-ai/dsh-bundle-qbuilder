/**
 * In-process mock of the Quseit skills-store + AgentSpace contract.
 *
 * The e2e runner boots a real dsh host against this server so the publish,
 * library, purchase, install, and push paths run end to end without a live
 * SaaS account. It is deliberately strict: every write must carry an
 * `Idempotency-Key`, every API call must carry the bearer token and org code,
 * and the version state machine blocks re-uploads while a version is under
 * review.
 *
 * Assertions about what the host sent live in `state` and `GET /__state`.
 */

import { createHash, randomUUID } from 'node:crypto'
import { createServer } from 'node:http'

const DEFAULTS = {
  token: 'test-token',
  orgCode: 'QUSEIT66',
}

function sha256Hex(bytes) {
  return createHash('sha256').update(bytes).digest('hex')
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  })
  res.end(JSON.stringify(body))
}

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  return Buffer.concat(chunks)
}

/**
 * Start the mock on an ephemeral loopback port.
 * @param {object} [options]
 * @param {string} [options.token] bearer token accepted for API calls.
 * @param {string} [options.orgCode] org code accepted for API calls.
 * @param {Array<object>} [options.library] seeded library skills:
 *   `{ id, slug, name, description, version, zip, pricingTier, pricePts }`.
 * @returns {Promise<{url: string, state: object, close(): Promise<void>}>}
 */
export async function startMockSaas(options = {}) {
  const token = options.token ?? DEFAULTS.token
  const orgCode = options.orgCode ?? DEFAULTS.orgCode
  const state = {
    uploads: new Map(),
    skills: new Map(),
    requests: [],
    pushes: [],
    purchased: new Set(),
    logins: [],
    refreshes: 0,
  }
  // Access tokens the platform has issued (the seeded static token included),
  // and the refresh cookies behind them. Mirrors the reference flow:
  // `POST /api/v1/auth/login` → `{access_token, expires_in}` + `qagent_console_rt`.
  const issuedAccess = new Set([token])
  const refreshCookies = new Set()
  /** Lifetime the platform declares for new access tokens; `POST /__ttl` moves it. */
  let accessTtl = 3600
  let sessionCounter = 0
  const account = { email: 'qa@quseit.cn', password: 'secret-pass' }
  const idempotent = new Map()

  let origin = ''

  function seedLibrary(entries) {
    for (const entry of entries ?? []) {
      const uploadId = `seed-${entry.id}`
      state.uploads.set(uploadId, {
        filename: `${entry.slug}-${entry.version}.zip`,
        sha256: sha256Hex(entry.zip),
        bytes: entry.zip,
        committed: true,
        expectedSha256: null,
      })
      state.skills.set(entry.id, {
        id: entry.id,
        slug: entry.slug,
        name: entry.name,
        description: entry.description,
        status: 'PUBLISHED',
        versions: [{ version: entry.version, uploadId }],
        pricingTier: entry.pricingTier ?? 'FREE',
        pricePts: entry.pricePts ?? 0,
      })
    }
  }

  seedLibrary(options.library)

  function skillView(skill) {
    const latest = skill.versions[skill.versions.length - 1]
    return {
      id: skill.id,
      slug: skill.slug,
      name: skill.name,
      description: skill.description,
      version: latest?.version,
      status: skill.status,
      pricing_tier: skill.pricingTier,
      price_pts: skill.pricePts,
      purchased: skill.pricingTier === 'FREE' || state.purchased.has(skill.id),
    }
  }

  function authenticate(req, res) {
    const header = req.headers.authorization
    const presented = typeof header === 'string' && header.startsWith('Bearer ') ? header.slice('Bearer '.length) : ''
    if (!issuedAccess.has(presented)) {
      sendJson(res, 401, { error: 'unauthorized', message: 'Bearer token is missing or wrong.' })
      return false
    }
    if (req.headers['x-org-code'] !== orgCode) {
      sendJson(res, 403, { error: 'org_mismatch', message: 'Organization code is wrong.' })
      return false
    }
    return true
  }

  /** Mint one platform session: a bearer token plus its refresh cookie. */
  function mintSession(res) {
    sessionCounter += 1
    const access = `at-${String(sessionCounter)}`
    const refresh = `rt-${String(sessionCounter)}`
    issuedAccess.add(access)
    refreshCookies.add(refresh)
    res.setHeader('set-cookie', `qagent_console_rt=${refresh}; Path=/; HttpOnly; SameSite=Lax`)
    return { access, refresh }
  }

  /**
   * Run one API handler with idempotency replay. `key` is method + path.
   */
  async function withIdempotency(req, res, run) {
    const key = req.headers['idempotency-key']
    if (typeof key !== 'string' || key === '') {
      sendJson(res, 400, { error: 'idempotency_key_required', message: 'Every write needs an Idempotency-Key.' })
      return
    }
    const cacheKey = `${req.method} ${req.url} ${key}`
    if (idempotent.has(cacheKey)) {
      const cached = idempotent.get(cacheKey)
      sendJson(res, cached.status, cached.body)
      return
    }
    const originalJson = res.end.bind(res)
    let status = 200
    let captured
    res.writeHead = (code, headers) => {
      status = code
      return Object.getPrototypeOf(res).writeHead.call(res, code, headers)
    }
    res.end = (chunk, ...rest) => {
      if (typeof chunk === 'string' || Buffer.isBuffer(chunk)) {
        try {
          captured = JSON.parse(String(chunk))
        } catch {
          captured = undefined
        }
      }
      return originalJson(chunk, ...rest)
    }
    await run()
    if (captured !== undefined && status >= 200 && status < 300) {
      idempotent.set(cacheKey, { status, body: captured })
    }
  }

  const server = createServer((req, res) => {
    void handle(req, res).catch(error => {
      sendJson(res, 500, { error: 'mock_internal', message: String(error?.stack ?? error) })
    })
  })

  async function handle(req, res) {
    const url = new URL(req.url ?? '/', 'http://mock.invalid')
    const path = url.pathname

    if (path === '/__state') {
      sendJson(res, 200, {
        requests: state.requests,
        skills: [...state.skills.values()].map(skillView),
        uploads: [...state.uploads.keys()],
        pushes: state.pushes,
        purchased: [...state.purchased],
        logins: state.logins,
        refreshes: state.refreshes,
      })
      return
    }

    // Presigned upload target: no bearer token, but the sha256 from init must
    // match the bytes. This is the only unauthenticated write.
    if (path.startsWith('/presigned/') && req.method === 'PUT') {
      const uploadId = decodeURIComponent(path.slice('/presigned/'.length))
      const upload = state.uploads.get(uploadId)
      const bytes = await readBody(req)
      if (upload === undefined) {
        sendJson(res, 404, { error: 'unknown_upload' })
        return
      }
      if (sha256Hex(bytes) !== upload.expectedSha256) {
        sendJson(res, 409, { error: 'sha256_mismatch', message: 'Uploaded bytes do not match the declared digest.' })
        return
      }
      upload.bytes = bytes
      upload.sha256 = upload.expectedSha256
      sendJson(res, 200, { ok: true })
      return
    }

    if (path.startsWith('/blob/')) {
      const upload = state.uploads.get(decodeURIComponent(path.slice('/blob/'.length)))
      if (upload === undefined) {
        sendJson(res, 404, { error: 'unknown_upload' })
        return
      }
      res.writeHead(200, { 'content-type': 'application/zip', 'content-length': String(upload.bytes.byteLength) })
      res.end(Buffer.from(upload.bytes))
      return
    }

    // Harness control: drop every bearer token while keeping the refresh
    // cookies, so the next store call must renew through the platform.
    if (path === '/__expire_tokens' && req.method === 'POST') {
      issuedAccess.clear()
      sendJson(res, 200, { ok: true })
      return
    }

    // Harness control: drop the bearer tokens AND the refresh cookies, so a
    // renewal attempt is refused the way a revoked platform session is.
    if (path === '/__revoke_refresh' && req.method === 'POST') {
      issuedAccess.clear()
      refreshCookies.clear()
      sendJson(res, 200, { ok: true })
      return
    }

    // Harness control: the lifetime the platform declares for new tokens. A
    // zero lifetime makes the host see the token as already due for renewal.
    if (path === '/__ttl' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
      const seconds = Number(body.seconds ?? 3600)
      if (!Number.isFinite(seconds) || seconds < 0) {
        sendJson(res, 400, { error: 'bad_request' })
        return
      }
      accessTtl = seconds
      sendJson(res, 200, { ok: true, seconds: accessTtl })
      return
    }

    if (!path.startsWith('/api/v1/')) {
      sendJson(res, 404, { error: 'not_found' })
      return
    }

    // Platform sign-in: the reference flow the plugins borrow from
    // qagent-webui (`POST /api/v1/auth/login`, `qagent_console_rt` cookie).
    if (path === '/api/v1/auth/login' && req.method === 'POST') {
      const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
      if (body.email !== account.email || body.password !== account.password) {
        state.logins.push({ ok: false })
        sendJson(res, 401, { code: 'invalid_credentials', message: '邮箱或密码错误' })
        return
      }
      const session = mintSession(res)
      state.logins.push({ ok: true, email: body.email })
      sendJson(res, 200, { access_token: session.access, expires_in: accessTtl, token_type: 'bearer' })
      return
    }

    if (path === '/api/v1/auth/refresh' && req.method === 'POST') {
      const cookie = typeof req.headers.cookie === 'string' ? req.headers.cookie : ''
      const refresh = /qagent_console_rt=([^;]+)/u.exec(cookie)?.[1]
      if (refresh === undefined || !refreshCookies.has(refresh)) {
        sendJson(res, 401, { code: 'invalid_refresh', message: 'Refresh cookie is missing or wrong.' })
        return
      }
      refreshCookies.delete(refresh)
      state.refreshes += 1
      const session = mintSession(res)
      sendJson(res, 200, { access_token: session.access, expires_in: accessTtl, token_type: 'bearer' })
      return
    }

    if (path === '/api/v1/auth/me' && req.method === 'GET') {
      if (!authenticate(req, res)) return
      // The AgentSpace entry follows `aas_enabled` on the membership selected
      // by the active tenant, exactly as the console reads it.
      sendJson(res, 200, {
        user_id: 'user-qa',
        email: account.email,
        display_name: 'QA',
        active_tenant_id: 'tenant-qa',
        memberships: [{
          tenant_id: 'tenant-qa',
          tenant_name: 'Quseit QA',
          role: 'ORG_ADMIN',
          status: 'ACTIVE',
          aas_enabled: options.aasEnabled ?? true,
        }],
      })
      return
    }

    state.requests.push({
      method: req.method,
      path,
      authenticated: typeof req.headers.authorization === 'string'
        && issuedAccess.has(req.headers.authorization.slice('Bearer '.length)),
      idempotencyKey: typeof req.headers['idempotency-key'] === 'string',
    })

    if (!authenticate(req, res)) return

    if (path === '/api/v1/uploads/init' && req.method === 'POST') {
      await withIdempotency(req, res, async () => {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
        if (typeof body.filename !== 'string' || typeof body.size !== 'number' || typeof body.sha256 !== 'string') {
          sendJson(res, 400, { error: 'bad_request' })
          return
        }
        const uploadId = randomUUID()
        state.uploads.set(uploadId, {
          filename: body.filename,
          sha256: null,
          bytes: null,
          committed: false,
          expectedSha256: body.sha256,
          expectedSize: body.size,
        })
        sendJson(res, 200, {
          upload_id: uploadId,
          presigned_put_url: `${origin}/presigned/${encodeURIComponent(uploadId)}`,
        })
      })
      return
    }

    const commit = /^\/api\/v1\/uploads\/([^/]+)\/commit$/u.exec(path)
    if (commit !== null && req.method === 'POST') {
      await withIdempotency(req, res, async () => {
        await readBody(req)
        const upload = state.uploads.get(decodeURIComponent(commit[1]))
        if (upload === undefined || upload.bytes === null) {
          sendJson(res, 409, { error: 'upload_incomplete', message: 'No bytes were uploaded.' })
          return
        }
        upload.committed = true
        sendJson(res, 200, { ok: true })
      })
      return
    }

    if (path === '/api/v1/skills/mine' && req.method === 'GET') {
      sendJson(res, 200, [...state.skills.values()].map(skillView))
      return
    }

    if (path === '/api/v1/skills/library' && req.method === 'GET') {
      // The platform paginates the library: `{ items, total }`, not a bare array.
      const items = [...state.skills.values()].map(skillView)
      sendJson(res, 200, { items, total: items.length })
      return
    }

    if (path === '/api/v1/skills' && req.method === 'POST') {
      await withIdempotency(req, res, async () => {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
        if (typeof body.slug !== 'string' || typeof body.name !== 'string') {
          sendJson(res, 400, { error: 'bad_request' })
          return
        }
        const existing = [...state.skills.values()].find(skill => skill.slug === body.slug)
        if (existing !== undefined) {
          sendJson(res, 200, { id: existing.id })
          return
        }
        const id = `skill-${randomUUID()}`
        state.skills.set(id, {
          id,
          slug: body.slug,
          name: body.name,
          description: typeof body.description === 'string' ? body.description : '',
          status: 'DRAFT',
          versions: [],
          pricingTier: 'FREE',
          pricePts: 0,
        })
        sendJson(res, 200, { id })
      })
      return
    }

    const detail = /^\/api\/v1\/skills\/([^/]+)$/u.exec(path)
    if (detail !== null && req.method === 'GET') {
      const skill = state.skills.get(decodeURIComponent(detail[1]))
      if (skill === undefined) {
        sendJson(res, 404, { error: 'not_found' })
        return
      }
      sendJson(res, 200, skillView(skill))
      return
    }

    const versions = /^\/api\/v1\/skills\/([^/]+)\/versions$/u.exec(path)
    if (versions !== null) {
      const skill = state.skills.get(decodeURIComponent(versions[1]))
      if (skill === undefined) {
        sendJson(res, 404, { error: 'not_found' })
        return
      }
      if (req.method === 'GET') {
        sendJson(res, 200, skill.versions)
        return
      }
      if (req.method === 'POST') {
        await withIdempotency(req, res, async () => {
          const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
          if (skill.status === 'IN_REVIEW' || skill.status === 'PUBLISHED') {
            sendJson(res, 409, {
              error: 'version_locked',
              message: 'The current version is under review or published; no new upload is accepted.',
            })
            return
          }
          const upload = state.uploads.get(String(body.upload_id))
          if (upload === undefined || !upload.committed) {
            sendJson(res, 400, { error: 'unknown_upload' })
            return
          }
          skill.versions.push({ version: String(body.version), uploadId: String(body.upload_id) })
          sendJson(res, 200, { ok: true })
        })
        return
      }
    }

    const submit = /^\/api\/v1\/skills\/([^/]+)\/submit_review$/u.exec(path)
    if (submit !== null && req.method === 'POST') {
      await withIdempotency(req, res, async () => {
        await readBody(req)
        const skill = state.skills.get(decodeURIComponent(submit[1]))
        if (skill === undefined) {
          sendJson(res, 404, { error: 'not_found' })
          return
        }
        skill.status = 'IN_REVIEW'
        sendJson(res, 200, { ok: true, status: skill.status })
      })
      return
    }

    const quote = /^\/api\/v1\/skills\/([^/]+)\/purchase_quote$/u.exec(path)
    if (quote !== null && req.method === 'GET') {
      const skill = state.skills.get(decodeURIComponent(quote[1]))
      if (skill === undefined) {
        sendJson(res, 404, { error: 'not_found' })
        return
      }
      sendJson(res, 200, {
        skill_id: skill.id,
        pricing_tier: skill.pricingTier,
        price_pts: skill.pricePts,
        purchased: skill.pricingTier === 'FREE' || state.purchased.has(skill.id),
      })
      return
    }

    const purchase = /^\/api\/v1\/skills\/([^/]+)\/purchase$/u.exec(path)
    if (purchase !== null && req.method === 'POST') {
      await withIdempotency(req, res, async () => {
        await readBody(req)
        const skill = state.skills.get(decodeURIComponent(purchase[1]))
        if (skill === undefined) {
          sendJson(res, 404, { error: 'not_found' })
          return
        }
        state.purchased.add(skill.id)
        sendJson(res, 200, { ok: true, purchased: true })
      })
      return
    }

    const download = /^\/api\/v1\/downloads\/skill\/([^/]+)\/([^/]+)$/u.exec(path)
    if (download !== null && req.method === 'GET') {
      const skill = state.skills.get(decodeURIComponent(download[1]))
      if (skill === undefined) {
        sendJson(res, 404, { error: 'not_found' })
        return
      }
      if (skill.pricingTier !== 'FREE' && !state.purchased.has(skill.id)) {
        sendJson(res, 402, { error: 'skill_not_purchased', message: 'This skill must be purchased first.' })
        return
      }
      const version = decodeURIComponent(download[2])
      const entry = skill.versions.find(candidate => candidate.version === version)
      if (entry === undefined) {
        sendJson(res, 404, { error: 'not_found' })
        return
      }
      res.writeHead(302, { location: `${origin}/blob/${encodeURIComponent(entry.uploadId)}` })
      res.end()
      return
    }

    if (path === '/api/v1/aas/sso-ticket' && req.method === 'POST') {
      await withIdempotency(req, res, async () => {
        await readBody(req)
        sendJson(res, 200, { url: `https://aas.example.test/sso?ticket=${randomUUID()}` })
      })
      return
    }

    if (path === '/api/v1/aas/skills/push-local' && req.method === 'POST') {
      await withIdempotency(req, res, async () => {
        const body = JSON.parse((await readBody(req)).toString('utf8') || '{}')
        const upload = state.uploads.get(String(body.upload_id))
        if (upload === undefined || !upload.committed) {
          sendJson(res, 400, { error: 'aas_invalid_skill', message: 'The uploaded archive is missing.' })
          return
        }
        const sha = upload.sha256
        const prior = state.pushes.find(push => push.slug === body.slug
          && push.version === body.version && push.sha256 === sha)
        if (prior !== undefined) {
          sendJson(res, 200, { status: 'already_exists' })
          return
        }
        state.pushes.push({
          slug: String(body.slug),
          name: String(body.name),
          version: String(body.version),
          sha256: sha,
        })
        sendJson(res, 200, { status: 'pushed' })
      })
      return
    }

    sendJson(res, 404, { error: 'not_found' })
  }

  await new Promise((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })
  const address = server.address()
  origin = `http://127.0.0.1:${address.port}`

  return {
    url: origin,
    state,
    close: () => new Promise(resolve => server.close(() => resolve())),
  }
}
