/**
 * Minimal client for the Quseit skills-store contract: every write carries an
 * idempotency key, every call a timeout, and the bearer token never leaves the
 * host process.
 */

export class SaasError extends Error {
  // Explicit fields keep the source runnable under Node's strip-only
  // TypeScript mode, which the package tests use to import `src/` directly.
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.status = status
    this.code = code
  }
}

export interface SaasClientOptions {
  /** API origin, or a getter read per request so an override applies without a restart. */
  baseUrl: string | (() => string)
  orgCode: string
  /** Read the bearer token at call time; rotation applies without a restart. */
  token: () => Promise<string | undefined>
  /**
   * Refresh the bearer token after the store answers 401 once. The reference
   * client (`qagent-webui/api/auth.py::_do_refresh_token`) renews through
   * `POST /api/v1/auth/refresh` with the `qagent_console_rt` cookie.
   */
  renew?: () => Promise<string | undefined>
  timeoutMs: number
}

/** One login or refresh exchange against the platform's auth API. */
export interface SaasSession {
  accessToken: string
  /** `qagent_console_rt` cookie value; absent when the platform issued none. */
  refreshToken: string | undefined
  /** Server-declared lifetime in seconds, when provided. */
  expiresIn: number | undefined
}

interface AuthBody {
  access_token?: unknown
  expires_in?: unknown
}

export interface UploadTicket {
  upload_id: string
  presigned_put_url: string
}

interface ErrorBody {
  error?: string
  code?: string
  message?: string
}

function describe(error: unknown, fallback: string): string {
  if (typeof error === 'object' && error !== null) {
    const body = error as ErrorBody
    const code = body.code ?? body.error
    const message = body.message
    if (typeof message === 'string' && message !== '') return code === undefined ? message : `${code}: ${message}`
    if (typeof code === 'string') return code
  }
  return fallback
}

/** Minimum timeout for archive transfers, even when JSON requests use a shorter timeout. */
const TRANSFER_TIMEOUT_FLOOR_MS = 5 * 60_000

/** Transport failure text including undici's underlying cause code when present. */
function describeTransport(error: unknown): string {
  const failure = error as Error & { cause?: { code?: unknown; message?: unknown } }
  const cause = failure.cause
  const detail = typeof cause?.code === 'string'
    ? cause.code
    : typeof cause?.message === 'string' && cause.message !== failure.message ? cause.message : undefined
  return detail === undefined ? failure.message : `${failure.message} (${detail})`
}

/** Host-side client for the store API. */
export class SaasClient {
  private readonly options: SaasClientOptions

  constructor(options: SaasClientOptions) {
    this.options = options
  }

  /** Current origin, read per call so a runtime override needs no restart. */
  private origin(): string {
    const baseUrl = typeof this.options.baseUrl === 'function' ? this.options.baseUrl() : this.options.baseUrl
    return baseUrl.replace(/\/+$/u, '')
  }

  private url(path: string): string {
    return `${this.origin()}${path}`
  }

  private async headers(extra: Record<string, string> = {}): Promise<Record<string, string>> {
    const token = await this.options.token()
    if (token === undefined) {
      throw new SaasError(401, 'saas_account_unlinked', 'No skills-store account is linked to this installation.')
    }
    return {
      authorization: `Bearer ${token}`,
      'x-org-code': this.options.orgCode,
      'content-type': 'application/json',
      ...extra,
    }
  }

