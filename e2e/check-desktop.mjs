/**
 * Launch the unpackaged Desktop shell against an isolated `$DSH_HOME` and read
 * the first rendered frame through its renderer inspector.
 *
 * The development launcher already exposes the renderer on port 9222 and the
 * main process on 9229; this script only waits for that endpoint and evaluates
 * `location.href` plus the visible text, so the application shell is
 * observable without driving the GUI by hand. It also reports the sidebar
 * brand mark: the bundle's own logo asset URL and whether the image decoded.
 * A fresh home opens on the stock
 * welcome window, so the probe dismisses it and reads the workspace document
 * behind it. The skill store signs in from its settings section, not from the
 * first document.
 *
 * Usage: `node e2e/check-desktop.mjs --home <home-dir> [--repository <harness-checkout>]
 *        [--timeout 150000] [--keep-open] [--port <renderer-port>] [--main-port <inspector-port>]`
 *
 * The unpackaged Desktop shell belongs to a deepseek-harness checkout, which
 * is not part of this repository: pass it as `--repository` or set
 * `$DSH_REPOSITORY`. The packaged app (what this plugin is installed into)
 * needs neither; this probe only drives a development shell.
 */

import { spawn, execFileSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const arguments_ = process.argv.slice(2)
const option = (name, fallback) => {
  const index = arguments_.indexOf(`--${name}`)
  return index < 0 ? fallback : arguments_[index + 1]
}

const repositoryOption = option('repository', process.env.DSH_REPOSITORY)
if (repositoryOption === undefined) {
  throw new Error('check-desktop needs the deepseek-harness checkout that owns the unpackaged Desktop shell: pass --repository <dir> or set DSH_REPOSITORY')
}
const repository = resolve(repositoryOption)
const home = resolve(option('home', resolve(process.env.LOCALAPPDATA ?? '', 'Temp', 'dshx-desktop-home')))
const timeout = Number(option('timeout', '150000'))
const rendererPort = Number(option('port', '9222'))
// A second isolated run can coexist with an already running shell, which owns
// the default 9229 main inspector.
const mainPort = Number(option('main-port', process.env.DSH_DESKTOP_MAIN_INSPECT_PORT ?? '9229'))
const electronDist = process.env.ELECTRON_OVERRIDE_DIST_PATH
const electron = resolve(repository, 'apps', 'desktop', 'node_modules', 'electron')

if (!existsSync(electron)) throw new Error(`electron package is missing at ${electron}`)

const { ELECTRON_RUN_AS_NODE: _nodeMode, ...inherited } = process.env
const environment = {
  ...inherited,
  DSH_HOME: home,
  DSH_DESKTOP_USER_DATA_DIR: resolve(home, 'user-data'),
  DSH_DESKTOP_OPEN_DEVTOOLS: '0',
  ELECTRON_ENABLE_LOGGING: '1',
  ...(electronDist === undefined || electronDist === '' ? {} : { ELECTRON_OVERRIDE_DIST_PATH: electronDist }),
  // A direct launch bypasses `scripts/dev.ts`, which is what normally points
  // the unpackaged shell at the prepared primary runtime.
  ...(process.env.DSH_DESKTOP_PRIMARY_RUNTIME_DIR === undefined
    ? { DSH_DESKTOP_PRIMARY_RUNTIME_DIR: resolve(repository, 'apps', 'desktop', '.desktop-build', 'targets',
        process.platform === 'win32' ? 'win-x64' : `mac-${process.arch}`, 'runtime', 'primary-runtime') }
    : {}),
}

// The launcher always re-prepares the primary runtime, which downloads the
// Python payload from GitHub; a prebuilt Electron and an already prepared
// development project let the shell start without that network dependency.
const direct = (electronDist ?? '') !== '' && existsSync(resolve(repository, 'apps', 'desktop', '.desktop-build', 'development', 'project', 'package.json'))
const [command, launcherArguments] = direct
  ? [
      resolve(electronDist, process.platform === 'win32' ? 'electron.exe' : 'electron'),
      [
        `--inspect=127.0.0.1:${String(mainPort)}`,
        `--remote-debugging-port=${String(rendererPort)}`,
        `--user-data-dir=${resolve(home, 'user-data')}`,
        resolve(repository, 'apps', 'desktop'),
      ],
    ]
  : ['pnpm', ['--filter', '@deepseek-ai/dsh-desktop', 'run', 'start']]
const launcher = spawn(command, launcherArguments, {
  cwd: repository,
  env: environment,
  shell: process.platform === 'win32' && !direct,
  stdio: ['ignore', 'pipe', 'pipe'],
})
let output = ''
launcher.stdout.on('data', chunk => { output += chunk })
launcher.stderr.on('data', chunk => { output += chunk })

const deadline = Date.now() + timeout
const pause = milliseconds => new Promise(ready => setTimeout(ready, milliseconds))

async function pageTargets() {
  try {
    const response = await fetch(`http://127.0.0.1:${String(rendererPort)}/json/list`, { signal: AbortSignal.timeout(2_000) })
    if (!response.ok) return []
    const targets = await response.json()
    return targets.filter(target => target.type === 'page' && typeof target.webSocketDebuggerUrl === 'string')
  } catch {
    return []
  }
}

/**
 * The workspace document, or the stock welcome window while it is still up.
 * A fresh home shows the welcome first; the workspace document it precedes is
 * hidden behind it, so this probe has to dismiss the welcome rather than
 * report its text and call the Desktop healthy.
 */
async function pageTarget() {
  const targets = await pageTargets()
  return targets.find(target => target.url.startsWith('dsh-app://app')) ?? targets[0]
}

async function evaluate(target, expression) {
  const socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((ready, reject) => {
    socket.addEventListener('open', ready, { once: true })
    socket.addEventListener('error', () => reject(new Error('renderer inspector closed before the evaluation')), { once: true })
  })
  const id = 1
  const result = new Promise((ready, reject) => {
    const timer = setTimeout(() => reject(new Error('renderer evaluation timed out')), 15_000)
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(String(event.data))
      if (message.id !== id) return
      clearTimeout(timer)
      if (message.error !== undefined) reject(new Error(JSON.stringify(message.error)))
      else ready(message.result?.result?.value)
    })
  })
  socket.send(JSON.stringify({ id, method: 'Runtime.evaluate', params: { expression, returnByValue: true, awaitPromise: true } }))
  try { return await result } finally { socket.close() }
}

