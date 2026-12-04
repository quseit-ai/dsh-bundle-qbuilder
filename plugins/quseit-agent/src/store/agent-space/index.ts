import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
// Side-effect type import: declaration-merges `ctx.commands` (the optional
// child this plugin registers its slash command into).
import type {} from '@deepseek-ai/dsh-commands'
import { credentialRef } from '@deepseek-ai/dsh-credentials'
import type {} from '@deepseek-ai/dsh-host-webserver'
import z from '@deepseek-ai/schemastery'
import {
  SAAS_ACCOUNT_SERVICE,
  SaasClient,
  SaasError,
  type PackOverrides,
  type SaasAccountService,
} from '../skill-pack/index.ts'
import { ContentChangedError, previewLocalSkill, pushLocalSkill } from './push.ts'
import { agentSpaceDomainSpec, type Receipt } from './spec.ts'
import { deploymentOffersAgentSpace, orgHasAgentSpace } from './status.ts'
import { registerAgentSpaceTools } from './tools.ts'
import { registerAgentSpaceCommands } from './commands.ts'

const PREFIX = '/api/agent-space'

/** Cordis key `dshx-plugin-brand` provides (its exported `BRAND_SERVICE`). */
const BRAND_SERVICE = 'dshxBrand'

export interface Config {
  /** AgentSpace API origin; must be http(s). */
  apiBaseUrl: string
  /** Organization code sent with every request. */
  orgCode: string
  /** Credential reference holding the SaaS bearer token. */
  tokenRef: string
  /** Whether this deployment has AgentSpace enabled at all. */
  enabled: boolean
  /** Per-request network timeout. */
  timeoutMs: number
  /** Maximum JSON request body. */
  maxBodyBytes: number
}

export const Config: z<Config> = z.object({
  apiBaseUrl: z.string().default('https://api.quseit.cn'),
  orgCode: z.string().default('QUSEIT66'),
  tokenRef: z.string().default('QUSEIT_SAAS_TOKEN'),
  enabled: z.boolean().default(false),
  timeoutMs: z.natural().min(1).default(15_000),
  maxBodyBytes: z.natural().min(1).default(64 * 1024),
})

export const name = 'dshx-agent-space'
export const inject = ['webServer', 'connection', 'storageDomain', 'credentials', 'skills', 'tools', 'workingDirectory']

class AasError extends Error {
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
    if (size > maxBytes) throw new AasError(413, 'body_too_large', 'Request body is too large.')
    chunks.push(buffer)
  }
  if (chunks.length === 0) throw new AasError(400, 'bad_request', 'A JSON body is required.')
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new AasError(400, 'bad_request', 'Request body is not valid JSON.')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new AasError(400, 'bad_request', 'Request body must be a JSON object.')
  }
  return parsed as Record<string, unknown>
}

function requireField(body: Record<string, unknown>, key: string): string {
  const value = body[key]
  if (typeof value !== 'string' || value === '') throw new AasError(400, 'bad_request', `"${key}" must be a non-empty string.`)
  return value
}