  /**
   * Perform one JSON request against the store API.
   * @param method - HTTP method.
   * @param path - absolute API path.
   * @param body - JSON body for writes.
   * @param idempotent - send an idempotency key: `true` mints one, a string
   * reuses it (a retry of a request whose response was lost).
   * @param signal - caller cancellation; aborting rejects with the underlying
   * abort error rather than a transport failure.
   * @returns the parsed JSON response.
   * @throws {SaasError} for transport failures and non-2xx responses.
   */
  async request<T>(
    method: string,
    path: string,
    body?: unknown,
    idempotent: boolean | string = false,
    signal?: AbortSignal,
  ): Promise<T> {
    const extra: Record<string, string> = idempotent === false
      ? {}
      : { 'idempotency-key': typeof idempotent === 'string' ? idempotent : crypto.randomUUID() }
    let response = await this.send(method, path, await this.headers(extra), body, signal)
    // A stored token can expire between calls. Renew once, then retry with the
    // rotated value; a second 401 is a real refusal and reaches the caller.
    if (response.status === 401 && this.options.renew !== undefined) {
      const renewed = await this.options.renew()
      if (renewed !== undefined) response = await this.send(method, path, await this.headers(extra), body, signal)
    }
    const text = await response.text()
    let parsed: unknown
    try {
      parsed = text === '' ? {} : JSON.parse(text)
    } catch {
      throw new SaasError(502, 'saas_upstream_error', 'The skills store returned a non-JSON response.')
    }
    if (!response.ok) {
      throw new SaasError(response.status, 'saas_upstream_error', describe(parsed, `The skills store answered ${String(response.status)}.`))
    }
    return parsed as T
  }

  private async send(
    method: string,
    path: string,
    headers: Record<string, string>,
    body?: unknown,
    signal?: AbortSignal,
  ): Promise<Response> {
    const timeout = AbortSignal.timeout(this.options.timeoutMs)
    try {
      return await fetch(this.url(path), {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: signal === undefined ? timeout : AbortSignal.any([timeout, signal]),
      })
    } catch (error) {
      // A caller cancellation is the caller's outcome, not a transport failure.
      if (signal?.aborted) throw error
      throw new SaasError(502, 'saas_upstream_error', `The skills store is unreachable: ${describeTransport(error)}`)
    }
  }

  /**
   * Sign in with the platform account's email and password.
   * The platform answers `{access_token, expires_in}` and sets the
   * `qagent_console_rt` refresh cookie.
   */
  async login(email: string, password: string): Promise<SaasSession> {
    return this.exchange('/api/v1/auth/login', { email, password })
  }

  /** Renew an access token with the stored refresh cookie. */
  async renewSession(refreshToken: string): Promise<SaasSession> {
    return this.exchange('/api/v1/auth/refresh', {}, refreshToken)
  }

  private async exchange(path: string, body: Record<string, string>, refreshToken?: string): Promise<SaasSession> {
    const headers: Record<string, string> = {
      'content-type': 'application/json',
      'x-org-code': this.options.orgCode,
      ...(refreshToken === undefined ? {} : { cookie: `qagent_console_rt=${refreshToken}` }),
    }
    const response = await this.send('POST', path, headers, body)
    const text = await response.text()
    let parsed: AuthBody & ErrorBody
    try {
      parsed = (text === '' ? {} : JSON.parse(text)) as AuthBody & ErrorBody
    } catch {
      throw new SaasError(502, 'saas_upstream_error', 'The platform auth API returned a non-JSON response.')
    }
    if (!response.ok) {
      // The platform's envelope is flat: `{code, message, detail}`. A 401 here
      // means the credentials or the refresh cookie were refused.
      throw new SaasError(response.status, describe(parsed, 'auth_failed'), describe(parsed, 'The platform refused the sign-in.'))
    }
    if (typeof parsed.access_token !== 'string' || parsed.access_token === '') {
      throw new SaasError(502, 'saas_upstream_error', 'The platform auth API returned no access token.')
    }
    const cookies = typeof response.headers.getSetCookie === 'function' ? response.headers.getSetCookie() : []
    const issued = cookies.map(cookie => /qagent_console_rt=([^;]+)/u.exec(cookie)?.[1]).find(value => value !== undefined)
    return {
      accessToken: parsed.access_token,
      refreshToken: issued === undefined ? refreshToken : issued,
      expiresIn: typeof parsed.expires_in === 'number' ? parsed.expires_in : undefined,
    }
  }

