import { createHash, randomUUID } from 'node:crypto'
import { mkdir, readFile, readdir, rename, rm, stat } from 'node:fs/promises'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { join } from 'node:path'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import type {} from '@deepseek-ai/dsh-commands'
import type {} from '@deepseek-ai/dsh-plugin-manager/types'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import type {} from '@deepseek-ai/dsh-host-webserver'
import type { SkillCandidate, SkillDefinition, SkillProvider, SkillProviderControl } from '@deepseek-ai/dsh-skill'
import z from '@deepseek-ai/schemastery'
import {
  DEFAULT_LIMITS,
  extractSkill,
  packSkill,
  readManifest,
  resolveSkillRoot,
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
import { admitRoute } from '../../shared/route-admission.ts'
import type { StoreInstallResult, StorePreview, StorePublishResult } from './tools.ts'
import { registerStoreCommands } from './commands.ts'
import { InvalidApiBaseUrlError, normalizeApiBaseUrl } from './network.ts'
import { skillStoreDomainSpec, type Installation, type PluginInstallation, type StoreAccount } from './spec.ts'
import type {
  BackendAccount,
  BackendId,
  ItemKind,
  NetworkSnapshot,
  PluginType,
  PublishPackageRequest,
  StoreBackend,
} from './backends.ts'
import { SkillHubBackend } from './skillhub.ts'
import { inspectPluginZip, packPlugin, type PluginManifest } from './plugin-pack.ts'
import {
  installPlugin,
  uninstallPlugin,
  type PluginHostServices,
  type PluginManagerService,
  type QBuilderExtensionInstaller,
} from './plugin-install.ts'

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
export type { BackendId, StoreCapabilities } from './backends.ts'
export { packPlugin } from './plugin-pack.ts'

const PREFIX = '/api/skills'
const STORE_RANK = 300
const TOKEN_SKEW_MS = 60_000

export interface PluginPreview {
  manifest: PluginManifest
  files: string[]
  sha256: string
  totalBytes: number
  zipBytes: number
}

export interface Config {
  /** Default skill/plugin store backend: `quseit` or `skillhub`. */
  backend: string
  /** Quseit store API origin; must be http(s). */
  apiBaseUrl: string
  /** SkillHub API origin; must be http(s). */
  skillHubBaseUrl: string
  /** Quseit organization code sent with every request. */
  orgCode: string
  /** Credential reference holding the Quseit store bearer token. */
  tokenRef: string
  /** Credential reference holding the Quseit password saved by remember. */
  rememberRef: string
  /** Installed store skills root. */
  storeDir: string
  /** Installed store plugin cache root. */
  pluginDir: string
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
  backend: z.string().default('quseit'),
  apiBaseUrl: z.string().default('https://api.quseit.cn'),
  skillHubBaseUrl: z.string().default('http://127.0.0.1:8000'),
  orgCode: z.string().default('QUSEIT66'),
  tokenRef: z.string().default('QUSEIT_SAAS_TOKEN'),
  rememberRef: z.string().default('QUSEIT_SAAS_PASSWORD'),
  storeDir: z.string().default(dshHomePath('store-skills')),
  pluginDir: z.string().default(dshHomePath('store-plugins')),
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

function optionalService<T>(ctx: Context, serviceName: string): T | undefined {
  try {
    const getter = (ctx as unknown as { get?: (name: string) => unknown }).get
    const value = typeof getter === 'function' ? getter.call(ctx, serviceName) : undefined
    return typeof value === 'object' && value !== null ? value as T : undefined
  } catch {
    return undefined
  }
}

function pluginHostServices(ctx: Context): PluginHostServices {
  const rawManager = optionalService<Partial<PluginManagerService>>(ctx, 'pluginManager')
  const pluginManager = rawManager !== undefined
    && typeof rawManager.installBundle === 'function'
    && typeof rawManager.removeBundle === 'function'
    ? rawManager as PluginManagerService
    : undefined
  const rawQBuilder = optionalService<Partial<QBuilderExtensionInstaller>>(ctx, 'qbuilderExtensionInstaller')
  const qbuilder = rawQBuilder !== undefined
    && typeof rawQBuilder.install === 'function'
    && typeof rawQBuilder.remove === 'function'
    ? rawQBuilder as QBuilderExtensionInstaller
    : undefined
  return { pluginManager, qbuilder }
}

export async function apply(ctx: Context, config: Config): Promise<void> {
  if (!/^https?:\/\//u.test(config.apiBaseUrl)) {
    throw new Error('dshx-skill-store: apiBaseUrl must be an http(s) origin')
  }
  if (!/^https?:\/\//u.test(config.skillHubBaseUrl)) {
    throw new Error('dshx-skill-store: skillHubBaseUrl must be an http(s) origin')
  }
  if (config.backend !== 'quseit' && config.backend !== 'skillhub') {
    throw new Error("dshx-skill-store: backend must be 'quseit' or 'skillhub'")
  }
  const configuredBackend: BackendId = config.backend
  const domain = await ctx.storageDomain.open(skillStoreDomainSpec)
  ctx.effect(() => () => domain.close(), 'dshx-skill-store: close domain')
  const installations = domain.table('installations')
  const plugins = domain.table('plugins')
  const loginAttempts = domain.table('login_attempts')
  await mkdir(config.storeDir, { recursive: true, mode: 0o700 })
  await mkdir(config.pluginDir, { recursive: true, mode: 0o700 })

  const global = domain.global
  const account = (): StoreAccount | undefined => global.get().account
  const defaultApiBaseUrl = config.apiBaseUrl.replace(/\/+$/u, '')
  const defaultSkillHubBaseUrl = config.skillHubBaseUrl.replace(/\/+$/u, '')

  function apiBaseUrl(): string {
    return global.get().network?.apiBaseUrl ?? defaultApiBaseUrl
  }

  function skillHubBaseUrl(): string {
    return global.get().skillhubNetwork?.apiBaseUrl ?? defaultSkillHubBaseUrl
  }

  function activeBackendId(): BackendId {
    return global.get().backend ?? configuredBackend
  }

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
      expiresAt: session.expiresIn === undefined ? 0 : Date.now() + session.expiresIn * 1000,
    }
  }

  async function persist(session: SaasSession, email: string): Promise<void> {
    await global.set({ ...global.get(), account: recordFrom(session, email) })
    await ctx.credentials.set(credentialRef(config.tokenRef), session.accessToken)
  }

  async function token(): Promise<string | undefined> {
    const stored = account()
    if (stored !== undefined) return stored.accessToken
    const resolved = await ctx.credentials.resolve(credentialRef(config.tokenRef))
    return resolved?.value
  }

  let renewal: Promise<StoreAccount | undefined> | undefined

  function renewToken(): Promise<StoreAccount | undefined> {
    renewal ??= refreshAccount().finally(() => { renewal = undefined })
    return renewal
  }

  async function refreshAccount(): Promise<StoreAccount | undefined> {
    const stored = account()
    if (stored === undefined || stored.refreshToken === '') return undefined
    try {
      await persist(await client.renewSession(stored.refreshToken), stored.email)
      return account()
    } catch (error) {
      const current = account()
      if (current !== undefined
        && (current.refreshToken !== stored.refreshToken || current.accessToken !== stored.accessToken)) {
        return current
      }
      if (error instanceof SaasError && error.status === 401) {
        ctx.logger.warn('dshx-skill-store: the platform refused the stored account')
        await forgetAccount()
        return undefined
      }
      ctx.logger.warn(`dshx-skill-store: token renewal failed: ${String(error)}`)
      throw error
    }
  }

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
      // Environment-provided credentials cannot be removed.
    }
  }

  async function rememberedCredentials(): Promise<{ email: string; password: string }> {
    let password = ''
    try {
      password = (await ctx.credentials.resolve(credentialRef(config.rememberRef)))?.value ?? ''
    } catch {
      password = ''
    }
    return { email: global.get().rememberedEmail ?? '', password }
  }

  async function rememberCredentials(email: string, password: string): Promise<void> {
    await ctx.credentials.set(credentialRef(config.rememberRef), password)
    await global.set({ ...global.get(), rememberedEmail: email })
  }

  async function forgetRemembered(): Promise<void> {
    const rest = { ...global.get() }
    delete rest.rememberedEmail
    await global.set(rest)
    try {
      await ctx.credentials.unset(credentialRef(config.rememberRef))
    } catch {
      // Environment-provided credentials cannot be removed.
    }
  }

  const client = new SaasClient({
    baseUrl: apiBaseUrl,
    orgCode: config.orgCode,
    timeoutMs: config.timeoutMs,
    token,
    renew: async (): Promise<string | undefined> => (await renewToken())?.accessToken,
  })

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
    const detail = error instanceof Error && error.message !== '' ? error.message : ''
    sendJson(res, 500, {
      error: 'internal',
      message: detail === '' ? 'The skill store failed.' : `The skill store failed: ${detail}`,
    })
  }

  function route(
    method: 'GET' | 'POST' | readonly ('GET' | 'POST')[],
    path: string,
    run: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  ): void {
    const methods = typeof method === 'string' ? [method] : [...method]
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${PREFIX}/${path}`,
      handler: async (req: IncomingMessage, res: ServerResponse, peer?: unknown) => {
        if (!admitRoute(ctx, req, res, peer)) return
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

  function announce(reason: 'install' | 'remove'): void {
    ctx.emit('plugin-manager/changed', { reason })
  }

  function requestForSkill(packed: PackedSkill): PublishPackageRequest {
    return {
      manifest: {
        name: packed.manifest.name,
        slug: packed.manifest.slug,
        description: packed.manifest.description,
        version: packed.manifest.version,
        triggers: packed.manifest.triggers,
      },
      zip: packed.zip,
      sha256: packed.sha256,
      files: packed.files,
      totalBytes: packed.totalBytes,
    }
  }

  function requestForPlugin(packed: {
    manifest: PluginManifest
    zip: Uint8Array
    sha256: string
    files: readonly string[]
    totalBytes: number
  }, category?: string): PublishPackageRequest {
    return {
      manifest: {
        name: packed.manifest.name,
        slug: packed.manifest.slug,
        description: packed.manifest.description,
        version: packed.manifest.version,
        pluginType: packed.manifest.pluginType,
        ...(packed.manifest.packageName === undefined ? {} : { packageName: packed.manifest.packageName }),
        ...(packed.manifest.extensionId === undefined ? {} : { extensionId: packed.manifest.extensionId }),
      },
      zip: packed.zip,
      sha256: packed.sha256,
      files: packed.files,
      totalBytes: packed.totalBytes,
      ...(category === undefined || category === '' ? {} : { category }),
    }
  }

  async function publishQuseit(request: PublishPackageRequest, kind: ItemKind): Promise<StorePublishResult> {
    const { manifest, signal } = request
    if (kind === 'SKILL') {
      const uploadId = await client.upload(`${manifest.slug}-${manifest.version}.zip`, request.zip, request.sha256, signal)
      const mine = await client.request<MineEntry[]>('GET', '/api/v1/skills/mine', undefined, false, signal)
      const existing = Array.isArray(mine)
        ? mine.find(entry => typeof entry.slug === 'string' && entry.slug === manifest.slug)
        : undefined
      const skillId = typeof existing?.id === 'string'
        ? existing.id
        : (await client.request<{ id: string }>('POST', '/api/v1/skills', {
          name: manifest.name,
          slug: manifest.slug,
          description: manifest.description,
          triggers: manifest.triggers ?? [],
        }, true, signal)).id
      await client.request('POST', `/api/v1/skills/${encodeURIComponent(skillId)}/versions`, {
        version: manifest.version,
        upload_id: uploadId,
      }, true, signal)
      await client.request('POST', `/api/v1/skills/${encodeURIComponent(skillId)}/submit_review`, {}, true, signal)
      return { skillId, version: manifest.version, sha256: request.sha256, status: 'IN_REVIEW', kind: 'SKILL' }
    }
    const pluginType = manifest.pluginType
    if (pluginType === undefined) throw new StoreError(400, 'bad_request', 'A plugin type is required.')
    const uploadId = await client.upload(
      `${manifest.slug}-${manifest.version}.zip`,
      request.zip,
      request.sha256,
      signal,
      pluginType,
    )
    const remoteSlug = pluginType === 'QBUILDER'
      ? manifest.extensionId ?? manifest.slug
      : manifest.packageName ?? manifest.name
    const mine = await client.request<MineEntry[]>('GET', '/api/v1/skills/mine?kinds=PLUGIN', undefined, false, signal)
    const existing = Array.isArray(mine)
      ? mine.find(entry => typeof entry.slug === 'string' && entry.slug === remoteSlug)
      : undefined
    let skillId: string
    if (typeof existing?.id === 'string') {
      skillId = existing.id
    } else {
      const created = await client.request<{ id: string }>('POST', '/api/v1/skills', {
        name: manifest.name,
        kind: 'PLUGIN',
        plugin_type: pluginType,
        upload_id: uploadId,
        description: manifest.description,
        ...(request.category === undefined ? {} : { category: request.category }),
      }, true, signal)
      skillId = created.id
    }
    await client.request('POST', `/api/v1/skills/${encodeURIComponent(skillId)}/versions`, {
      version: manifest.version,
      upload_id: uploadId,
    }, true, signal)
    await client.request('POST', `/api/v1/skills/${encodeURIComponent(skillId)}/submit_review`, {}, true, signal)
    return {
      skillId,
      version: manifest.version,
      sha256: request.sha256,
      status: 'IN_REVIEW',
      kind: 'PLUGIN',
      pluginType,
    }
  }

  function quseitNetwork(): NetworkSnapshot {
    return {
      apiBaseUrl: apiBaseUrl(),
      defaultApiBaseUrl,
      overridden: global.get().network !== undefined,
    }
  }

  const quseitBackend: StoreBackend = {
    id: 'quseit',
    capabilities: {
      backend: 'quseit',
      pricing: true,
      agentSpace: true,
      submitReview: true,
      pluginPublish: true,
      localPluginPublish: false,
      pluginInstall: true,
    },
    defaultApiBaseUrl,
    apiBaseUrl,
    account: (): BackendAccount => {
      const stored = account()
      return stored === undefined
        ? { linked: false, email: null }
        : { linked: true, email: stored.email, expiresAt: stored.expiresAt }
    },
    login: async (email, password): Promise<BackendAccount> => {
      const stored = await accounts.login(email, password)
      return { linked: true, email: stored.email, expiresAt: stored.expiresAt }
    },
    logout: async (): Promise<void> => {
      await accounts.logout()
    },
    verify: async (): Promise<BackendAccount | undefined> => {
      const stored = await verify()
      return stored === undefined ? undefined : { linked: true, email: stored.email, expiresAt: stored.expiresAt }
    },
    network: quseitNetwork,
    setNetwork: async (raw): Promise<NetworkSnapshot> => {
      let normalized: string
      try {
        normalized = normalizeApiBaseUrl(raw)
      } catch (error) {
        if (error instanceof InvalidApiBaseUrlError) throw new StoreError(400, 'bad_request', error.message)
        throw error
      }
      const next = normalized === '' ? defaultApiBaseUrl : normalized
      if (next !== apiBaseUrl()) {
        await forgetAccount()
        await forgetRemembered()
      }
      const rest = { ...global.get() }
      if (next === defaultApiBaseUrl) delete rest.network
      else rest.network = { apiBaseUrl: next }
      await global.set(rest)
      return quseitNetwork()
    },
    library: (kind, signal) => client.request(
      'GET',
      kind === 'PLUGIN' ? '/api/v1/skills/library?kinds=PLUGIN' : '/api/v1/skills/library',
      undefined,
      false,
      signal,
    ),
    mine: (kind, signal) => client.request(
      'GET',
      kind === 'PLUGIN' ? '/api/v1/skills/mine?kinds=PLUGIN' : '/api/v1/skills/mine',
      undefined,
      false,
      signal,
    ),
    detail: (id, signal) => client.request('GET', `/api/v1/skills/${encodeURIComponent(id)}`, undefined, false, signal),
    categories: async () => [],
    publishSkill: request => publishQuseit(request, 'SKILL'),
    publishPlugin: request => publishQuseit(request, 'PLUGIN'),
    submitReview: async (slug, signal): Promise<StorePublishResult> => {
      const rows = await client.request<MineEntry[]>('GET', '/api/v1/skills/mine', undefined, false, signal)
      const row = Array.isArray(rows)
        ? rows.find(entry => typeof entry.slug === 'string' && entry.slug === slug)
        : undefined
      if (row === undefined || typeof row.id !== 'string') {
        throw new StoreError(404, 'not_found', `'${slug}' has no upload on the platform yet — publish it first.`)
      }
      await client.request('POST', `/api/v1/skills/${encodeURIComponent(row.id)}/submit_review`, {}, true, signal)
      return { skillId: row.id, version: '', sha256: '', status: 'IN_REVIEW', kind: 'SKILL' }
    },
    download: (id, version, _kind, signal) => client.download(id, version, signal),
    quote: (id): Promise<unknown> => client.request('GET', `/api/v1/skills/${encodeURIComponent(id)}/purchase_quote`),
    purchase: (id): Promise<unknown> => client.request(
      'POST',
      `/api/v1/skills/${encodeURIComponent(id)}/purchase`,
      {},
      true,
    ),
  }

  const skillhubBackend = new SkillHubBackend({
    baseUrl: skillHubBaseUrl,
    defaultBaseUrl: defaultSkillHubBaseUrl,
    setBaseUrl: async (value): Promise<void> => {
      const rest = { ...global.get() }
      if (value === '' || value === defaultSkillHubBaseUrl) delete rest.skillhubNetwork
      else rest.skillhubNetwork = { apiBaseUrl: value }
      await global.set(rest)
    },
    session: () => global.get().skillhubSession,
    persist: async (session): Promise<void> => {
      await global.set({ ...global.get(), skillhubSession: session })
    },
    clear: async (): Promise<void> => {
      const rest = { ...global.get() }
      delete rest.skillhubSession
      await global.set(rest)
    },
    timeoutMs: config.timeoutMs,
  })

  function activeBackend(): StoreBackend {
    return activeBackendId() === 'skillhub' ? skillhubBackend : quseitBackend
  }

  function backendFor(id: string): StoreBackend {
    if (id === 'quseit' || id === 'skillhub') return id === 'skillhub' ? skillhubBackend : quseitBackend
    throw new StoreError(400, 'bad_request', '"backend" must be "quseit" or "skillhub".')
  }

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
    return activeBackend().publishSkill(requestForSkill(packed))
  }

  async function submitReviewSkill(slug: string, signal?: AbortSignal): Promise<StorePublishResult> {
    return activeBackend().submitReview(slug, signal)
  }

  async function installSkill(
    id: string,
    version: string,
    signal?: AbortSignal,
    kind: ItemKind = 'SKILL',
  ): Promise<StoreInstallResult> {
    const zip = await activeBackend().download(id, version, kind, signal)
    const temp = join(config.storeDir, `.tmp-${randomUUID()}`)
    await mkdir(temp, { recursive: true, mode: 0o700 })
    try {
      await extractSkill(zip, temp)
      const root = await resolveSkillRoot(temp)
      const manifest = await readManifest(root)
      const target = join(config.storeDir, manifest.slug)
      await rm(target, { recursive: true, force: true })
      await rename(root, target)
      await rm(temp, { recursive: true, force: true })
      const record: Installation = {
        skillId: id,
        slug: manifest.slug,
        version: manifest.version,
        zipHash: createHash('sha256').update(zip).digest('hex'),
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

  async function uninstallSkill(slug: string): Promise<void> {
    const record = installations.get(slug)
    if (record === undefined) throw new StoreError(404, 'not_installed', 'That skill is not installed from the store.')
    await rm(join(config.storeDir, slug), { recursive: true, force: true })
    await installations.delete(slug)
    invalidate()
    announce('remove')
  }

  async function installedRecords(): Promise<Installation[]> {
    const list: Installation[] = []
    for (const [, record] of installations.entries()) {
      if (await installedSkill(record.slug) !== undefined) list.push(record)
    }
    list.sort((left, right) => left.slug.localeCompare(right.slug))
    return list
  }

  async function previewPlugin(dir: string): Promise<PluginPreview> {
    const packed = await packPlugin(dir, DEFAULT_LIMITS)
    return {
      manifest: packed.manifest,
      files: packed.files,
      sha256: packed.sha256,
      totalBytes: packed.totalBytes,
      zipBytes: packed.zip.byteLength,
    }
  }

  async function publishPlugin(
    dir: string,
    previewHash: string,
    category?: string,
    signal?: AbortSignal,
  ): Promise<StorePublishResult> {
    const packed = await packPlugin(dir, DEFAULT_LIMITS)
    if (packed.sha256 !== previewHash) {
      throw new StoreError(409, 'content_changed', 'The plugin changed after preview; preview it again before publishing.')
    }
    return activeBackend().publishPlugin(requestForPlugin(packed, category))
  }

  function pluginKey(backend: BackendId, slug: string): string {
    return `${backend}:${slug}`
  }

  async function installedPlugins(): Promise<PluginInstallation[]> {
    const list: PluginInstallation[] = []
    for (const [, record] of plugins.entries()) {
      try {
        await stat(record.cachePath)
        list.push(record)
      } catch {
        // Damaged caches are skipped.
      }
    }
    list.sort((left, right) => left.slug.localeCompare(right.slug))
    return list
  }

  async function installPluginFromStore(
    id: string,
    version: string,
    backendId: BackendId,
    signal?: AbortSignal,
  ): Promise<{
    installed: string
    version: string
    sha256: string
    plugin: PluginInstallation
    restartRequired: boolean
  }> {
    const backend = backendFor(backendId)
    const zip = await backend.download(id, version, 'PLUGIN', signal)
    if (zip.byteLength > DEFAULT_LIMITS.maxZipBytes) {
      throw new StoreError(400, 'invalid_plugin_package', 'The plugin archive exceeds the size limit.')
    }
    const manifest = inspectPluginZip(zip)
    if (manifest === undefined) {
      throw new StoreError(400, 'invalid_plugin_package', 'The downloaded archive is not a supported plugin package.')
    }
    const sha256 = createHash('sha256').update(zip).digest('hex')
    const services = pluginHostServices(ctx)
    if (manifest.pluginType === 'DSH' && services.pluginManager === undefined) {
      throw new StoreError(400, 'plugin_host_unsupported', 'This DSH host does not expose pluginManager, so DSH plugins cannot be installed here.')
    }
    if (manifest.pluginType === 'QBUILDER' && services.qbuilder === undefined) {
      throw new StoreError(400, 'qbuilder_installer_unavailable', 'No QBuilder extension installer is available in this host; install QBUILDER plugins from the QBuilder desktop app.')
    }
    const targetDir = join(
      config.pluginDir,
      backendId,
      manifest.slug,
      manifest.version,
      randomUUID().slice(0, 8),
    )
    const result = await installPlugin({
      zip,
      sha256,
      targetDir,
      backend: backendId,
      id,
      services,
      previousFor: candidate => plugins.get(pluginKey(backendId, candidate.slug)),
    })
    await plugins.put(pluginKey(backendId, result.manifest.slug), result.record)
    announce('install')
    return {
      installed: result.record.slug,
      version: result.record.version,
      sha256: result.record.sha256,
      plugin: result.record,
      restartRequired: result.outcome.restartRequired === true,
    }
  }

  async function uninstallPluginBySlug(slug: string, backendId: BackendId): Promise<void> {
    const key = pluginKey(backendId, slug)
    const record = plugins.get(key)
    if (record === undefined) throw new StoreError(404, 'not_installed', 'That plugin is not installed from the store.')
    try {
      await uninstallPlugin(record, pluginHostServices(ctx))
    } catch (error) {
      if (error instanceof SaasError) throw error
      throw new StoreError(500, 'plugin_uninstall_failed', error instanceof Error ? error.message : 'The plugin could not be removed.')
    }
    await plugins.delete(key)
    announce('remove')
  }

  const toolDeps = {
    client,
    email: () => activeBackend().account().email,
    previewSkill,
    publishSkill,
    submitReviewSkill,
    marketLibrary: (kind: ItemKind, signal?: AbortSignal) => activeBackend().library(kind, signal),
    installSkill,
    uninstallSkill,
    installedRecords,
    previewPlugin,
    publishPlugin,
    installedPlugins,
    installPlugin: (id: string, version: string, signal?: AbortSignal) => installPluginFromStore(id, version, activeBackendId(), signal),
    uninstallPlugin: (slug: string) => uninstallPluginBySlug(slug, activeBackendId()),
    backendId: activeBackendId,
    capabilities: () => activeBackend().capabilities,
  }

  ctx.effect(() => registerStoreTools(ctx, toolDeps), 'dshx-skill-store: chat tools')

  ctx.inject(['commands'], commandCtx => commandCtx.effect(
    () => registerStoreCommands(commandCtx, toolDeps),
    'dshx-skill-store: publish command',
  ))

  function kindFrom(req: IncomingMessage): ItemKind {
    const url = new URL(req.url ?? '/', 'http://dsh.invalid')
    const raw = (url.searchParams.get('kind') ?? url.searchParams.get('kinds') ?? 'SKILL').toUpperCase()
    return raw === 'PLUGIN' ? 'PLUGIN' : 'SKILL'
  }

  route('GET', 'status', async (_req, res) => {
    const backend = activeBackend()
    let configured = false
    if (backend.id === 'quseit') {
      try {
        configured = (await ctx.credentials.resolve(credentialRef(config.tokenRef))) !== undefined
      } catch {
        configured = false
      }
    } else {
      configured = backend.account().linked
    }
    sendJson(res, 200, {
      configured,
      email: backend.account().email,
      backend: backend.id,
      storeDir: config.storeDir,
      pluginDir: config.pluginDir,
      installed: installations.size,
      installedPlugins: plugins.size,
      capabilities: backend.capabilities,
      backends: {
        quseit: quseitBackend.capabilities,
        skillhub: skillhubBackend.capabilities,
      },
    })
  })

  route(['GET', 'POST'], 'backend', async (req, res) => {
    if (req.method === 'POST') {
      const body = await readJson(req, config.maxBodyBytes)
      const next = requireField(body, 'backend')
      const backend = backendFor(next)
      const rawAddress = body.apiBaseUrl
      if (rawAddress !== undefined) {
        if (typeof rawAddress !== 'string') throw new StoreError(400, 'bad_request', '"apiBaseUrl" must be a string.')
        let normalized: string
        try {
          normalized = normalizeApiBaseUrl(rawAddress)
        } catch (error) {
          if (error instanceof InvalidApiBaseUrlError) throw new StoreError(400, 'bad_request', error.message)
          throw error
        }
        if (normalized === '') {
          throw new StoreError(400, 'bad_request', 'The private deployment address must start with http:// or https://.')
        }
      }
      await global.set({ ...global.get(), backend: backend.id })
      if (typeof rawAddress === 'string') await backend.setNetwork(rawAddress)
    }
    const backend = activeBackend()
    const network = backend.network()
    sendJson(res, 200, {
      backend: backend.id,
      capabilities: backend.capabilities,
      configuredBackend,
      apiBaseUrl: network.apiBaseUrl,
      defaultApiBaseUrl: network.defaultApiBaseUrl,
      overridden: network.overridden,
      addresses: {
        quseit: quseitNetwork(),
        skillhub: skillhubBackend.network(),
      },
    })
  })

  route('GET', 'account', async (_req, res) => {
    const stored = activeBackend().account()
    sendJson(res, 200, { linked: stored.linked, email: stored.email, expiresAt: stored.expiresAt ?? null })
  })

  route('POST', 'account/login', async (req, res) => {
    const key = loginAttemptKey(req)
    await assertLoginAllowed(key)
    const body = await readJson(req, config.maxBodyBytes)
    const email = requireField(body, 'email')
    const password = requireField(body, 'password')
    try {
      await activeBackend().login(email, password)
    } catch (error) {
      if (error instanceof SaasError && error.status === 401) await recordLoginFailure(key)
      throw error
    }
    await loginAttempts.delete(key)
    sendJson(res, 200, { ok: true, email })
  })

  route('POST', 'account/logout', async (_req, res) => {
    await activeBackend().logout()
    sendJson(res, 200, { ok: true })
  })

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

  route(['GET', 'POST'], 'network', async (req, res) => {
    const backend = activeBackend()
    if (req.method === 'POST') {
      const body = await readJson(req, config.maxBodyBytes)
      const raw = body.apiBaseUrl
      if (typeof raw !== 'string') throw new StoreError(400, 'bad_request', '"apiBaseUrl" must be a string.')
      sendJson(res, 200, await backend.setNetwork(raw))
      return
    }
    sendJson(res, 200, backend.network())
  })

  route('GET', 'categories', async (_req, res) => {
    sendJson(res, 200, await activeBackend().categories())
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

  route('GET', 'mine', async (req, res) => {
    sendJson(res, 200, await activeBackend().mine(kindFrom(req)))
  })

  route('GET', 'library', async (req, res) => {
    sendJson(res, 200, await activeBackend().library(kindFrom(req)))
  })

  route('GET', 'detail', async (req, res) => {
    const url = new URL(req.url ?? '/', 'http://dsh.invalid')
    const id = url.searchParams.get('id')
    if (id === null || id === '') throw new StoreError(400, 'bad_request', '"id" is required.')
    sendJson(res, 200, await activeBackend().detail(id))
  })

  route('POST', 'quote', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const id = requireField(body, 'id')
    sendJson(res, 200, await activeBackend().quote(id))
  })

  route('POST', 'purchase', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const id = requireField(body, 'id')
    sendJson(res, 200, await activeBackend().purchase(id))
  })

  route('POST', 'install', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const id = requireField(body, 'id')
    const backendId = activeBackendId()
    // SkillHub addresses the archive by id alone; its library may omit a version.
    const version = backendId === 'skillhub'
      ? (typeof body.version === 'string' ? body.version : '')
      : requireField(body, 'version')
    const kindRaw = typeof body.kind === 'string' ? body.kind.toUpperCase() : 'SKILL'
    sendJson(res, 200, await installSkill(id, version, undefined, kindRaw === 'PLUGIN' ? 'PLUGIN' : 'SKILL'))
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

  route('POST', 'plugin-preview', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const dir = requireField(body, 'dir')
    sendJson(res, 200, await previewPlugin(dir))
  })

  route('POST', 'plugin-publish', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const dir = requireField(body, 'dir')
    const previewHash = requireField(body, 'previewHash')
    const category = typeof body.category === 'string' ? body.category : undefined
    sendJson(res, 200, await publishPlugin(dir, previewHash, category))
  })

  route('GET', 'plugins', async (_req, res) => {
    sendJson(res, 200, { plugins: await installedPlugins() })
  })

  route('POST', 'plugin-install', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const id = requireField(body, 'id')
    const backendId = activeBackendId()
    const version = backendId === 'skillhub'
      ? (typeof body.version === 'string' ? body.version : '')
      : requireField(body, 'version')
    sendJson(res, 200, await installPluginFromStore(id, version, backendId))
  })

  route('POST', 'plugin-uninstall', async (req, res) => {
    const body = await readJson(req, config.maxBodyBytes)
    const slug = requireField(body, 'slug')
    const backendId = typeof body.backend === 'string' ? (body.backend === 'skillhub' ? 'skillhub' : 'quseit') : activeBackendId()
    await uninstallPluginBySlug(slug, backendId)
    sendJson(res, 200, { ok: true })
  })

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
