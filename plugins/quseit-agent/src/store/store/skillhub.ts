import { SaasError } from '../skill-pack/index.ts'
import type { StorePublishResult } from './actions.ts'
import type {
  BackendAccount,
  ItemKind,
  NetworkSnapshot,
  PluginType,
  PublishPackageRequest,
  StoreBackend,
  StoreCapabilities,
} from './backends.ts'
import { InvalidApiBaseUrlError, normalizeApiBaseUrl } from './network.ts'

export interface SkillHubSession {
  email: string
  cookie: string
  expiresAt?: number
}

export interface SkillHubBackendOptions {
  baseUrl: () => string
  defaultBaseUrl: string
  setBaseUrl: (value: string) => Promise<void>
  session: () => SkillHubSession | undefined
  persist: (session: SkillHubSession) => Promise<void>
  clear: () => Promise<void>
  timeoutMs: number
}

const COOKIE_NAME = 'skillhub_session'
const CAPS: StoreCapabilities = {
  backend: 'skillhub',
  pricing: false,
  agentSpace: false,
  submitReview: false,
  pluginPublish: true,
  localPluginPublish: false,
  pluginInstall: true,
}

/** Minimum timeout for archive transfers, even when JSON requests use a shorter timeout. */
const TRANSFER_TIMEOUT_FLOOR_MS = 5 * 60_000

function errorText(body: unknown, fallback: string): string {
  if (typeof body === 'object' && body !== null) {
    const record = body as Record<string, unknown>
    for (const key of ['message', 'detail', 'error']) {
      if (typeof record[key] === 'string' && record[key] !== '') return record[key] as string
    }
  }
  return fallback
}

function issuedCookie(response: Response): string | undefined {
  const lines = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
  for (const line of lines) {
    const match = new RegExp(`${COOKIE_NAME}=([^;]*)`, 'u').exec(line)
    if (match === null) continue
    const value = match[1] ?? ''
    if (value === '' || /max-age=0/iu.test(line)) return undefined
    return value
  }
  return undefined
}

export class SkillHubBackend implements StoreBackend {
  readonly id = 'skillhub' as const
  readonly capabilities = CAPS
  readonly defaultApiBaseUrl: string
  private readonly options: SkillHubBackendOptions

  constructor(options: SkillHubBackendOptions) {
    this.options = options
    this.defaultApiBaseUrl = options.defaultBaseUrl.replace(/\/+$/u, '')
  }

  apiBaseUrl(): string {
    return this.options.baseUrl().replace(/\/+$/u, '')
  }

  account(): BackendAccount {
    const session = this.options.session()
    return session === undefined
      ? { linked: false, email: null }
      : { linked: true, email: session.email, expiresAt: session.expiresAt ?? null }
  }

  async verify(): Promise<BackendAccount | undefined> {
    const session = this.options.session()
    if (session === undefined) return undefined
    try {
      await this.json('GET', '/api/v1/auth/me')
      return this.account()
    } catch (error) {
      if (error instanceof SaasError && error.status === 401) return undefined
      throw error
    }
  }

  network(): NetworkSnapshot {
    return {
      apiBaseUrl: this.apiBaseUrl(),
      defaultApiBaseUrl: this.defaultApiBaseUrl,
      overridden: this.apiBaseUrl() !== this.defaultApiBaseUrl,
    }
  }

  async setNetwork(apiBaseUrl: string): Promise<NetworkSnapshot> {
    let normalized: string
    try {
      normalized = normalizeApiBaseUrl(apiBaseUrl)
    } catch (error) {
      if (error instanceof InvalidApiBaseUrlError) throw new SaasError(400, 'bad_request', error.message)
      throw error
    }
    const next = normalized === '' ? this.defaultApiBaseUrl : normalized
    if (next !== this.apiBaseUrl()) await this.options.clear()
    await this.options.setBaseUrl(normalized)
    return this.network()
  }

  private headers(extra: Record<string, string> = {}, withCookie = true): Record<string, string> {
    const headers: Record<string, string> = { ...extra }
    const session = this.options.session()
    if (withCookie && session !== undefined) headers.cookie = `${COOKIE_NAME}=${session.cookie}`
    return headers
  }