  /**
   * Upload one archive through the init → presigned PUT → commit sequence.
   * @param filename - archive filename reported to the store.
   * @param zip - deterministic archive bytes.
   * @param sha256 - archive digest.
   * @param signal - caller cancellation; aborting rejects with the underlying
   * abort error rather than a transport failure.
   * @returns the committed upload id.
   */
  async upload(filename: string, zip: Uint8Array, sha256: string, signal?: AbortSignal, pluginType?: 'DSH' | 'QBUILDER'): Promise<string> {
    const ticket = await this.request<UploadTicket>('POST', '/api/v1/uploads/init', {
      filename,
      size: zip.byteLength,
      sha256,
    }, true, signal)
    const copy = new Uint8Array(zip.byteLength)
    copy.set(zip)
    const timeout = AbortSignal.timeout(Math.max(this.options.timeoutMs, TRANSFER_TIMEOUT_FLOOR_MS))
    let put: Response
    try {
      put = await fetch(ticket.presigned_put_url, {
        method: 'PUT',
        body: new Blob([copy], { type: 'application/zip' }),
        signal: signal === undefined ? timeout : AbortSignal.any([timeout, signal]),
      })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new SaasError(502, 'saas_upstream_error', `The skills store is unreachable: ${describeTransport(error)}`)
    }
    if (!put.ok) {
      throw new SaasError(put.status, 'saas_upstream_error', `Archive upload failed with ${String(put.status)}.`)
    }
    await this.request(
      'POST',
      `/api/v1/uploads/${encodeURIComponent(ticket.upload_id)}/commit`,
      pluginType === undefined ? {} : { plugin_type: pluginType },
      true,
      signal,
    )
    return ticket.upload_id
  }

  /**
   * Download one published archive.
   * @param skillId - store skill id.
   * @param version - published version.
   * @param signal - caller cancellation; aborting rejects with the underlying
   * abort error rather than a transport failure.
   * @returns the archive bytes.
   */
  async download(skillId: string, version: string, signal?: AbortSignal): Promise<Uint8Array> {
    const headers = await this.headers()
    // Large skill archives can take minutes on a slow link; the JSON timeout
    // is too short for them, so archive transfers keep a floor of five minutes.
    const timeout = AbortSignal.timeout(Math.max(this.options.timeoutMs, TRANSFER_TIMEOUT_FLOOR_MS))
    let response: Response
    try {
      response = await fetch(this.url(`/api/v1/downloads/skill/${encodeURIComponent(skillId)}/${encodeURIComponent(version)}`), {
        headers,
        redirect: 'follow',
        signal: signal === undefined ? timeout : AbortSignal.any([timeout, signal]),
      })
    } catch (error) {
      if (signal?.aborted) throw error
      throw new SaasError(502, 'saas_upstream_error', `The archive download failed: ${describeTransport(error)}`)
    }
    if (response.status === 402) {
      throw new SaasError(402, 'skill_not_purchased', 'This skill is not purchased yet.')
    }
    if (!response.ok) {
      throw new SaasError(response.status, 'saas_upstream_error', `The archive download failed with ${String(response.status)}.`)
    }
    return new Uint8Array(await response.arrayBuffer())
  }
}

/**
 * Cordis service key of the host's platform account.
 *
 * The skill store owns the tokens (it is the plugin that talks to the
 * platform) and provides this service so a single platform sign-in can cover
 * every host plugin that needs the account, matching how qagent-webui stores
 * one token set per local session and lets every request of that session use
 * it.
 */
export const SAAS_ACCOUNT_SERVICE = 'dshxSaasAccount'

/** One platform sign-in held by the host; tokens never reach the browser. */
export interface SaasAccount {
  email: string
  accessToken: string
  /** `qagent_console_rt` cookie value; empty when the platform issued none. */
  refreshToken: string
  /** Epoch milliseconds the access token expires at; 0 when unknown. */
  expiresAt: number
}

/** Host-wide platform sign-in shared by host plugins. */
export interface SaasAccountService {
  /** The linked account as stored, without probing the platform. */
  current(): SaasAccount | undefined
  /** The bearer token store calls use; `undefined` when no account is linked. */
  token(): Promise<string | undefined>
  /**
   * Confirm the linked account is still usable. An access token that is at or
   * near its expiry is renewed once; `undefined` means the platform session is
   * gone and the caller should treat the visitor as signed out.
   */
  verify(): Promise<SaasAccount | undefined>
  /** Sign in, persist the tokens, and resolve with the linked account. */
  login(email: string, password: string): Promise<SaasAccount>
  /** Forget the linked account and the credential mirroring its token. */
  logout(): Promise<void>
  /** The store API client bound to this account's token and renewals. */
  client(): SaasClient
}