let target
try {
  while (target === undefined && Date.now() < deadline && launcher.exitCode === null) {
    await pause(1_000)
    target = await pageTarget()
  }
  if (target === undefined) {
    const failed = /Desktop Host authentication failed|Error:|ENOENT/.exec(output)
    throw new Error(failed === null
      ? `no renderer target after ${String(timeout)} ms\n${output.slice(-2_000)}`
      : `launcher failed: ${failed[0]}\n${output.slice(-2_000)}`)
  }
  // The SPA mounts after the shell's first frame and boots its plugins; read
  // until the placeholder is replaced or the settle window expires.
  const expression = `JSON.stringify({
    href: location.href.replace(location.search, location.search === '' ? '' : '?<redacted>'),
    title: document.title,
    forms: document.forms.length,
    // The sidebar brand mark is this bundle's own occupant: report its served
    // URL and whether the image decoded, so a broken asset route is visible.
    logo: (() => {
      const image = document.querySelector('img[src*="logo-qbuilder"], img[src^="data:image/png"]')
      if (image === null) return null
      const src = image.getAttribute('src') ?? ''
      return {
        // The mark is inlined, so print the prefix rather than the whole payload.
        src: src.startsWith('data:') ? src.slice(0, 24) + '…' : src,
        inline: src.startsWith('data:'),
        loaded: image.complete && image.naturalWidth > 0,
        width: image.naturalWidth,
      }
    })(),
    text: document.body.innerText.replace(/\\s+/g, ' ').trim().slice(0, 400),
  })`
  const settleDeadline = Date.now() + 45_000
  let snapshot = ''
  let skippedWelcome = false
  while (Date.now() < settleDeadline) {
    await pause(2_000)
    // Each renderer navigation replaces the inspector target, so re-resolve it.
    const targets = await pageTargets()
    const welcome = targets.find(target => target.url.includes('welcome.html'))
    // The stock welcome window sits in front of a hidden workspace; skip it so
    // the reading below describes the application the user actually gets.
    if (welcome !== undefined && !skippedWelcome) {
      skippedWelcome = true
      await evaluate(welcome, `document.getElementById('skip-key')?.click(); 'clicked'`).catch(() => undefined)
      continue
    }
    const current = targets.find(target => target.url.startsWith('dsh-app://app'))
    if (current === undefined) continue
    try {
      snapshot = await evaluate(current, expression)
    } catch {
      continue
    }
    const { text } = JSON.parse(snapshot)
    if (!/Loading plugins/u.test(text) && text !== '') break
  }
  if (snapshot === '') throw new Error('renderer did not answer after the shell loaded')
  if (process.env.DSHX_DESKTOP_DUMP === '1') console.error(output.slice(-4_000))
  console.log(snapshot)

  // The shell only mirrors its own window; check the Host surface it booted.
  const ready = /dsh web: (http:\/\/\S+)/u.exec(output)?.[1]
  if (ready !== undefined) {
    const launch = await fetch(ready, { redirect: 'manual', signal: AbortSignal.timeout(10_000) })
    const header = launch.headers.get('set-cookie')
    await launch.body?.cancel()
    let surface = null
    if (header !== null) {
      const cookie = header.split(';')[0]
      const page = await fetch(new URL('/', ready), { headers: { cookie }, signal: AbortSignal.timeout(10_000) })
      const html = await page.text()
      // The store section is a profile row like any other: the Host must answer
      // its API, and the renderer's boot roster must carry its client bundle.
      // Roster URLs are exact (`?rev=`) keys, so probe the advertised one.
      const storeStatus = await fetch(new URL('/api/skills/status', ready), { headers: { cookie }, signal: AbortSignal.timeout(10_000) })
      const store = await storeStatus.json().catch(() => ({}))
      // Fetch the page's own script URL: bundle routes are keyed by the exact
      // composed URL, so only the advertised (combo) reference resolves.
      const sources = [...html.matchAll(/(?:src|href)="(plugins\/[^"]+)"/gu)].map(match => match[1].replaceAll('&amp;', '&'))
      const roster = [...new Set([...html.matchAll(/(dsh-bundle-qbuilder)\/client\.js/gu)].map(match => match[1]))].sort()
      const storeSource = sources.find(source => source.includes('dsh-bundle-qbuilder/client.js'))
      const storeClient = storeSource === undefined
        ? null
        : (await fetch(new URL(storeSource, ready), { headers: { cookie }, signal: AbortSignal.timeout(10_000) })).status
      surface = {
        status: page.status,
        brandInjected: html.includes('__DSHX_BRAND__'),
        // Without a Host-side wall the first document is the application index;
        // a wall-owning Host answers with its own minimal login form instead.
        loginWall: html.includes('id="password"'),
        byteLength: html.length,
        store: {
          status: storeStatus.status,
          configured: store.configured ?? null,
          roster,
          client: storeClient,
        },
      }
    }
    console.log(JSON.stringify({ tokenExchange: launch.status, cookieIssued: header !== null, surface }))
  }
} finally {
  // `--keep-open` leaves the window up so the surface can be inspected by hand.
  if (!arguments_.includes('--keep-open')) {
    if (process.platform === 'win32') {
      try { execFileSync('taskkill', ['/PID', String(launcher.pid), '/T', '/F'], { stdio: 'ignore' }) } catch { /* already gone */ }
    } else {
      launcher.kill('SIGTERM')
    }
  } else {
    console.log(`launcher left running (pid ${String(launcher.pid)})`)
  }
}