  private async fetchWithTimeout(
    method: string,
    path: string,
    headers: Record<string, string>,
    body?: BodyInit,
    signal?: AbortSignal,
    timeoutMs = this.options.timeoutMs,
  ): Promise<Response> {
    const timeout = AbortSignal.timeout(timeoutMs)
    try {
      return await fetch(`${this.apiBaseUrl()}${path}`, {
        method,
        headers,
        body,
        signal: signal === undefined ? timeout : AbortSignal.any([timeout, signal]),
      })
    } catch (error) {
      if (signal?.aborted) throw error
      const failure = error as Error & { cause?: { code?: unknown; message?: unknown } }
      const detail = typeof failure.cause?.code === 'string'
        ? failure.cause.code
        : typeof failure.cause?.message === 'string' && failure.cause.message !== failure.message ? failure.cause.message : undefined
      const reason = detail === undefined ? failure.message : `${failure.message} (${detail})`
      throw new SaasError(502, 'skillhub_upstream_error', `SkillHub is unreachable: ${reason}`)
    }
  }

  private async json<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
    const headers = this.headers({
      ...(method === 'GET' ? {} : { 'x-skillhub': '1' }),
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    })
    const response = await this.fetchWithTimeout(
      method,
      path,
      headers,
      body === undefined ? undefined : JSON.stringify(body),
      signal,
    )
    const text = await response.text()
    let parsed: unknown
    try {
      parsed = text === '' ? {} : JSON.parse(text)
    } catch {
      throw new SaasError(502, 'skillhub_upstream_error', 'SkillHub returned a non-JSON response.')
    }
    if (response.status === 401) {
      await this.options.clear()
      throw new SaasError(401, 'skillhub_session_expired', 'Your SkillHub session ended; sign in again.')
    }
    if (!response.ok) {
      throw new SaasError(response.status, 'skillhub_upstream_error', errorText(parsed, `SkillHub answered ${String(response.status)}.`))
    }
    return parsed as T
  }

  async login(email: string, password: string): Promise<BackendAccount> {
    const headers = this.headers({ 'x-skillhub': '1', 'content-type': 'application/json' }, false)
    const response = await this.fetchWithTimeout(
      'POST',
      '/api/v1/auth/login',
      headers,
      JSON.stringify({ email, password }),
    )
    const text = await response.text()
    let body: unknown
    try {
      body = text === '' ? {} : JSON.parse(text)
    } catch {
      throw new SaasError(502, 'skillhub_upstream_error', 'SkillHub returned a non-JSON response.')
    }
    if (!response.ok) {
      const code = response.status === 403 ? 'account_pending' : response.status === 401 ? 'auth_failed' : 'skillhub_upstream_error'
      throw new SaasError(response.status, code, errorText(body, 'SkillHub refused the sign-in.'))
    }
    const cookie = issuedCookie(response)
    if (cookie === undefined) {
      throw new SaasError(502, 'skillhub_upstream_error', 'SkillHub returned no session cookie.')
    }
    await this.options.persist({ email, cookie, expiresAt: Date.now() + 7 * 86400 * 1000 })
    return { linked: true, email, expiresAt: this.options.session()?.expiresAt ?? null }
  }

  async logout(): Promise<void> {
    try {
      if (this.options.session() !== undefined) await this.json('POST', '/api/v1/auth/logout', {})
    } catch {
      // Local sign-out must succeed even when the session already expired.
    } finally {
      await this.options.clear()
    }
  }

  library(kind: ItemKind, signal?: AbortSignal): Promise<unknown> {
    return this.json('GET', `/api/v1/skills/library?kind=${encodeURIComponent(kind)}`, undefined, signal)
  }

  mine(kind: ItemKind, signal?: AbortSignal): Promise<unknown> {
    return this.json('GET', `/api/v1/skills/mine?kind=${encodeURIComponent(kind)}`, undefined, signal)
  }

  detail(id: string, signal?: AbortSignal): Promise<unknown> {
    return this.json('GET', `/api/v1/versions/${encodeURIComponent(id)}`, undefined, signal)
  }

  categories(): Promise<unknown> {
    return this.json('GET', '/api/v1/categories')
  }

  private async publish(
    request: PublishPackageRequest,
    kind: ItemKind,
    pluginType?: PluginType,
  ): Promise<StorePublishResult> {
    const session = this.options.session()
    if (session === undefined) {
      throw new SaasError(401, 'skillhub_session_expired', 'No SkillHub account is linked.')
    }
    const query = new URLSearchParams({ kind })
    if (pluginType !== undefined) query.set('plugin_type', pluginType)
    if (request.category !== undefined && request.category !== '') query.set('category', request.category)
    const path = `/api/v1/skills/${encodeURIComponent(request.manifest.slug)}/versions?${query.toString()}`
    const headers = this.headers({
      'x-skillhub': '1',
      'content-type': 'application/zip',
      cookie: `${COOKIE_NAME}=${session.cookie}`,
    })
    const copy = new Uint8Array(request.zip.byteLength)
    copy.set(request.zip)
    const response = await this.fetchWithTimeout(
      'POST',
      path,
      headers,
      new Blob([copy], { type: 'application/zip' }),
      request.signal,
      Math.max(this.options.timeoutMs, TRANSFER_TIMEOUT_FLOOR_MS),
    )
    const text = await response.text()
    let body: unknown
    try {
      body = text === '' ? {} : JSON.parse(text)
    } catch {
      throw new SaasError(502, 'skillhub_upstream_error', 'SkillHub returned a non-JSON response.')
    }
    if (response.status === 401) {
      await this.options.clear()
      throw new SaasError(401, 'skillhub_session_expired', 'Your SkillHub session ended; sign in again.')
    }
    if (!response.ok) {
      throw new SaasError(response.status, 'skillhub_upstream_error', errorText(body, `SkillHub answered ${String(response.status)}.`))
    }
    const record = typeof body === 'object' && body !== null ? body as Record<string, unknown> : {}
    const id = typeof record.id === 'number' || typeof record.id === 'string' ? String(record.id) : request.manifest.slug
    return {
      skillId: id,
      version: request.manifest.version,
      sha256: request.sha256,
      status: 'PENDING',
      kind,
      ...(pluginType === undefined ? {} : { pluginType }),
    } as StorePublishResult
  }

  publishSkill(request: PublishPackageRequest): Promise<StorePublishResult> {
    return this.publish(request, 'SKILL')
  }

  publishPlugin(request: PublishPackageRequest): Promise<StorePublishResult> {
    if (request.manifest.pluginType === undefined) {
      return Promise.reject(new SaasError(400, 'bad_request', 'A plugin manifest is required.'))
    }
    return this.publish(request, 'PLUGIN', request.manifest.pluginType)
  }

  submitReview(_slug: string, _signal?: AbortSignal): Promise<StorePublishResult> {
    return Promise.reject(new SaasError(400, 'unsupported_feature', 'SkillHub uploads enter review directly; there is no separate submit action.'))
  }

  async download(id: string, _version: string, _kind: ItemKind, signal?: AbortSignal): Promise<Uint8Array> {
    const session = this.options.session()
    if (session === undefined) {
      throw new SaasError(401, 'skillhub_session_expired', 'No SkillHub account is linked.')
    }
    const response = await this.fetchWithTimeout(
      'GET',
      `/api/v1/versions/${encodeURIComponent(id)}/download`,
      this.headers(),
      undefined,
      signal,
      Math.max(this.options.timeoutMs, TRANSFER_TIMEOUT_FLOOR_MS),
    )
    if (response.status === 401) {
      await this.options.clear()
      throw new SaasError(401, 'skillhub_session_expired', 'Your SkillHub session ended; sign in again.')
    }
    if (!response.ok) {
      throw new SaasError(response.status, 'skillhub_upstream_error', 'The archive download failed.')
    }
    return new Uint8Array(await response.arrayBuffer())
  }

  quote(_id: string): Promise<unknown> {
    return Promise.reject(new SaasError(400, 'unsupported_feature', 'SkillHub skills are free.'))
  }

  purchase(_id: string): Promise<unknown> {
    return Promise.reject(new SaasError(400, 'unsupported_feature', 'SkillHub skills are free.'))
  }
}
