/**
 * End-to-end acceptance harness for the first-stage dsh Web revamp.
 *
 * Boots a real `dsh web` host with an isolated `$DSH_HOME`, points the
 * site-local skill-store and AgentSpace plugins at {@link startMockSaas}, and
 * drives the whole acceptance list over HTTP: the launch-token Connection
 * exchange (no site login), the store's sign-in gate, stale-token sign-out,
 * rate limiting, deterministic preview, stale-hash rejection, publish,
 * library, 402 purchase gating, install/uninstall, AgentSpace SSO, and push
 * idempotency.
 *
 * Usage: `node e2e/run-e2e.mjs [--keep] [--dsh <cli>]`
 *
 * The harness boots the installed `dsh` CLI (its own `--dsh`, else
 * `$DSH_CLI`, else `dsh` on PATH) and requires an installed web profile at
 * `$USERPROFILE/.dsh/profiles/web` whose bundle is this checkout's build.
 * Exits non-zero when any check fails.
 */

import { spawn, execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, rmdirSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { startMockSaas } from './saas-mock.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const PLUGIN_ROOT = resolve(HERE, '..')
const STEP_TIMEOUT_MS = 180_000
const TOKEN = 'test-token'
const ORG = 'QUSEIT66'

const { packSkill } = await import(pathToFileURL(join(PLUGIN_ROOT, 'lib', 'store.js')).href)

let passed = 0
const failures = []

function check(name, condition, detail = '') {
  if (condition) {
    passed += 1
    console.log(`PASS ${name}`)
    return
  }
  failures.push(detail === '' ? name : `${name} — ${detail}`)
  console.log(`FAIL ${name}${detail === '' ? '' : ` — ${detail}`}`)
}

function section(name) {
  console.log(`\n## ${name}`)
}

class CookieJar {
  cookies = new Map()

  absorb(response) {
    for (const line of response.headers.getSetCookie?.() ?? []) {
      const pair = line.split(';', 1)[0] ?? ''
      const at = pair.indexOf('=')
      if (at === -1) continue
      const name = pair.slice(0, at).trim()
      const value = pair.slice(at + 1).trim()
      if (value === '' || /;\s*max-age=0(?:;|$)/iu.test(line)) this.cookies.delete(name)
      else this.cookies.set(name, value)
    }
  }

  header() {
    return [...this.cookies].map(([name, value]) => `${name}=${value}`).join('; ')
  }

  has(name) {
    return this.cookies.has(name)
  }
}

/** The `dsh` executable this run boots: `--dsh <cli>`, `$DSH_CLI`, or `dsh` on PATH. */
function resolveDshCli() {
  const index = process.argv.indexOf('--dsh')
  if (index >= 0) {
    const value = process.argv[index + 1]
    if (value === undefined) throw new Error('--dsh needs the CLI executable path')
    return value
  }
  return process.env.DSH_CLI ?? 'dsh'
}

function writeSampleSkill(directory, { name, description, version, body, files = {} }) {
  mkdirSync(directory, { recursive: true })
  writeFileSync(join(directory, 'SKILL.md'), [
    '---',
    `name: ${name}`,
    `description: ${description}`,
    `version: ${version}`,
    'triggers:',
    '  - test',
    '---',
    '',
    body,
    '',
  ].join('\n'))
  for (const [path, content] of Object.entries(files)) {
    const target = join(directory, path)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, content)
  }
}

function removeJunction(path) {
  try {
    rmdirSync(path)
  } catch {
    // Already absent, or not a junction in this checkout.
  }
}

