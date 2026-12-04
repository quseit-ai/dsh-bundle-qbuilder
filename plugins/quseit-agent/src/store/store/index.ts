import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
// Side-effect type import: declaration-merges `ctx.commands` (the optional
// child this plugin registers its slash command into).
import type {} from '@deepseek-ai/dsh-commands'
import type {} from '@deepseek-ai/dsh-plugin-manager/types'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { SkillCandidate, SkillDefinition, SkillProvider, SkillProviderControl } from '@deepseek-ai/dsh-skill'
import z from '@deepseek-ai/schemastery'
import {
  archiveHash,
  DEFAULT_LIMITS,
  extractSkill,
  packSkill,
  readManifest,
  SAAS_ACCOUNT_SERVICE,
  SaasClient,
  SaasError,
  type PackOverrides,
  type PackedSkill,
  type SaasAccountService,
  type SaasSession,
  type SkillManifest,
} from '../skill-pack/index.ts'
import { registerStoreTools } from './tools.ts'
import type { StoreInstallResult, StorePreview, StorePublishResult } from './tools.ts'
import { registerStoreCommands } from './commands.ts'
import { InvalidApiBaseUrlError, normalizeApiBaseUrl } from './network.ts'
import { skillStoreDomainSpec, type Installation, type StoreAccount } from './spec.ts'

// Re-exported for the package tests (the built `lib/` is their import surface).
export { registerStoreTools } from './tools.ts'
export type { StoreToolsDeps, StoreToolContext } from './tools.ts'
export {
  latestVersion,
  normalizeEntry,
  normalizeLibrary,
  pickTarget,
  queryTerms,
  searchEntries,
} from './market.ts'
export type { MarketEntry, TargetCandidate, TargetResolution } from './market.ts'

const PREFIX = '/api/skills'
const STORE_RANK = 300
/** Renew an access token slightly before the platform would refuse it. */
const TOKEN_SKEW_MS = 60_000

export interface Config {
  /** Skills-store API origin; must be http(s). */
  apiBaseUrl: string
  /** Organization code sent with every request. */
  orgCode: string
  /** Credential reference holding the store bearer token. */
  tokenRef: string
  /** Credential reference holding the password saved by "remember account and password". */
  rememberRef: string
  /** Installed store skills root. */
  storeDir: string
  /** Per-request network timeout. */
  timeoutMs: number
  /** Maximum JSON request body for store routes. */
  maxBodyBytes: number
  /** Failed store sign-in window in milliseconds. */
  loginRateLimitWindowMs: number
  /** Failed store sign-ins allowed per remote address within the window. */
  loginRateLimitMaxAttempts: number
}

export const Config: z<Config> = z.object({
  apiBaseUrl: z.string().default('https://api.quseit.cn'),
  orgCode: z.string().default('QUSEIT66'),
  tokenRef: z.string().default('QUSEIT_SAAS_TOKEN'),
  rememberRef: z.string().default('QUSEIT_SAAS_PASSWORD'),
  storeDir: z.string().default(dshHomePath('store-skills')),
  timeoutMs: z.natural().min(1).default(15_000),
  maxBodyBytes: z.natural().min(1).default(64 * 1024),
  loginRateLimitWindowMs: z.natural().min(1).default(60_000),
  loginRateLimitMaxAttempts: z.natural().min(1).default(10),
})

export const name = 'dshx-skill-store'
export const inject = ['webServer', 'connection', 'storageDomain', 'credentials', 'skills', 'tools', 'workingDirectory']

class StoreError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

async function readJson(req: IncomingMessage, maxBytes: number): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
    size += buffer.byteLength
    if (size > maxBytes) throw new StoreError(413, 'body_too_large', 'Request body is too large.')
    chunks.push(buffer)
  }
  if (chunks.length === 0) throw new StoreError(400, 'bad_request', 'A JSON body is required.')
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new StoreError(400, 'bad_request', 'Request body is not valid JSON.')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new StoreError(400, 'bad_request', 'Request body must be a JSON object.')
  }
  return parsed as Record<string, unknown>
}