/**
 * AgentSpace integration: a short-lived SSO entry and local-skill pushes into
 * the user's private library. Tickets are returned to the caller and never
 * logged, cached, or persisted.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  if (!/^https?:\/\//u.test(config.apiBaseUrl)) {
    throw new Error('dshx-agent-space: apiBaseUrl must be an http(s) origin')
  }
  const domain = await ctx.storageDomain.open(agentSpaceDomainSpec)
  ctx.effect(() => () => domain.close(), 'dshx-agent-space: close domain')
  const receipts = domain.table('receipts')

  const client = new SaasClient({
    baseUrl: config.apiBaseUrl,
    orgCode: config.orgCode,
    timeoutMs: config.timeoutMs,
    token: async () => (await ctx.credentials.resolve(credentialRef(config.tokenRef)))?.value,
  })

  /**
   * The store's client when that row is mounted: it follows the network
   * dialog's origin override and renews an expired token. The row's own
   * client is the fallback for a deployment that mounts AgentSpace alone.
   */
  function platformClient(): SaasClient {
    return (ctx.get(SAAS_ACCOUNT_SERVICE) as SaasAccountService | undefined)?.client() ?? client
  }

  /**
   * Whether this deployment offers AgentSpace at all.
   *
   * The `brand.yml` deployment switch (`auth.aas_platform`) is published by
   * `dshx-plugin-brand`; the config flag is an explicit override. The bundle
   * orders the brand row ahead of this one, so it is already provided when the
   * chat tool is registered.
   */
  function deploymentEnabled(): boolean {
    return deploymentOffersAgentSpace(config.enabled, ctx.get(BRAND_SERVICE))
  }

  /**
   * Whether the signed-in account's active organization may use AgentSpace.
   *
   * The deployment switch alone is not enough: qagent-webui hides the entry
   * unless the platform reports `aas_enabled` on the membership selected by
   * the access token. Prefer the skill store's client when it is mounted — it
   * renews an expired token — and read the entitlement per request so a plan
   * change applies without restarting. Every failure (no account, old
   * platform, transport) reads as not enabled, as in qagent-webui.
   */
  async function accountHasAgentSpace(): Promise<boolean> {
    if (!deploymentEnabled()) return false
    try {
      return orgHasAgentSpace(await platformClient().request<unknown>('GET', '/api/v1/auth/me'))
    } catch {
      return false
    }
  }

  function failure(res: ServerResponse, error: unknown): void {
    if (error instanceof AasError) {
      sendJson(res, error.status, { error: error.code, message: error.message })
      return
    }
    if (error instanceof SaasError) {
      const code = error.status === 401 ? 'aas_account_unlinked' : error.code
      sendJson(res, error.status === 401 ? 401 : error.status, { error: code, message: error.message })
      return
    }
    ctx.logger.warn(`dshx-agent-space: ${String(error)}`)
    sendJson(res, 500, { error: 'internal', message: 'AgentSpace failed.' })
  }

  function route(method: 'GET' | 'POST', path: string, run: (req: IncomingMessage, res: ServerResponse) => Promise<void>): void {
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
        if (req.method !== method) {
          res.writeHead(405, { allow: `${method}, HEAD`, 'cache-control': 'no-store' })
          res.end()
          return
        }
        try {
          await run(req, res)
        } catch (error) {
          failure(res, error)
        }
      },
    }), `dshx-agent-space: ${method} ${PREFIX}/${path}`)
  }

  route('GET', 'status', async (_req, res) => {
    sendJson(res, 200, { enabled: await accountHasAgentSpace() })
  })

  route('POST', 'sso', async (_req, res) => {
    if (!deploymentEnabled()) throw new AasError(409, 'aas_not_enabled', 'AgentSpace is not enabled for this organization.')
    let ticket: { url?: unknown }
    try {
      ticket = await platformClient().request<{ url?: unknown }>('POST', '/api/v1/aas/sso-ticket', {}, true)
    } catch (error) {
      if (error instanceof SaasError && error.code === 'aas_not_enabled') {
        throw new AasError(409, 'aas_not_enabled', error.message)
      }
      throw error
    }
    if (typeof ticket.url !== 'string' || !/^https?:\/\//u.test(ticket.url)) {
      throw new AasError(502, 'aas_upstream_error', 'AgentSpace returned no usable entry URL.')
    }
    // The URL is a bearer credential: it is delivered and never logged.
    sendJson(res, 200, { url: ticket.url })
  })

  route('POST', 'push', async (req, res) => {
    if (!deploymentEnabled()) throw new AasError(409, 'aas_not_enabled', 'AgentSpace is not enabled for this organization.')
    const body = await readJson(req, config.maxBodyBytes)
    const dir = requireField(body, 'dir')
    const previewHash = requireField(body, 'previewHash')
    let pushed
    try {
      pushed = await pushLocalSkill({ client: platformClient(), receipts }, dir, previewHash)
    } catch (error) {
      if (error instanceof ContentChangedError) throw new AasError(409, 'content_changed', error.message)
      throw error
    }
    sendJson(res, 200, { slug: pushed.manifest.slug, version: pushed.manifest.version, status: pushed.status })
  })

  route('GET', 'receipts', async (_req, res) => {
    const list: Receipt[] = []
    for (const [, receipt] of receipts.entries()) list.push(receipt)
    list.sort((left, right) => right.pushedAt - left.pushedAt)
    sendJson(res, 200, { pushes: list })
  })

  // The chat surface runs on the same push pipeline as the route above;
  // consent is enforced through the approval seam, while the human command
  // line carries its own (`--yes`). A deployment without AgentSpace does not
  // advertise either surface at all.
  if (deploymentEnabled()) {
    const toolDeps = {
      previewLocal: previewLocalSkill,
      pushLocal: (dir: string, previewHash: string, overrides?: PackOverrides, signal?: AbortSignal) =>
        pushLocalSkill({ client: platformClient(), receipts }, dir, previewHash, overrides, signal),
    }
    ctx.effect(() => registerAgentSpaceTools(ctx, toolDeps), 'dshx-agent-space: chat tools')
    ctx.inject(['commands'], commandCtx => commandCtx.effect(
      () => registerAgentSpaceCommands(commandCtx, toolDeps),
      'dshx-agent-space: publish command',
    ))
  }
}

function sendJson(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    'cache-control': 'no-store',
    'content-type': 'application/json; charset=utf-8',
  })
  res.end(JSON.stringify(body))
}