async function main() {
  const keep = process.argv.includes('--keep')
  const root = mkdtempSync(join(tmpdir(), 'dshx-e2e-'))
  const home = join(root, 'home')
  const profileSource = join(process.env.USERPROFILE ?? process.env.HOME ?? '', '.dsh', 'profiles', 'web')
  const nodeModulesSource = join(profileSource, 'node_modules')
  if (!existsSync(nodeModulesSource)) {
    throw new Error(`No installed web profile at ${profileSource}; run the documented build/install steps first.`)
  }

  const samples = join(root, 'samples')
  const publishDir = join(samples, 'publish-me')
  const freeDir = join(samples, 'team-brief')
  const paidDir = join(samples, 'paid-insights')
  writeSampleSkill(publishDir, {
    name: 'publish-me',
    description: 'A skill published to the store in the e2e run.',
    version: '0.1.0',
    body: 'Use this skill to verify the publish path.',
    files: { 'reference.md': '# Reference\nDeterministic archive input.\n' },
  })
  writeSampleSkill(freeDir, {
    name: 'team-brief',
    description: 'A free organization-library skill.',
    version: '1.0.0',
    body: 'Summarize a team brief.',
  })
  writeSampleSkill(paidDir, {
    name: 'paid-insights',
    description: 'A paid organization-library skill.',
    version: '1.0.0',
    body: 'Produce paid insights.',
  })

  const freePacked = await packSkill(freeDir)
  const paidPacked = await packSkill(paidDir)

  const mock = await startMockSaas({
    token: TOKEN,
    orgCode: ORG,
    library: [
      {
        id: 'lib-free',
        slug: 'team-brief',
        name: 'team-brief',
        description: 'A free organization-library skill.',
        version: '1.0.0',
        zip: freePacked.zip,
        pricingTier: 'FREE',
        pricePts: 0,
      },
      {
        id: 'lib-paid',
        slug: 'paid-insights',
        name: 'paid-insights',
        description: 'A paid organization-library skill.',
        version: '1.0.0',
        zip: paidPacked.zip,
        pricingTier: 'PRO_ORG',
        pricePts: 120,
      },
    ],
  })

  mkdirSync(join(home, 'profiles', 'web'), { recursive: true })
  for (const file of ['package.json', 'cordis.yml', 'pnpm-workspace.yaml']) {
    writeFileSync(join(home, 'profiles', 'web', file), readFileSync(join(profileSource, file)))
  }
  symlinkSync(nodeModulesSource, join(home, 'profiles', 'web', 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')
  writeFileSync(join(home, 'brand.yml'), [
    'product:',
    '  name: DeepSeek Harness E2E',
    'auth:',
    '  enabled: true',
    `  api_base_url: ${mock.url}`,
    `  org_code: ${ORG}`,
    '  aas_platform: true',
    `skills_store_home_url: ${mock.url}`,
    '',
  ].join('\n'))
  // Later layers override by row id; config is a whole-row replacement, so
  // every non-default key this harness needs is restated here.
  writeFileSync(join(home, 'profiles', 'web', 'cordis.patch.yml'), [
    '- id: quseit-skill-store',
    '  name: dsh-quseit-agent/store',
    '  config:',
    '    store:',
    `      apiBaseUrl: ${mock.url}`,
    `      orgCode: ${ORG}`,
    `      storeDir: ${JSON.stringify(join(home, 'store-skills')).replaceAll('\\', '/')}`,
    '    agentSpace:',
    `      apiBaseUrl: ${mock.url}`,
    `      orgCode: ${ORG}`,
    '      enabled: true',
    '- id: quseit-agent',
    '  name: dsh-quseit-agent',
    // The studio suite covers the no-model path; keep it off the network and
    // independent of whichever provider the host profile happens to pin.
    '- id: agent-default-model',
    '  disabled: true',
    '',
  ].join('\n'))

  // An inherited token would mask the sign-in path under test.
  const childEnv = { ...process.env, DSH_HOME: home }
  delete childEnv.QUSEIT_SAAS_TOKEN

  const log = []
  // The installed CLI boots the bundle from the profile; this checkout only
  // supplies the source the profile's bundle already points at or copies.
  const child = spawn(resolveDshCli(), [
    'web', '--no-open', '--port', '0', '--host', '127.0.0.1',
  ], {
    cwd: PLUGIN_ROOT,
    // No static token: the harness signs in through the platform auth API the
    // same way qagent-webui does, so the credential path is exercised.
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
    // A Windows CLI shim is a .cmd file, which only spawns through a shell.
    shell: process.platform === 'win32',
  })
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding('utf8')
    stream.on('data', (chunk) => {
      log.push(chunk)
      if (log.length > 400) log.shift()
    })
  }

  const jar = new CookieJar()
  let base = ''
  let serverExited = false
  child.once('exit', () => { serverExited = true })

  const stop = () => {
    if (serverExited) return
    if (process.platform === 'win32') {
      try {
        execFileSync('taskkill', ['/PID', String(child.pid), '/T', '/F'], { stdio: 'ignore' })
      } catch {
        // The tree already exited.
      }
    } else {
      child.kill('SIGTERM')
    }
  }

  try {
    const ready = await waitForReady(log, () => serverExited, STEP_TIMEOUT_MS)
    base = ready.origin
    const launchUrl = ready.href
    console.log(`dsh ready at ${base}`)

    const call = async (path, { method = 'GET', body, headers = {} } = {}) => {
      const sent = {
        ...(body === undefined ? {} : { 'content-type': 'application/json' }),
        ...(jar.header() === '' ? {} : { cookie: jar.header() }),
        ...headers,
      }
      const response = await fetch(base + path, {
        method,
        headers: sent,
        body: body === undefined ? undefined : JSON.stringify(body),
        redirect: 'manual',
      })
      jar.absorb(response)
      const text = await response.text()
      let json
      try {
        json = JSON.parse(text)
      } catch {
        json = undefined
      }
      return { status: response.status, headers: response.headers, text, json }
    }

    // Studio routes are admitted by Connection, so they ride the same jar as
    // the store; `rawCall` keeps the SSE body as text instead of parsing JSON.
    const rawCall = async (path, { method = 'GET', body } = {}) => {
      const response = await fetch(base + path, {
        method,
        headers: {
          ...(body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(jar.header() === '' ? {} : { cookie: jar.header() }),
        },
        body: body === undefined ? undefined : JSON.stringify(body),
      })
      jar.absorb(response)
      return { status: response.status, headers: response.headers, text: await response.text() }
    }

    section('application without a site login')
    check('an unauthenticated browser is refused by the Host', (await call('/')).status === 401)
    const launch = await fetch(launchUrl, { redirect: 'manual' })
    jar.absorb(launch)
    await launch.body?.cancel()
    check('the launch URL grants the Connection cookie', launch.status === 303
      && [...jar.cookies.keys()].some(name => name.startsWith('dsh-auth-')))
    const spa = await call('/')
    check('the application document serves the SPA directly', spa.status === 200 && spa.text.includes('<script'))
    check('the removed brand override is not injected into the first frame', !spa.text.includes('__DSHX_BRAND__'))
    const storeStatus = await call('/api/skills/status')
    check('the store answers before any platform sign-in', storeStatus.status === 200
      && storeStatus.json?.configured === false && storeStatus.json?.email === null, `${String(storeStatus.status)} ${storeStatus.text.slice(0, 200)}`)
    const account = await call('/api/skills/account')
    check('no platform account is linked yet', account.json?.linked === false, `${String(account.status)} ${account.text.slice(0, 200)}`)
    const libraryBeforeLogin = await call('/api/skills/library')
    check('the store library refuses an unlinked account', libraryBeforeLogin.status === 401
      && libraryBeforeLogin.json?.error === 'saas_account_unlinked', `${String(libraryBeforeLogin.status)} ${libraryBeforeLogin.text.slice(0, 200)}`)
    const aasBeforeLogin = await call('/api/agent-space/status')
    check('AgentSpace stays hidden without an account', aasBeforeLogin.status === 200
      && aasBeforeLogin.json?.enabled === false)

    section('skill store sign-in')
    const crossOrigin = await call('/api/skills/account/login', {
      method: 'POST',
      body: { email: 'qa@quseit.cn', password: 'secret-pass' },
      headers: { origin: 'https://evil.example' },
    })
    check('cross-origin sign-in is rejected', crossOrigin.status === 403)
    const wrongLogin = await call('/api/skills/account/login', {
      method: 'POST',
      body: { email: 'qa@quseit.cn', password: 'wrong-password' },
    })
    check('a wrong platform password is refused', wrongLogin.status === 401, `${String(wrongLogin.status)} ${wrongLogin.text.slice(0, 200)}`)
    const stillUnlinked = await call('/api/skills/account')
    check('a refused sign-in links no account', stillUnlinked.json?.linked === false)
    const login = await call('/api/skills/account/login', {
      method: 'POST',
      body: { email: 'qa@quseit.cn', password: 'secret-pass' },
    })
    check('the store signs in with the platform account', login.status === 200
      && login.json?.ok === true && login.json?.email === 'qa@quseit.cn', `${String(login.status)} ${login.text.slice(0, 200)}`)
    const linked = await call('/api/skills/account')
    check('the platform account is linked after sign-in', linked.json?.linked === true
      && linked.json?.email === 'qa@quseit.cn')
    const storeSignedIn = await call('/api/skills/status')
    check('the store reports the linked account', storeSignedIn.status === 200
      && storeSignedIn.json?.configured === true && storeSignedIn.json?.email === 'qa@quseit.cn')
    const aasStatus = await call('/api/agent-space/status')
    check('AgentSpace status follows the organization entitlement', aasStatus.status === 200
      && aasStatus.json?.enabled === true)

    section('preview and publish')
    const preview = await call('/api/skills/preview', { method: 'POST', body: { dir: publishDir } })
    check('preview returns the archive digest', preview.status === 200 && /^[0-9a-f]{64}$/u.test(preview.json?.sha256 ?? ''))
    check('preview lists the packed files', Array.isArray(preview.json?.files) && preview.json.files.includes('SKILL.md'))
    const previewAgain = await call('/api/skills/preview', { method: 'POST', body: { dir: publishDir } })
    check('preview is deterministic', previewAgain.json?.sha256 === preview.json?.sha256)
    const stale = await call('/api/skills/publish', {
      method: 'POST',
      body: { dir: publishDir, previewHash: '0'.repeat(64) },
    })
    check('publish rejects a stale preview hash', stale.status === 409 && stale.json?.error === 'content_changed')
    const published = await call('/api/skills/publish', {
      method: 'POST',
      body: { dir: publishDir, previewHash: preview.json?.sha256 },
    })
    check('publish submits the version for review', published.status === 200 && published.json?.status === 'IN_REVIEW')
    const upstreamWrites = mock.state.requests.filter(request => request.method === 'POST')
    check('every upstream write carried an Idempotency-Key', upstreamWrites.length > 0 && upstreamWrites.every(request => request.idempotencyKey))
    check('every upstream call carried the bearer token', mock.state.requests.every(request => request.authenticated))
    const republish = await call('/api/skills/publish', {
      method: 'POST',
      body: { dir: publishDir, previewHash: preview.json?.sha256 },
    })
    check('a version under review blocks re-upload', republish.status === 409)
    const mine = await call('/api/skills/mine')
    check('mine lists the published skill', mine.status === 200
      && Array.isArray(mine.json) && mine.json.some(entry => entry.slug === 'publish-me' && entry.status === 'IN_REVIEW'))

    section('library, purchase, install')
    const library = await call('/api/skills/library')
    check('library lists the seeded skills', library.status === 200
      && Array.isArray(library.json?.items)
      && library.json.total === library.json.items.length
      && ['team-brief', 'paid-insights'].every(slug => library.json.items.some(entry => entry.slug === slug)))
    const detail = await call('/api/skills/detail?id=lib-free')
    check('detail reads one skill', detail.status === 200 && detail.json?.slug === 'team-brief')
    const quote = await call('/api/skills/quote', { method: 'POST', body: { id: 'lib-paid' } })
    check('quote reports the paid tier', quote.status === 200 && quote.json?.price_pts === 120 && quote.json?.purchased === false)
    const blocked = await call('/api/skills/install', { method: 'POST', body: { id: 'lib-paid', version: '1.0.0' } })
    check('unpurchased protected install returns 402', blocked.status === 402 && blocked.json?.error === 'skill_not_purchased')
    const purchase = await call('/api/skills/purchase', { method: 'POST', body: { id: 'lib-paid' } })
    check('purchase succeeds', purchase.status === 200)
    const install = await call('/api/skills/install', { method: 'POST', body: { id: 'lib-paid', version: '1.0.0' } })
    check('install extracts the paid skill', install.status === 200 && install.json?.installed === 'paid-insights')
    const installedPath = join(home, 'store-skills', 'paid-insights', 'SKILL.md')
    check('installed skill lands under $DSH_HOME/store-skills', existsSync(installedPath))
    const installed = await call('/api/skills/installed')
    check('installed list reports the skill', installed.status === 200
      && Array.isArray(installed.json?.skills) && installed.json.skills.some(entry => entry.slug === 'paid-insights'))
    const uninstall = await call('/api/skills/uninstall', { method: 'POST', body: { slug: 'paid-insights' } })
    check('uninstall removes the store skill', uninstall.status === 200 && !existsSync(installedPath))

    section('AgentSpace')
    const ticket = await call('/api/agent-space/sso', { method: 'POST' })
    check('SSO returns an http(s) entry URL', ticket.status === 200 && /^https?:\/\//u.test(ticket.json?.url ?? ''))
    const pushPreview = await call('/api/skills/preview', { method: 'POST', body: { dir: publishDir } })
    const pushStale = await call('/api/agent-space/push', {
      method: 'POST',
      body: { dir: publishDir, previewHash: 'f'.repeat(64) },
    })
    check('push rejects a stale preview hash', pushStale.status === 409 && pushStale.json?.error === 'content_changed')
    const push = await call('/api/agent-space/push', {
      method: 'POST',
      body: { dir: publishDir, previewHash: pushPreview.json?.sha256 },
    })
    check('push reports the private-library status', push.status === 200 && push.json?.status === 'pushed')
    const pushAgain = await call('/api/agent-space/push', {
      method: 'POST',
      body: { dir: publishDir, previewHash: pushPreview.json?.sha256 },
    })
    check('repeating an identical push is already_exists', pushAgain.status === 200 && pushAgain.json?.status === 'already_exists')
    check('the mock recorded exactly one push', mock.state.pushes.length === 1)
    const receipts = await call('/api/agent-space/receipts')
    check('receipts list the latest push', receipts.status === 200
      && Array.isArray(receipts.json?.pushes) && receipts.json.pushes[0]?.slug === 'publish-me')

    section('token renewal')
    await fetch(`${mock.url}/__expire_tokens`, { method: 'POST' })
    const renewed = await call('/api/skills/mine')
    check('an expired access token is renewed and the call retried', renewed.status === 200 && Array.isArray(renewed.json))
    check('the platform served exactly one refresh exchange', mock.state.refreshes === 1)

    section('stale platform session')
    // Revoking the refresh cookie matches a platform-side sign-out: the stored
    // access token is refused too, so the next store call cannot renew.
    await fetch(`${mock.url}/__revoke_refresh`, { method: 'POST' })
    const staleLibrary = await call('/api/skills/library')
    check('a platform session that cannot be renewed ends the store sign-in', staleLibrary.status === 401)
    const forgotten = await call('/api/skills/account')
    check('the refused account is forgotten', forgotten.json?.linked === false)
    const hiddenAgain = await call('/api/agent-space/status')
    check('AgentSpace hides after the session ends', hiddenAgain.status === 200 && hiddenAgain.json?.enabled === false)
    const relogin = await call('/api/skills/account/login', {
      method: 'POST',
      body: { email: 'qa@quseit.cn', password: 'secret-pass' },
    })
    check('the platform signs in again after the session expired', relogin.status === 200)
    check('the store library is available again', (await call('/api/skills/library')).status === 200)

    section('skill studio')
    const studioNoModel = await rawCall('/api/skill-studio/chat', {
      method: 'POST',
      body: { messages: [{ role: 'user', content: '你好' }] },
    })
    check('chat answers an SSE error when no model can serve it',
      studioNoModel.status === 200
        && (studioNoModel.text.includes('model_not_configured') || studioNoModel.text.includes('provider_error')),
      `${String(studioNoModel.status)} ${studioNoModel.text.slice(0, 200)}`)

    const invalidStudio = await rawCall('/api/skill-studio/compile', {
      method: 'POST',
      body: { content: '# no frontmatter' },
    })
    check('compile rejects a product without frontmatter',
      invalidStudio.status === 200
        && invalidStudio.text.includes('"step":"validate","status":"error"')
        && invalidStudio.text.includes('invalid_frontmatter'),
      invalidStudio.text.slice(0, 300))

    const studioContent = [
      '---',
      'name: e2e-studio-skill',
      'description: A skill written by the skill studio e2e run.',
      'whenToUse: When the e2e harness wants a studio skill',
      '---',
      '',
      '# E2E Studio Skill',
      '',
      '## Verification',
      '- [ ] written by the compile route',
      '',
    ].join('\n')
    const compiled = await rawCall('/api/skill-studio/compile', {
      method: 'POST',
      body: { content: studioContent },
    })
    check('compile writes the skill bundle',
      compiled.status === 200
        && compiled.text.includes('event: result')
        && compiled.text.includes('"slug":"e2e-studio-skill"')
        && existsSync(join(home, 'skills', 'e2e-studio-skill', 'SKILL.md')),
      compiled.text.slice(0, 300))

    const conflict = await rawCall('/api/skill-studio/compile', {
      method: 'POST',
      body: { content: studioContent },
    })
    check('an existing slug is refused without overwrite',
      conflict.text.includes('name_conflict'), conflict.text.slice(0, 300))

    const overwritten = await rawCall('/api/skill-studio/compile', {
      method: 'POST',
      body: { content: studioContent.replace('E2E Studio Skill', 'E2E Studio Skill v2'), overwrite: true },
    })
    check('overwrite replaces the bundle',
      overwritten.text.includes('event: result')
        && readFileSync(join(home, 'skills', 'e2e-studio-skill', 'SKILL.md'), 'utf8').includes('v2'))

    section('sign-out and rate limit')
    const loginsBefore = mock.state.logins.filter(entry => entry.ok).length
    const logout = await call('/api/skills/account/logout', { method: 'POST' })
    check('sign-out forgets the store account', logout.status === 200
      && (await call('/api/skills/account')).json?.linked === false)
    check('the store library closes after sign-out', (await call('/api/skills/library')).status === 401)
    check('the application itself stays open after sign-out', (await call('/')).status === 200)
    const afterLogout = await call('/api/skills/account/login', {
      method: 'POST',
      body: { email: 'qa@quseit.cn', password: 'secret-pass' },
    })
    check('the next sign-in reaches the platform again', afterLogout.status === 200
      && mock.state.logins.filter(entry => entry.ok).length === loginsBefore + 1)

    // The store allows ten failures per address per window (the shipped default).
    for (let attempt = 1; attempt <= 10; attempt += 1) {
      const failed = await call('/api/skills/account/login', {
        method: 'POST',
        body: { email: 'qa@quseit.cn', password: 'wrong-password' },
      })
      check(`failed sign-in ${String(attempt)} answers 401`, failed.status === 401)
    }
    const limited = await call('/api/skills/account/login', {
      method: 'POST',
      body: { email: 'qa@quseit.cn', password: 'wrong-password' },
    })
    check('the eleventh failed sign-in is rate limited', limited.status === 429 && limited.json?.error === 'rate_limited')
  } finally {
    stop()
    removeJunction(join(home, 'profiles', 'web', 'node_modules'))
    await mock.close()
    if (keep) {
      console.log(`\nkept artifacts in ${root}`)
    } else {
      rmSync(root, { recursive: true, force: true })
    }
  }

  console.log(`\n${String(passed)} passed, ${String(failures.length)} failed`)
  if (failures.length > 0) {
    for (const failure of failures) console.log(`  - ${failure}`)
    console.log('\n--- server log tail ---')
    console.log(log.join(''))
    process.exitCode = 1
  }
}

/**
 * Wait for the launcher's ready line and return the tokenized launch URL.
 * @param {string[]} log - captured launcher output.
 * @param {() => boolean} exited - whether the child already died.
 * @param {number} timeoutMs - overall boot budget.
 * @returns {Promise<URL>} the launch URL carrying the Connection token.
 */
async function waitForReady(log, exited, timeoutMs) {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const text = log.join('')
    const match = /dsh web: (http:\/\/[^\s]+)/u.exec(text)
    if (match !== null) return new URL(match[1])
    if (exited()) throw new Error(`dsh web exited before it was ready:\n${text}`)
    await new Promise(resolve => setTimeout(resolve, 500))
  }
  throw new Error(`dsh web did not become ready within ${String(timeoutMs)}ms:\n${log.join('')}`)
}

await main()