function requireField(body: Record<string, unknown>, key: string): string {
  const value = body[key]
  if (typeof value !== 'string' || value === '') throw new StoreError(400, 'bad_request', `"${key}" must be a non-empty string.`)
  return value
}

function stripFrontmatter(text: string): string {
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/u.exec(text)
  return match === null ? text : text.slice(match[0].length)
}

interface MineEntry {
  id?: unknown
  slug?: unknown
  versions?: unknown
}

/**
 * Local skills-store service: packs and publishes skills to the Quseit SaaS,
 * proxies the organization library, and installs purchased skills below the
 * store root where a skill provider exposes them.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  if (!/^https?:\/\//u.test(config.apiBaseUrl)) {
    throw new Error('dshx-skill-store: apiBaseUrl must be an http(s) origin')
  }
  const domain = await ctx.storageDomain.open(skillStoreDomainSpec)
  ctx.effect(() => () => domain.close(), 'dshx-skill-store: close domain')
  const installations = domain.table('installations')
  const loginAttempts = domain.table('login_attempts')
  await mkdir(config.storeDir, { recursive: true, mode: 0o700 })

  const global = domain.global
  const account = (): StoreAccount | undefined => global.get().account

  /** Configured origin; the runtime override replaces it while set. */
  const defaultApiBaseUrl = config.apiBaseUrl.replace(/\/+$/u, '')

  /** The origin store calls use right now. */
  function apiBaseUrl(): string {
    return global.get().network?.apiBaseUrl ?? defaultApiBaseUrl
  }

  /**
   * Platform sign-in is reachable by any browser that holds this Host's
   * Connection cookie, so refusals are counted per remote address. Only a
   * credential refusal is a failure; an unreachable platform must not lock
   * the form.
   */
  function loginAttemptKey(req: IncomingMessage): string {
    return createHash('sha256').update(req.socket.remoteAddress ?? 'unknown').digest('hex')
  }

  async function assertLoginAllowed(key: string): Promise<void> {
    const record = loginAttempts.get(key)
    if (record === undefined) return
    const recent = record.recent.filter(at => at > Date.now() - config.loginRateLimitWindowMs)
    if (recent.length >= config.loginRateLimitMaxAttempts) {
      throw new StoreError(429, 'rate_limited', 'Too many failed attempts; wait and try again.')
    }
  }

  async function recordLoginFailure(key: string): Promise<void> {
    const cutoff = Date.now() - config.loginRateLimitWindowMs
    const recent = [...(loginAttempts.get(key)?.recent ?? []).filter(at => at > cutoff), Date.now()]
    await loginAttempts.put(key, { recent })
  }

  function recordFrom(session: SaasSession, email: string): StoreAccount {
    return {
      email,
      accessToken: session.accessToken,
      refreshToken: session.refreshToken ?? '',
      // 0 means the platform declared no lifetime; only a refusal rules it out.
      expiresAt: session.expiresIn === undefined ? 0 : Date.now() + session.expiresIn * 1000,
    }
  }

  /** Keep the access token mirrored in the credential the AgentSpace row reads. */
  async function persist(session: SaasSession, email: string): Promise<void> {
    await global.set({ ...global.get(), account: recordFrom(session, email) })
    await ctx.credentials.set(credentialRef(config.tokenRef), session.accessToken)
  }

  /** The bearer token store calls use; the signed-in account wins over the credential. */
  async function token(): Promise<string | undefined> {
    const stored = account()
    if (stored !== undefined) return stored.accessToken
    const resolved = await ctx.credentials.resolve(credentialRef(config.tokenRef))
    return resolved?.value
  }

  /**
   * The renewal in flight. The platform rotates the refresh token on use, so
   * two probes that overlapped would spend the same value twice; the loser is
   * refused, and reading that refusal as a sign-out would drop a valid
   * session. Concurrent callers share the one exchange.
   */
  let renewal: Promise<StoreAccount | undefined> | undefined

  /** Exchange the refresh token once for every concurrent caller. */
  function renewToken(): Promise<StoreAccount | undefined> {
    renewal ??= refreshAccount().finally(() => { renewal = undefined })
    return renewal
  }

  /**
   * Exchange the refresh token for a new access token. `undefined` means the
   * platform refused the account; a transport failure is thrown so the caller
   * can tell an outage from a sign-out.
   */
  async function refreshAccount(): Promise<StoreAccount | undefined> {
    const stored = account()
    if (stored === undefined || stored.refreshToken === '') return undefined
    try {
      await persist(await client.renewSession(stored.refreshToken), stored.email)
      return account()
    } catch (error) {
      // A renewal that lost a rotation race is not a refusal: when the stored
      // tokens moved on, the exchange that won already produced the account.
      const current = account()
      if (current !== undefined
        && (current.refreshToken !== stored.refreshToken || current.accessToken !== stored.accessToken)) {
        return current
      }
      if (error instanceof SaasError && error.status === 401) {
        ctx.logger.warn('dshx-skill-store: the platform refused the stored account')
        // The session is gone; the next account probe should ask for a
        // sign-in instead of showing a signed-in store whose calls all 401.
        await forgetAccount()
        return undefined
      }
      ctx.logger.warn(`dshx-skill-store: token renewal failed: ${String(error)}`)
      throw error
    }
  }

  /**
   * Confirm the linked account still authenticates, renewing an access token
   * that is at or near its expiry. Unlike {@link renewToken} this does not
   * force an exchange, so the store's status probe stays offline while the
   * token is good.
   * @returns the account, or `undefined` when the platform refused it.
   * @throws when the platform could not be asked; that is not a refusal.
   */
  async function verify(): Promise<StoreAccount | undefined> {
    const stored = account()
    if (stored === undefined) return undefined
    if (stored.expiresAt === 0 || stored.expiresAt - TOKEN_SKEW_MS > Date.now()) return stored
    return renewToken()
  }

  async function forgetAccount(): Promise<void> {
    const rest = { ...global.get() }
    delete rest.account
    await global.set(rest)
    try {
      await ctx.credentials.unset(credentialRef(config.tokenRef))
    } catch {
      // An environment-provided credential cannot be removed; the account
      // record above already stops it from reaching the store.
    }
  }

  /**
   * The sign-in credentials the dialog prefills. Unlike the account tokens,
   * this is an explicit opt-in ("remember account and password") and only the
   * same-origin form reads it back.
   */
  async function rememberedCredentials(): Promise<{ email: string; password: string }> {
    let password = ''
    try {
      password = (await ctx.credentials.resolve(credentialRef(config.rememberRef)))?.value ?? ''
    } catch {
      password = ''
    }
    return { email: global.get().rememberedEmail ?? '', password }
  }

  /** Store the credentials "remember account and password" keeps. */
  async function rememberCredentials(email: string, password: string): Promise<void> {
    await ctx.credentials.set(credentialRef(config.rememberRef), password)
    await global.set({ ...global.get(), rememberedEmail: email })
  }

  /** Drop remembered credentials; an absent record is already cleared. */
  async function forgetRemembered(): Promise<void> {
    const rest = { ...global.get() }
    delete rest.rememberedEmail
    await global.set(rest)
    try {
      await ctx.credentials.unset(credentialRef(config.rememberRef))
    } catch {
      // An environment-provided credential cannot be removed; the cleared
      // email already stops the dialog from prefilling it.
    }
  }

  const client = new SaasClient({
    // Read per request: the network dialog may retarget the store live.
    baseUrl: apiBaseUrl,
    orgCode: config.orgCode,
    timeoutMs: config.timeoutMs,
    token,
    // The platform refused the stored token, which can happen before the
    // lifetime it declared has run out; exchange the refresh token now.
    renew: async (): Promise<string | undefined> => (await renewToken())?.accessToken,
  })

  // The skill store signs in once for its own surface; other host plugins can
  // consume this service rather than holding a second account.
  const accounts: SaasAccountService = {
    current: account,
    token,
    verify,
    login: async (email: string, password: string): Promise<StoreAccount> => {
      const session = await client.login(email, password)
      await persist(session, email)
      return recordFrom(session, email)
    },
    logout: forgetAccount,
    client: () => client,
  }
  ctx.provide(SAAS_ACCOUNT_SERVICE, accounts)

  let invalidate: () => void = () => {}

  async function installedSkill(slug: string): Promise<{ record: Installation; path: string } | undefined> {
    const record = installations.get(slug)
    if (record === undefined) return undefined
    const path = join(config.storeDir, slug, 'SKILL.md')
    try {
      await stat(path)
    } catch {
      return undefined
    }
    return { record, path }
  }

  function candidateFor(record: Installation, manifest: SkillManifest): SkillCandidate {
    return {
      name: manifest.slug,
      description: manifest.description,
      path: join(config.storeDir, record.slug, 'SKILL.md'),
      invocation: { modelInvocable: true, userInvocable: true },
      source: 'store',
      provider: 'dshx-skill-store',
      rank: STORE_RANK,
      locator: record.slug,
      metadata: { version: record.version, skillId: record.skillId },
    }
  }

  const provider: SkillProvider = {
    name: 'dshx-skill-store',
    list: async () => {
      const candidates: SkillCandidate[] = []
      for (const [slug, record] of installations.entries()) {
        const installed = await installedSkill(slug)
        if (installed === undefined) continue
        try {
          candidates.push(candidateFor(record, await readManifest(join(config.storeDir, slug))))
        } catch {
          // A damaged installation is skipped rather than failing the whole catalog.
        }
      }
      return candidates
    },
    get: async (candidate): Promise<SkillDefinition | undefined> => {
      const slug = typeof candidate.locator === 'string' ? candidate.locator : undefined
      if (slug === undefined) return undefined
      const installed = await installedSkill(slug)
      if (installed === undefined) return undefined
      const text = await readFile(installed.path, 'utf8')
      const manifest = await readManifest(join(config.storeDir, slug))
      return {
        name: manifest.slug,
        description: manifest.description,
        path: installed.path,
        content: stripFrontmatter(text),
        invocation: { modelInvocable: true, userInvocable: true },
        source: 'store',
        provider: 'dshx-skill-store',
        metadata: { version: installed.record.version, skillId: installed.record.skillId },
      }
    },
  }

  ctx.effect(() => {
    const dispose = ctx.skills.registerProvider((control: SkillProviderControl) => {
      invalidate = control.invalidate
      return provider
    })
    return () => {
      invalidate = () => {}
      dispose()
    }
  }, 'dshx-skill-store: provider')

  function failure(res: ServerResponse, error: unknown): void {
    if (error instanceof StoreError) {
      sendJson(res, error.status, { error: error.code, message: error.message })
      return
    }
    if (error instanceof SaasError) {
      sendJson(res, error.status === 402 ? 402 : error.status, { error: error.code, message: error.message })
      return
    }
    ctx.logger.warn(`dshx-skill-store: ${String(error)}`)
    sendJson(res, 500, { error: 'internal', message: 'The skill store failed.' })
  }

  /**
   * Register one exact route. A path carried by both methods must be
   * registered once with `['GET', 'POST']`: the server refuses two routes
   * sharing a (kind, path), so a GET-only and a POST-only pair would throw at
   * startup.
   */
  function route(
    method: 'GET' | 'POST' | readonly ('GET' | 'POST')[],
    path: string,
    run: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  ): void {
    const methods = typeof method === 'string' ? [method] : [...method]
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${PREFIX}/${path}`,
      handler: async (req, res) => {
        // These exact routes sit before the `/api` prefix, so they apply the
        // same admission the login wall grants through Connection.
        const admission = ctx.connection.admit(req)
        if ('rejection' in admission) {
          res.writeHead(admission.rejection, { 'cache-control': 'no-store' })
          res.end(admission.rejection === 401 ? 'unauthorized' : 'forbidden')
          return
        }
        if (!methods.includes(req.method as 'GET' | 'POST')) {
          res.writeHead(405, { allow: `${methods.join(', ')}, HEAD`, 'cache-control': 'no-store' })
          res.end()
          return
        }
        try {
          await run(req, res)
        } catch (error) {
          failure(res, error)
        }
      },
    }), `dshx-skill-store: ${methods.join('/')} ${PREFIX}/${path}`)
  }

  /**
   * Clear the browser `/` skill catalog after an install or uninstall. That
   * catalog is cached per session and refetched only on a plugin-manager
   * change, so the store announces its own writes the same way.
   */
  function announce(reason: 'install' | 'remove'): void {
    ctx.emit('plugin-manager/changed', { reason })
  }

  // ── store internals, shared by the HTTP routes and the chat tools ────────

  /** Pack one skill directory for preview or publish (`POST /preview` body). */
  async function previewSkill(dir: string, overrides: PackOverrides = {}): Promise<StorePreview> {
    const packed = await packSkill(dir, DEFAULT_LIMITS, overrides)
    return {
      manifest: packed.manifest,
      files: packed.files,
      sha256: packed.sha256,
      totalBytes: packed.totalBytes,
      zipBytes: packed.zip.byteLength,
    }
  }

  /**
   * Publish one skill directory: re-pack, refuse drift since the preview,
   * upload, find-or-create the platform skill, submit the version for review.
   */
  async function publishSkill(
    dir: string,
    previewHash: string,
    overrides: PackOverrides = {},
    signal?: AbortSignal,
  ): Promise<StorePublishResult> {
    const packed: PackedSkill = await packSkill(dir, DEFAULT_LIMITS, overrides)
    if (packed.sha256 !== previewHash) {
      throw new StoreError(409, 'content_changed', 'The skill changed after preview; preview it again before publishing.')
    }
    const uploadId = await client.upload(`${packed.manifest.slug}-${packed.manifest.version}.zip`, packed.zip, packed.sha256, signal)
    const mine = await client.request<MineEntry[]>('GET', '/api/v1/skills/mine', undefined, false, signal)
    const existing = Array.isArray(mine)
      ? mine.find(entry => typeof entry.slug === 'string' && entry.slug === packed.manifest.slug)
      : undefined
    const skillId = typeof existing?.id === 'string'
      ? existing.id
      : (await client.request<{ id: string }>('POST', '/api/v1/skills', {
        name: packed.manifest.name,
        slug: packed.manifest.slug,
        description: packed.manifest.description,
        triggers: packed.manifest.triggers,
      }, true)).id
    await client.request('POST', `/api/v1/skills/${encodeURIComponent(skillId)}/versions`, {
      version: packed.manifest.version,
      upload_id: uploadId,
    }, true)
    await client.request('POST', `/api/v1/skills/${encodeURIComponent(skillId)}/submit_review`, {}, true)
    return { skillId, version: packed.manifest.version, sha256: packed.sha256, status: 'IN_REVIEW' }
  }

  /** Download, verify, and install one store skill below the store root. */
  async function installSkill(id: string, version: string, signal?: AbortSignal): Promise<StoreInstallResult> {
    const zip = await client.download(id, version, signal)
    const temp = join(config.storeDir, `.tmp-${randomUUID()}`)
    await mkdir(temp, { recursive: true, mode: 0o700 })
    try {
      await extractSkill(zip, temp)
      const manifest = await readManifest(temp)
      const target = join(config.storeDir, manifest.slug)
      await rm(target, { recursive: true, force: true })
      await rename(temp, target)
      const record: Installation = {
        skillId: id,
        slug: manifest.slug,
        version: manifest.version,
        zipHash: archiveHash(zip),
        installedAt: Date.now(),
      }
      await installations.put(manifest.slug, record)
      invalidate()
      announce('install')
      return { installed: record.slug, version: record.version, sha256: record.zipHash }
    } catch (error) {
      await rm(temp, { recursive: true, force: true })
      throw error
    }
  }

  /** Remove one installed store skill (its record and its directory). */
  async function uninstallSkill(slug: string): Promise<void> {
    const record = installations.get(slug)
    if (record === undefined) throw new StoreError(404, 'not_installed', 'That skill is not installed from the store.')
    await rm(join(config.storeDir, slug), { recursive: true, force: true })
    await installations.delete(slug)
    invalidate()
    announce('remove')
  }

  /** Installation records whose directory still exists on disk. */
  async function installedRecords(): Promise<Installation[]> {
    const list: Installation[] = []
    for (const [, record] of installations.entries()) {
      if (await installedSkill(record.slug) !== undefined) list.push(record)
    }
    list.sort((left, right) => left.slug.localeCompare(right.slug))
    return list
  }

  const toolDeps = {
    client,
    email: () => account()?.email ?? null,
    previewSkill,
    publishSkill,
    installSkill,
    uninstallSkill,
    installedRecords,
  }

  // The chat surface (publish_skill_to_store + skill_market) runs on the same
  // internals as the routes above; consent is enforced through the approval seam.
  ctx.effect(() => registerStoreTools(ctx, toolDeps), 'dshx-skill-store: chat tools')

  // The human `/quseit-skill-publish-to-hub` line shares the same pipeline.
  // A command runs outside any turn, so its consent is the typed `--yes`; the
  // child activates only when a command registry is composed.
  ctx.inject(['commands'], commandCtx => commandCtx.effect(
    () => registerStoreCommands(commandCtx, toolDeps),
    'dshx-skill-store: publish command',
  ))

  route('GET', 'status', async (_req, res) => {
    let configured = false
    try {
      configured = (await ctx.credentials.resolve(credentialRef(config.tokenRef))) !== undefined
    } catch {
      configured = false
    }
    sendJson(res, 200, {
      configured,
      email: account()?.email ?? null,
      storeDir: config.storeDir,
      installed: installations.size,
    })
  })

  route('GET', 'account', async (_req, res) => {
    const stored = account()
    sendJson(res, 200, { linked: stored !== undefined, email: stored?.email ?? null, expiresAt: stored?.expiresAt ?? null })
  })

  // The platform sign-in qagent-webui performs (`POST /api/v1/auth/login` with
  // email + password, `qagent_console_rt` refresh cookie). The password is
  // forwarded once and not kept here; `account/remembered` stores it only when
  // the visitor opts in, and the tokens are kept host-side either way.
  route('POST', 'account/login', async (req, res) => {
    const key = loginAttemptKey(req)
    await assertLoginAllowed(key)
    const body = await readJson(req, config.maxBodyBytes)
    const email = requireField(body, 'email')
    const password = requireField(body, 'password')
    try {
      await accounts.login(email, password)
    } catch (error) {
      if (error instanceof SaasError && error.status === 401) await recordLoginFailure(key)
      throw error
    }
    await loginAttempts.delete(key)
    sendJson(res, 200, { ok: true, email })
  })

  route('POST', 'account/logout', async (_req, res) => {
    await accounts.logout()
    sendJson(res, 200, { ok: true })
  })

  // "Remember account and password": GET prefills the dialog, POST stores or
  // (with `remember: false`) clears the opt-in credentials.
  route(['GET', 'POST'], 'account/remembered', async (req, res) => {
    if (req.method === 'POST') {
      const body = await readJson(req, config.maxBodyBytes)
      if (body.remember === true) {
        await rememberCredentials(requireField(body, 'email'), requireField(body, 'password'))
      } else {
        await forgetRemembered()
      }
    }
    sendJson(res, 200, await rememberedCredentials())
  })

  // The store's network dialog reads and writes the platform origin here. The
  // override is applied to every later call through the client's live getter.
  route(['GET', 'POST'], 'network', async (req, res) => {
    if (req.method === 'POST') {
      const body = await readJson(req, config.maxBodyBytes)
      const raw = body.apiBaseUrl
      if (typeof raw !== 'string') throw new StoreError(400, 'bad_request', '"apiBaseUrl" must be a string.')
      let normalized: string
      try {
        normalized = normalizeApiBaseUrl(raw)
      } catch (error) {
        if (error instanceof InvalidApiBaseUrlError) throw new StoreError(400, 'bad_request', error.message)
        throw error
      }
      const next = normalized === '' ? defaultApiBaseUrl : normalized
      // Tokens and saved passwords belong to the origin that issued them;
      // retargeting must not hand them to another platform. An unchanged
      // address keeps the session and the remembered credentials.
      if (next !== apiBaseUrl()) {
        await forgetAccount()
        await forgetRemembered()
      }
      const rest = { ...global.get() }
      if (next === defaultApiBaseUrl) delete rest.network
      else rest.network = { apiBaseUrl: next }
      await global.set(rest)
    }
    sendJson(res, 200, {
      apiBaseUrl: apiBaseUrl(),
      defaultApiBaseUrl,
      overridden: global.get().network !== undefined,
    })
  })

  route('POST', 'preview', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const dir = requireField(body, 'dir')
    const preview = await previewSkill(dir)
    sendJson(res, 200, preview)
  })

  route('POST', 'publish', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const dir = requireField(body, 'dir')
    const previewHash = requireField(body, 'previewHash')
    sendJson(res, 200, await publishSkill(dir, previewHash))
  })

  route('GET', 'mine', async (_req, res) => {
    sendJson(res, 200, await client.request('GET', '/api/v1/skills/mine'))
  })

  route('GET', 'library', async (_req, res) => {
    sendJson(res, 200, await client.request('GET', '/api/v1/skills/library'))
  })

  route('GET', 'detail', async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://dsh.invalid')
    const id = url.searchParams.get('id')
    if (id === null || id === '') throw new StoreError(400, 'bad_request', '"id" is required.')
    sendJson(res, 200, await client.request('GET', `/api/v1/skills/${encodeURIComponent(id)}`))
  })

  route('POST', 'quote', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const id = requireField(body, 'id')
    sendJson(res, 200, await client.request('GET', `/api/v1/skills/${encodeURIComponent(id)}/purchase_quote`))
  })

  route('POST', 'purchase', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const id = requireField(body, 'id')
    sendJson(res, 200, await client.request('POST', `/api/v1/skills/${encodeURIComponent(id)}/purchase`, {}, true))
  })

  route('POST', 'install', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const id = requireField(body, 'id')
    const version = requireField(body, 'version')
    sendJson(res, 200, await installSkill(id, version))
  })

  route('POST', 'uninstall', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const slug = requireField(body, 'slug')
    await uninstallSkill(slug)
    sendJson(res, 200, { ok: true })
  })

  route('GET', 'installed', async (_req, res) => {
    sendJson(res, 200, { skills: await installedRecords() })
  })

  // A stable directory listing keeps `storeDir` from silently collecting a
  // damaged tree after an interrupted extraction.
  for (const entry of await readdir(config.storeDir)) {
    if (entry.startsWith('.tmp-')) await rm(join(config.storeDir, entry), { recursive: true, force: true })
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  })
  res.end(JSON.stringify(body))
}
