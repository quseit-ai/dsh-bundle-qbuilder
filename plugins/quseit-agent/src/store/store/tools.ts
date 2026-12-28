/**
 * Chat surface of the skill store: the `publish_skill_to_store` and
 * `skill_market` tools, ported from qagent-webui's `api/skills_publish_tool.py`
 * and `api/skills_market_tool.py`. Design: `docs/DESIGN.chat-tools.zh.md`.
 *
 * Machine-changing actions (publish, submit_review, install, uninstall) are
 * gated in CODE through the harness approval seam (`ctx.get('approval')`,
 * consumed opportunistically like the tool pipeline's own `ask` resolution):
 * `'allowed-once'` is the only grant; rejection, cancellation, a missing
 * service, or an agent-less call all fail closed with a pointer to the Skill
 * Store settings section. The platform token never enters the model context —
 * tool results carry outcomes only.
 */

import type {} from '@deepseek-ai/dsh-skill'
import { defineTool, type ToolDefinition, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import { SaasError } from '../skill-pack/index.ts'
import type { SkillManifest } from '../skill-pack/index.ts'
import type { SkillSummary } from '@deepseek-ai/dsh-skill'
import {
  publishStoreAction,
  type PublishResult,
  type StoreActionConfirmRequest,
  type StoreActionVerdict,
  type StorePluginPreview,
  type StorePreview,
  type StoreToolsDeps,
} from './actions.ts'
import { describeError, purchaseMessage } from './errors.ts'
import { normalizeLibrary, pickTarget, searchEntries, type MarketEntry } from './market.ts'

export type {
  PublishResult,
  StoreInstallResult,
  StorePreview,
  StorePublishResult,
  StoreToolsDeps,
} from './actions.ts'

/**
 * The context seams the tools touch, declared structurally so the unit tests
 * can drive the handlers without a Cordis application.
 */
export interface StoreToolContext {
  readonly tools: { register(definition: ToolDefinition): () => void }
  readonly skills: {
    list(options?: {
      readonly cwd?: string
      readonly signal?: AbortSignal
      /** Viewing scope: omitted reads the root layer alone. */
      readonly scope?: object
    }): Promise<readonly SkillSummary[]>
  }
  /**
   * Resolves the agent's current directory, which discovery needs to see
   * workspace-level skills. Optional so a context without the service still
   * finds agent-scoped (user-level) skills.
   */
  readonly workingDirectory?: {
    ensure(agent: NonNullable<ToolRunContext['agent']>, signal?: AbortSignal): Promise<string>
  }
  get(name: 'approval'): unknown
  readonly logger: { warn(...args: unknown[]): void }
}

// ── approval gate ──────────────────────────────────────────────────────────

/** Closed approval outcome vocabulary (mirrors `dsh-user-approval`). */
type ApprovalOutcome = 'allowed-once' | 'rejected' | 'cancelled' | 'unavailable'

/** Structural slice of `ApprovalService.request` the gate calls. */
interface ApprovalAnswer {
  request(request: {
    readonly agent: unknown
    readonly toolName: string
    readonly callId?: unknown
    readonly reason?: string
    readonly displayReason?: { readonly en: string; readonly [locale: string]: string }
    readonly signal?: AbortSignal
  }): Promise<ApprovalOutcome>
}

/** Localized confirmation-card text; `en` doubles as the audit reason. */
type Bilingual = { readonly en: string; readonly zh: string }

/** One gate verdict; `denied` carries the model-facing explanation. */
type Gate = { readonly kind: 'allowed' } | { readonly kind: 'denied'; readonly message: string }

const PANEL_POINTER = 'Ask the user to use the Skill Store settings section instead.'

/**
 * Raise the in-app confirmation card and await its answer inside this call.
 * Everything except `'allowed-once'` — rejection, the `'never'` policy,
 * cancellation, a missing approval service, an agent-less call, or a raise
 * failure — denies with nothing changed.
 * @param ctx - plugin context used to reach the approval service.
 * @param exec - the running tool call (agent, call id, cancellation).
 * @param toolName - tool the card names.
 * @param card - bilingual card text.
 */
async function approvalGate(
  ctx: StoreToolContext,
  exec: ToolRunContext,
  toolName: string,
  card: Bilingual,
): Promise<Gate> {
  if (exec.agent === undefined) {
    return {
      kind: 'denied',
      message: `The in-app confirmation card is unavailable here (no agent session), so this cannot be user-approved. ${PANEL_POINTER}`,
    }
  }
  const raw = ctx.get('approval')
  const approval = typeof raw === 'object' && raw !== null && typeof (raw as ApprovalAnswer).request === 'function'
    ? raw as ApprovalAnswer
    : undefined
  if (approval === undefined) {
    return {
      kind: 'denied',
      message: `No approval service is composed in this deployment, so this cannot be user-approved. ${PANEL_POINTER}`,
    }
  }
  let outcome: ApprovalOutcome
  try {
    outcome = await approval.request({
      agent: exec.agent,
      toolName,
      callId: exec.callId,
      reason: card.en,
      displayReason: card,
      signal: exec.signal,
    })
  } catch (error) {
    ctx.logger.warn(`dshx-skill-store: approval gate failed: ${String(error)}`)
    return {
      kind: 'denied',
      message: `The confirmation card could not be raised. ${PANEL_POINTER}`,
    }
  }
  switch (outcome) {
    case 'allowed-once': return { kind: 'allowed' }
    case 'rejected':
      return {
        kind: 'denied',
        message: 'The user did not confirm (rejected, or the approval policy is "never"); nothing was changed. '
          + PANEL_POINTER,
      }
    case 'cancelled':
      return { kind: 'denied', message: 'The confirmation was cancelled; nothing was changed.' }
    default:
      return {
        kind: 'denied',
        message: `No approval answerer was available, so the request failed closed; nothing was changed. ${PANEL_POINTER}`,
      }
  }
}

// ── shared helpers ─────────────────────────────────────────────────────────

/** A purchase-required result value shared by the install paths. */
function purchaseRequired(entry: MarketEntry): { ok: false; purchaseRequired: true; id: string; name: string; price: string; error: string } {
  return {
    ok: false,
    purchaseRequired: true,
    id: entry.id,
    name: entry.name,
    price: entry.pricePts,
    error: purchaseMessage(entry.name, entry.pricePts),
  }
}

/** The reload wording for install/uninstall results (per-model-request discovery). */
const RELOAD_NOTE = 'The skill catalog refreshes automatically: the change applies to the next message in this ' +
  'conversation and to new conversations.'

/** One `GET /api/v1/skills/library` through the shared client. */
async function libraryEntries(deps: StoreToolsDeps, signal: AbortSignal | undefined): Promise<MarketEntry[]> {
  const raw = deps.marketLibrary === undefined
    ? await deps.client.request<unknown>('GET', '/api/v1/skills/library', undefined, false, signal)
    : await deps.marketLibrary('SKILL', signal)
  return normalizeLibrary(raw)
}

async function pluginLibraryEntries(deps: StoreToolsDeps, signal: AbortSignal | undefined): Promise<MarketEntry[]> {
  const raw = deps.marketLibrary === undefined
    ? await deps.client.request<unknown>('GET', '/api/v1/skills/library?kinds=PLUGIN', undefined, false, signal)
    : await deps.marketLibrary('PLUGIN', signal)
  return normalizeLibrary(raw)
}

function activeBackend(deps: StoreToolsDeps): 'quseit' | 'skillhub' {
  return deps.backendId?.() ?? 'quseit'
}

// ── confirmation cards ─────────────────────────────────────────────────────

function publishCard(preview: StorePreview, email: string | null): Bilingual {
  const kb = Math.max(1, Math.round(preview.totalBytes / 1024))
  const head = `${preview.manifest.name} → ${preview.manifest.slug} · v${preview.manifest.version}`
  const files = `Files / 文件: ${String(preview.files.length)} (${String(kb)} KB)`
  const account = email ?? 'the linked store account / 已关联的商店账号'
  return {
    en: [
      'Publish skill to the store:',
      `  ${head}`,
      `  Account: ${account}`,
      `  ${files}`,
      '  Hidden files are never packaged. The upload enters the org review queue (IN_REVIEW) ',
      '  and becomes installable for others only after a reviewer approves it.',
    ].join('\n'),
    zh: [
      '发布技能到技能商店：',
      `  ${head}`,
      `  账号 / Account: ${account}`,
      `  ${files}`,
      '  隐藏文件不会打包。上传后进入机构审核队列（IN_REVIEW），',
      '  审核通过后其他成员才能安装。',
    ].join('\n'),
  }
}

function installCard(entry: MarketEntry): Bilingual {
  const version = entry.version === '' ? '' : ` · v${entry.version}`
  const description = entry.description === '' ? '' : `\n  ${entry.description.slice(0, 200)}`
  return {
    en: `Install skill:\n  ${entry.name}${version}\n  id: ${entry.id}${description}\n  Installed into this machine's store-skills directory.`,
    zh: `安装技能：\n  ${entry.name}${version}\n  id: ${entry.id}${description}\n  安装到本机 store-skills 目录。`,
  }
}

function uninstallCard(slug: string, version: string, name: string): Bilingual {
  const versioned = version === '' ? '' : ` · v${version}`
  return {
    en: `Uninstall skill:\n  ${name} (${slug})${versioned}\n  Removes only this skill's install directory; locally-authored skills are untouched.`,
    zh: `卸载技能：\n  ${name}（${slug}）${versioned}\n  仅删除该技能自己的安装目录，本地自建技能不受影响。`,
  }
}

function reviewCard(manifest: SkillManifest): Bilingual {
  return {
    en: `Submit skill for review:\n  ${manifest.name} → ${manifest.slug}\n  State → IN_REVIEW (enters the org review queue; re-upload is blocked while under review).`,
    zh: `提交技能审核：\n  ${manifest.name} → ${manifest.slug}\n  状态 → IN_REVIEW（进入机构审核队列，审核期间无法重新上传）。`,
  }
}

// ── publish_skill_to_store ─────────────────────────────────────────────────

const PUBLISH_DESCRIPTION = 'Upload a locally-authored skill to the ORGANIZATION skill store — the shared '
  + 'marketplace (技能商店 / 技能市场) other members install from after review — as the signed-in account. '
  + 'Trigger phrases: 发布到技能商店 / 发布到技能市场 / 发布这个技能 / 把技能发到市场 / publish this skill.\n'
  + 'DESTINATION: this tool is the STORE only. To push a skill into the user\'s own 智空间 / AgentSpace, point '
  + 'them at the AgentSpace page instead. A bare 发布 / 上传 naming no destination: ask '
  + '\'到机构技能商店还是你的智空间？\' BEFORE calling anything.\n'
  + 'Actions:\n'
  + '- action=\'preview\': dry-run. Returns the effective slug/version, file count, size, and archive hash. '
  + 'Use it to discuss metadata with the user or diagnose failures.\n'
  + '- action=\'publish\': performs the upload. The confirmation card is raised and AWAITED INSIDE this call — '
  + 'by the time you see a result the user has already clicked, and the upload either completed (ok=true) or was '
  + 'not approved. Do NOT collect a textual confirmation yourself; call it when the user asks to publish. '
  + 'TENSE: when you speak, the card is already behind you — never say a card \'will\' appear; report success in '
  + 'the past tense.\n'
  + '- action=\'submit_review\': re-submits an earlier upload (a DRAFT, or a version whose automatic submission '
  + 'failed) to the review queue; gated by its own card. Only call it once the user wants the review to proceed.\n'
  + 'Metadata: pass slug (a short kebab-case English identifier) when the skill\'s name cannot produce one; the '
  + 'platform requires an ASCII slug. Never invent metadata — the archive ships the skill\'s own SKILL.md.\n'
  + 'Only locally-authored skills are eligible; skills installed from the store are rejected. A new upload ends '
  + 'IN_REVIEW: it is NOT visible to others until a reviewer approves — say \'waiting for review\', never '
  + '\'it is live\'. After ok=true, read the stored metadata back from the result and confirm it with the user; '
  + 'if they want changes, edit the local SKILL.md and call action=\'publish\' again (the same version is '
  + 'overwritten; bumping version creates a new one).\n'
  + 'The result is data for you, not text for the user: never paste raw field names or booleans at them.'

const SKILL_LINE = {
  type: 'object',
  additionalProperties: true,
  properties: {
    name: { type: 'string' },
    slug: { type: 'string' },
    version: { type: 'string' },
  },
} as const

const PREVIEW_BODY = {
  type: 'object',
  additionalProperties: true,
  properties: {
    fileCount: { type: 'integer' },
    totalBytes: { type: 'integer' },
    zipBytes: { type: 'integer' },
    sha256: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
  },
} as const

const PUBLISHED_BODY = {
  type: 'object',
  additionalProperties: true,
  properties: {
    skillId: { type: 'string' },
    version: { type: 'string' },
    status: { type: 'string' },
    sha256: { type: 'string' },
  },
} as const

/**
 * Build the publish tool over the shared store internals.
 * @param deps - store internals shared with the HTTP routes.
 */
function publishTool(ctx: StoreToolContext, deps: StoreToolsDeps): ToolDefinition {
  return defineTool({
    name: 'publish_skill_to_store',
    description: PUBLISH_DESCRIPTION,
    parameters: {
      action: {
        type: 'string',
        enum: ['preview', 'publish', 'submit_review'],
        required: true,
        description: 'preview = dry-run; publish = upload gated by an in-app confirmation card; '
          + 'submit_review = re-send an earlier upload to the review queue (own card).',
      },
      skill_name: {
        type: 'string',
        required: true,
        description: 'Frontmatter name or directory name of the local skill.',
      },
      slug: {
        type: 'string',
        description: 'Short kebab-case English identifier; required when the skill name is not kebab-case.',
      },
      version: { type: 'string', description: 'Version override (semver); usually omit.' },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          action: { type: 'string', required: true },
          ok: { type: 'boolean', required: true },
          skill: SKILL_LINE,
          preview: PREVIEW_BODY,
          published: PUBLISHED_BODY,
          cancelled: { type: 'boolean' },
          error: { type: 'string' },
          note: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    presentCall: args => ({
      card: 'generic',
      title: `skill store · ${args.action} ${args.skill_name}`,
      kind: 'other',
    }),
    async execute(args, exec): Promise<PublishResult> {
      // The tool keeps the approval gate: the model can be wrong about what
      // the user asked for, while a typed command line is the user's own.
      const confirm = async (request: StoreActionConfirmRequest): Promise<StoreActionVerdict> => {
        const card = request.kind === 'publish'
          ? publishCard(request.preview, deps.email())
          : reviewCard(request.manifest)
        const gate = await approvalGate(ctx, exec, 'publish_skill_to_store', card)
        return gate.kind === 'allowed' ? { allowed: true } : { allowed: false, message: gate.message }
      }
      return publishStoreAction(ctx, deps, {
        action: args.action,
        skill: args.skill_name,
        ...args.slug === undefined ? {} : { slug: args.slug },
        ...args.version === undefined ? {} : { version: args.version },
        confirm,
      }, exec)
    },
  })
}

// ── skill_market ───────────────────────────────────────────────────────────

/** Canonical result value of the market tool's every action. */
type MarketResult = {
  action: string
  ok: boolean
  results?: MarketRow[]
  installed?: InstalledRow[]
  totalAvailable?: number
  returned?: number
  alreadyInstalled?: boolean
  purchaseRequired?: boolean
  id?: string
  name?: string
  price?: string
  sha256?: string
  uninstalled?: string
  cancelled?: boolean
  error?: string
  note?: string
}

/** One search-result row for the model. */
type MarketRow = {
  id: string
  name: string
  slug: string
  description: string
  version: string
  category: string
  installed: boolean
  purchased: boolean
  pricingTier: string
  price?: string
}

/** One installed-skill row for the model. */
type InstalledRow = {
  slug: string
  skillId?: string
  name?: string
  version?: string
  installedAt?: number
}

const DEFAULT_SEARCH_LIMIT = 10
const MAX_SEARCH_LIMIT = 25

const MARKET_DESCRIPTION = 'Search the organization skill store (技能商店 / 技能市场), install a skill from it, '
  + 'or uninstall a store skill installed on this machine. This tool NEVER publishes — for publishing use '
  + 'publish_skill_to_store. Trigger phrases: 有没有什么技能能… / 搜一下技能市场 / 装这个技能 / 把 XX 技能卸载掉 '
  + '/ find a skill for… / install that skill.\n'
  + 'Actions:\n'
  + '- action=\'search\': read-only. Pass the user\'s need as query (their own words are fine — matching runs '
  + 'over name, description, category, tags, and triggers). Omit query to list the whole market. Each result '
  + 'carries id / name / description / version / installed. No card, nothing changes.\n'
  + '  ZERO HITS: do NOT keep re-searching with reworded keywords — matching is a plain keyword match over a '
  + 'market that is usually small, so a miss means the wording is not in the catalogue. Call search ONCE more '
  + 'with NO query (total_available says how big the market is), pick from that list, or tell the user nothing '
  + 'fits.\n'
  + '- action=\'list_installed\': read-only. Store skills installed on THIS machine. Locally-authored skills '
  + 'are NOT listed and cannot be uninstalled here.\n'
  + '- action=\'install\': downloads and installs one skill. The confirmation card is raised and AWAITED INSIDE '
  + 'this call — by the time you see a result the user has already clicked, and the install either completed or '
  + 'was denied. Do not ask for textual confirmation; report success in the past tense. A paid skill the user '
  + 'has not bought returns purchase_required with the price — the user must buy it in the Skill Store settings '
  + 'section; this tool never spends their balance.\n'
  + '- action=\'uninstall\': removes an installed store skill, gated by its own card. Only skills listed by '
  + 'list_installed are valid targets.\n'
  + 'Targeting: \'skill\' takes the id (exact) from a search result, or the skill\'s name. An ambiguous name '
  + 'returns the candidates — ask the user, then pass the id. Never guess.\n'
  + 'The result is data for you, not text for the user: do not paste raw field names, ids, or booleans at them '
  + 'unless they asked for the id.'

const RESULT_LINE = {
  type: 'object',
  additionalProperties: true,
  properties: {
    id: { type: 'string', required: true },
    name: { type: 'string', required: true },
    slug: { type: 'string' },
    description: { type: 'string' },
    version: { type: 'string' },
    category: { type: 'string' },
    installed: { type: 'boolean' },
    purchased: { type: 'boolean' },
    pricingTier: { type: 'string' },
    price: { type: 'string' },
  },
} as const

const INSTALLED_LINE = {
  type: 'object',
  additionalProperties: true,
  properties: {
    slug: { type: 'string', required: true },
    skillId: { type: 'string' },
    name: { type: 'string' },
    version: { type: 'string' },
    installedAt: { type: 'integer' },
  },
} as const

/**
 * Build the market tool over the shared store internals.
 * @param deps - store internals shared with the HTTP routes.
 */
function marketTool(ctx: StoreToolContext, deps: StoreToolsDeps): ToolDefinition {
  return defineTool({
    name: 'skill_market',
    description: MARKET_DESCRIPTION,
    parameters: {
      action: {
        type: 'string',
        enum: ['search', 'list_installed', 'install', 'uninstall'],
        required: true,
        description: 'search / list_installed = read-only; install / uninstall change this machine, '
          + 'each gated by its own in-app confirmation card.',
      },
      query: {
        type: 'string',
        description: 'action=\'search\' only: what the user needs, in their own words. Omit to list the market.',
      },
      skill: {
        type: 'string',
        description: 'action=\'install\' / \'uninstall\': the store id from a search or list_installed result, '
          + 'or the skill\'s name.',
      },
      limit: {
        type: 'integer',
        description: `action='search' only: how many results to return (default ${String(DEFAULT_SEARCH_LIMIT)}, max ${String(MAX_SEARCH_LIMIT)}).`,
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          action: { type: 'string', required: true },
          ok: { type: 'boolean', required: true },
          results: { type: 'array', items: RESULT_LINE },
          installed: { type: 'array', items: INSTALLED_LINE },
          totalAvailable: { type: 'integer' },
          returned: { type: 'integer' },
          alreadyInstalled: { type: 'boolean' },
          purchaseRequired: { type: 'boolean' },
          cancelled: { type: 'boolean' },
          error: { type: 'string' },
          note: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    presentCall: args => ({
      card: 'generic',
      title: `skill market · ${args.action}${args.skill !== undefined ? ` ${args.skill}` : ''}`,
      kind: args.action === 'search' ? 'search' : 'other',
    }),
    async execute(args, exec): Promise<MarketResult> {
      try {
        if (args.action === 'search') return await searchAction(deps, exec, args.query ?? '', args.limit)
        if (args.action === 'list_installed') return await listInstalledAction(deps)
        if (args.action === 'install') return await installAction(ctx, deps, exec, args.skill ?? '')
        return await uninstallAction(ctx, deps, exec, args.skill ?? '')
      } catch (error) {
        return { action: args.action, ok: false, error: describeError(error) }
      }
    },
  })
}

/** `action='search'`: read-only ranked listing over the library. */
async function searchAction(
  deps: StoreToolsDeps,
  exec: ToolRunContext,
  query: string,
  limitArg: number | undefined,
): Promise<MarketResult> {
  const limit = Math.max(1, Math.min(MAX_SEARCH_LIMIT, limitArg ?? DEFAULT_SEARCH_LIMIT))
  const entries = await libraryEntries(deps, exec.signal)
  if (entries.length === 0) {
    return {
      action: 'search',
      ok: true,
      totalAvailable: 0,
      returned: 0,
      results: [],
      note: 'The marketplace is empty for this user (nothing to install). Say so instead of searching again.',
    }
  }
  const records = await deps.installedRecords()
  const installedSlugs = new Set(records.map(record => record.slug))
  for (const entry of entries) entry.installed = installedSlugs.has(entry.slug)
  const results = searchEntries(entries, query, limit)
  const note = results.length > 0
    ? 'Read-only search. To install one, call action=\'install\' with its id — a confirmation card is raised '
      + 'inside that call.'
    : query.trim() !== ''
      ? `No match for this wording. Do NOT retry with reworded keywords — matching is a plain keyword match, so `
        + `another synonym will not help. The marketplace holds ${String(entries.length)} skills in total: call `
        + `action='search' once with NO query to see them and pick from that list, or tell the user nothing in `
        + `the marketplace fits.`
      : 'The marketplace returned no skills for this listing.'
  return {
    action: 'search',
    ok: true,
    totalAvailable: entries.length,
    returned: results.length,
    results: results.map(entry => entryView(entry)),
    note,
  }
}

/** `action='list_installed'`: the installation records, read-only. */
async function listInstalledAction(deps: StoreToolsDeps): Promise<MarketResult> {
  const records = await deps.installedRecords()
  return {
    action: 'list_installed',
    ok: true,
    installed: records.map(record => ({
      slug: record.slug,
      skillId: record.skillId,
      version: record.version,
      installedAt: record.installedAt,
    })),
    returned: records.length,
    note: 'Store skills installed on THIS machine. Locally-authored skills are not listed here and cannot be '
      + 'uninstalled with this tool.',
  }
}

/** `action='install'`: resolve, purchase-gate, confirm, then install. */
async function installAction(
  ctx: StoreToolContext,
  deps: StoreToolsDeps,
  exec: ToolRunContext,
  target: string,
): Promise<MarketResult> {
  if (target === '') return { action: 'install', ok: false, error: 'skill is required for action=\'install\'.' }
  const entries = await libraryEntries(deps, exec.signal)
  const resolution = pickTarget(entries, target)
  if (resolution.status === 'ambiguous') {
    return {
      action: 'install',
      ok: false,
      error: `'${target}' matches more than one skill: ${resolution.matches.map(entry => `${entry.name} (${entry.id})`).slice(0, 8).join(', ')}. Ask the user which one they mean and pass its id.`,
    }
  }
  if (resolution.status === 'missing') {
    return {
      action: 'install',
      ok: false,
      error: `No skill matching '${target}' was found in the marketplace. Run action='search' first and use an id from the results.`,
    }
  }
  const entry = resolution.entry
  const records = await deps.installedRecords()
  if (records.some(record => record.slug === entry.slug)) {
    return {
      action: 'install',
      ok: true,
      alreadyInstalled: true,
      installed: [{ slug: entry.slug, name: entry.name, version: entry.version }],
      note: 'This skill is already installed on this machine; nothing was downloaded.',
    }
  }
  if (entry.version === '') {
    return { action: 'install', ok: false, error: `'${entry.name}' has no published version to install yet.` }
  }
  if (entry.pricingTier === 'PRO_INDIVIDUAL' && !entry.purchased) {
    return { action: 'install', ...purchaseRequired(entry) }
  }
  const gate = await approvalGate(ctx, exec, 'skill_market', installCard(entry))
  if (gate.kind === 'denied') return { action: 'install', ok: false, cancelled: true, error: gate.message }
  try {
    const result = await deps.installSkill(entry.id, entry.version, exec.signal)
    return {
      action: 'install',
      ok: true,
      installed: [{ slug: result.installed, skillId: entry.id, name: entry.name, version: result.version }],
      sha256: result.sha256,
      note: RELOAD_NOTE,
    }
  } catch (error) {
    if (error instanceof SaasError && error.code === 'skill_not_purchased') {
      return { action: 'install', ...purchaseRequired(entry) }
    }
    throw error
  }
}

/** `action='uninstall'`: resolve against the installation records, confirm, remove. */
async function uninstallAction(
  ctx: StoreToolContext,
  deps: StoreToolsDeps,
  exec: ToolRunContext,
  target: string,
): Promise<MarketResult> {
  if (target === '') return { action: 'uninstall', ok: false, error: 'skill is required for action=\'uninstall\'.' }
  const records = await deps.installedRecords()
  if (records.length === 0) {
    return {
      action: 'uninstall',
      ok: false,
      error: 'No marketplace skills are installed on this machine, so there is nothing to uninstall.',
    }
  }
  // Records carry slugs only; the library supplies display names when reachable.
  let names = new Map<string, string>()
  try {
    names = new Map((await libraryEntries(deps, exec.signal)).map(entry => [entry.slug, entry.name]))
  } catch {
    // Name resolution is cosmetic; slug matching below still works offline.
  }
  const resolution = pickTarget(
    records.map(record => ({ id: record.skillId, slug: record.slug, name: names.get(record.slug) ?? record.slug })),
    target,
  )
  if (resolution.status === 'ambiguous') {
    return {
      action: 'uninstall',
      ok: false,
      error: `'${target}' matches more than one installed skill: ${resolution.matches.map(entry => entry.slug).slice(0, 8).join(', ')}. Pass the exact slug or id.`,
    }
  }
  if (resolution.status === 'missing') {
    return {
      action: 'uninstall',
      ok: false,
      error: `'${target}' is not an installed marketplace skill. Call action='list_installed' to see what can be uninstalled; locally-authored skills are managed outside this tool.`,
    }
  }
  const record = records.find(item => item.slug === resolution.entry.slug)
  if (record === undefined) return { action: 'uninstall', ok: false, error: 'Internal: resolved record missing.' }
  const gate = await approvalGate(
    ctx,
    exec,
    'skill_market',
    uninstallCard(record.slug, record.version, names.get(record.slug) ?? record.slug),
  )
  if (gate.kind === 'denied') return { action: 'uninstall', ok: false, cancelled: true, error: gate.message }
  await deps.uninstallSkill(record.slug)
  return {
    action: 'uninstall',
    ok: true,
    uninstalled: record.slug,
    note: RELOAD_NOTE,
  }
}

/** One search-result row for the model. */
function entryView(entry: MarketEntry): MarketRow {
  return {
    id: entry.id,
    name: entry.name,
    slug: entry.slug,
    description: entry.description,
    version: entry.version,
    category: entry.category,
    installed: entry.installed,
    purchased: entry.purchased,
    pricingTier: entry.pricingTier,
    ...(entry.pricePts === '' ? {} : { price: entry.pricePts }),
    ...(entry.pluginType === undefined ? {} : { pluginType: entry.pluginType }),
  }
}

// ── plugin market and local plugin publishing ─────────────────────────────

type PluginPublished = {
  skillId: string
  version: string
  status: string
  sha256: string
  kind?: string
  pluginType?: string
}

type PluginResult = {
  action: string
  ok: boolean
  results?: MarketRow[]
  installed?: InstalledRow[]
  plugin?: PluginInstallationRow
  manifest?: { name: string; slug: string; version: string; description: string; pluginType: string }
  preview?: { fileCount: number; totalBytes: number; zipBytes: number; sha256: string; files: string[] }
  published?: PluginPublished
  totalAvailable?: number
  returned?: number
  alreadyInstalled?: boolean
  purchaseRequired?: boolean
  id?: string
  name?: string
  price?: string
  sha256?: string
  uninstalled?: string
  restartRequired?: boolean
  cancelled?: boolean
  error?: string
  note?: string
}

type PluginInstallationRow = {
  slug: string
  id?: string
  name?: string
  version?: string
  pluginType?: string
  installedAt?: number
}

const PLUGIN_PUBLISH_DESCRIPTION = 'Preview or publish a locally-authored DSH/QBUILDER plugin directory (a folder with '
  + 'extension.json, manifest.json, plugin.json, or package.json declaring dsh.bundle) to the active store backend. '
  + 'Trigger phrases: 发布插件 / 打包插件并发布 / publish this plugin to the store.\n'
  + 'Actions:\n'
  + '- action=\'preview\': dry-run; reports the detected plugin type, slug, version, files, size and archive hash.\n'
  + '- action=\'publish\': packs and uploads the directory. The confirmation card is raised and awaited inside '
  + 'this call; report success in the past tense. DSH packages go through the host plugin manager only on install; '
  + 'publishing itself never installs the plugin.\n'
  + 'The plugin name, slug, version and type come from the package manifests — never invent them.'

const PLUGIN_MARKET_DESCRIPTION = 'Search the plugin marketplace of the active store backend, install or uninstall a '
  + 'plugin, or list installed store plugins. Trigger phrases: 搜一下插件市场 / 找插件 / 安装这个插件 / 卸载插件 '
  + '/ find a plugin / install that plugin.\n'
  + 'Actions:\n'
  + '- action=\'search\': read-only. Omit query to list all plugins. Results carry id, name, description, version, '
  + 'pluginType and installed.\n'
  + '- action=\'list_installed\': read-only. Store plugins installed on this machine for the active backend.\n'
  + '- action=\'install\': downloads and installs a plugin. DSH plugins use the host plugin manager; QBUILDER '
  + 'plugins require a QBuilder extension installer adapter. Each install is gated by an in-app confirmation card.\n'
  + '- action=\'uninstall\': removes an installed store plugin, gated by its own card.\n'
  + 'Targeting: pass the id from search, or the slug/name; ambiguous names return candidates.'

const PLUGIN_MANIFEST_BODY = {
  type: 'object',
  additionalProperties: true,
  properties: {
    name: { type: 'string' },
    slug: { type: 'string' },
    version: { type: 'string' },
    description: { type: 'string' },
    pluginType: { type: 'string' },
  },
} as const

const PLUGIN_PREVIEW_BODY = {
  type: 'object',
  additionalProperties: true,
  properties: {
    fileCount: { type: 'integer' },
    totalBytes: { type: 'integer' },
    zipBytes: { type: 'integer' },
    sha256: { type: 'string' },
    files: { type: 'array', items: { type: 'string' } },
  },
} as const

function pluginPreviewView(preview: StorePluginPreview): NonNullable<PluginResult['preview']> {
  return {
    fileCount: preview.files.length,
    totalBytes: preview.totalBytes,
    zipBytes: preview.zipBytes,
    sha256: preview.sha256,
    files: [...preview.files],
  }
}

function pluginManifestView(manifest: StorePluginPreview['manifest']): NonNullable<PluginResult['manifest']> {
  return {
    name: manifest.name,
    slug: manifest.slug,
    version: manifest.version,
    description: manifest.description,
    pluginType: manifest.pluginType,
  }
}

function pluginPublishCard(preview: StorePluginPreview, email: string | null): Bilingual {
  const kb = Math.max(1, Math.round(preview.totalBytes / 1024))
  const account = email ?? 'the linked store account / 已关联的商店账号'
  return {
    en: [
      `Publish ${preview.manifest.pluginType} plugin to the store:`,
      `  ${preview.manifest.name} → ${preview.manifest.slug} · v${preview.manifest.version}`,
      `  Account: ${account}`,
      `  Files / 文件: ${String(preview.files.length)} (${String(kb)} KB)`,
      '  Hidden files are never packaged. The upload enters the review flow of the active backend.',
    ].join('\n'),
    zh: [
      `发布 ${preview.manifest.pluginType} 插件到插件商店：`,
      `  ${preview.manifest.name} → ${preview.manifest.slug} · v${preview.manifest.version}`,
      `  账号 / Account: ${account}`,
      `  文件 / Files: ${String(preview.files.length)} (${String(kb)} KB)`,
      '  隐藏文件不会打包。上传后进入当前后端的审核流程。',
    ].join('\n'),
  }
}

function pluginInstallCard(entry: MarketEntry): Bilingual {
  const version = entry.version === '' ? '' : ` · v${entry.version}`
  const type = entry.pluginType === undefined ? '' : ` [${entry.pluginType}]`
  return {
    en: `Install plugin${type}:\n  ${entry.name}${version}\n  id: ${entry.id}\n  Installed through this host's plugin installation service.`,
    zh: `安装插件${type}：\n  ${entry.name}${version}\n  id: ${entry.id}\n  通过当前宿主的插件安装服务安装。`,
  }
}

function pluginUninstallCard(slug: string, version: string, name: string): Bilingual {
  const versioned = version === '' ? '' : ` · v${version}`
  return {
    en: `Uninstall plugin:\n  ${name} (${slug})${versioned}\n  Removes the store plugin from this host and its local cache.`,
    zh: `卸载插件：\n  ${name}（${slug}）${versioned}\n  从当前宿主移除该插件及其本地缓存。`,
  }
}

function publishPluginTool(ctx: StoreToolContext, deps: StoreToolsDeps): ToolDefinition {
  return defineTool({
    name: 'publish_plugin_to_store',
    description: PLUGIN_PUBLISH_DESCRIPTION,
    parameters: {
      action: {
        type: 'string',
        enum: ['preview', 'publish'],
        required: true,
        description: 'preview = dry-run; publish = pack and upload, gated by an in-app confirmation card.',
      },
      dir: {
        type: 'string',
        required: true,
        description: 'Absolute local directory of the plugin package.',
      },
      category: {
        type: 'string',
        description: 'Optional plugin category key (SkillHub QBUILDER defaults to other).',
      },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          action: { type: 'string', required: true },
          ok: { type: 'boolean', required: true },
          manifest: PLUGIN_MANIFEST_BODY,
          preview: PLUGIN_PREVIEW_BODY,
          published: PUBLISHED_BODY,
          cancelled: { type: 'boolean' },
          error: { type: 'string' },
          note: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    presentCall: args => ({
      card: 'generic',
      title: `plugin store · ${args.action} ${args.dir}`,
      kind: 'other',
    }),
    async execute(args, exec): Promise<PluginResult> {
      try {
        if (deps.previewPlugin === undefined || deps.publishPlugin === undefined) {
          return { action: args.action, ok: false, error: 'Plugin publishing is not available in this host.' }
        }
        const preview = await deps.previewPlugin(args.dir)
        if (args.action === 'preview') {
          return {
            action: 'preview',
            ok: true,
            manifest: pluginManifestView(preview.manifest),
            preview: pluginPreviewView(preview),
            note: 'Preview only; nothing was uploaded. Call action=\'publish\' to upload with confirmation.',
          }
        }
        const gate = await approvalGate(ctx, exec, 'publish_plugin_to_store', pluginPublishCard(preview, deps.email()))
        if (gate.kind === 'denied') return { action: 'publish', ok: false, cancelled: true, error: gate.message }
        const published = await deps.publishPlugin(args.dir, preview.sha256, args.category, exec.signal)
        return {
          action: 'publish',
          ok: true,
          manifest: pluginManifestView(preview.manifest),
          preview: pluginPreviewView(preview),
          published: { ...published },
          note: `The plugin is uploaded and waiting for review (${published.status}). `
            + 'Read the stored metadata back and confirm it with the user.',
        }
      } catch (error) {
        return { action: args.action, ok: false, error: describeError(error) }
      }
    },
  })
}

function installedPluginRows(records: readonly {
  slug: string
  id?: string
  name?: string
  version: string
  pluginType?: string
  installedAt: number
}[]): PluginInstallationRow[] {
  return records.map(record => ({
    slug: record.slug,
    ...(record.id === undefined ? {} : { id: record.id }),
    ...(record.name === undefined ? {} : { name: record.name }),
    version: record.version,
    ...(record.pluginType === undefined ? {} : { pluginType: record.pluginType }),
    installedAt: record.installedAt,
  }))
}

async function searchPluginAction(
  deps: StoreToolsDeps,
  exec: ToolRunContext,
  query: string,
  limitArg: number | undefined,
): Promise<PluginResult> {
  const limit = Math.max(1, Math.min(MAX_SEARCH_LIMIT, limitArg ?? DEFAULT_SEARCH_LIMIT))
  const entries = await pluginLibraryEntries(deps, exec.signal)
  const records = (await deps.installedPlugins?.() ?? []).filter(record => record.backend === activeBackend(deps))
  const installedKeys = new Set(records.flatMap(record => [record.slug, record.id, record.name]))
  for (const entry of entries) entry.installed = installedKeys.has(entry.slug) || installedKeys.has(entry.id) || installedKeys.has(entry.name)
  const results = searchEntries(entries, query, limit)
  return {
    action: 'search',
    ok: true,
    totalAvailable: entries.length,
    returned: results.length,
    results: results.map(entryView),
    note: results.length > 0
      ? 'Read-only plugin search. To install one, call action=\'install\' with its id — a confirmation card is raised inside that call.'
      : query.trim() !== ''
        ? `No plugin matches this wording. Call action='search' once with NO query to list all ${String(entries.length)} plugins.`
        : 'The plugin marketplace returned no plugins for this listing.',
  }
}

async function listInstalledPluginsAction(deps: StoreToolsDeps): Promise<PluginResult> {
  const records = (await deps.installedPlugins?.() ?? []).filter(record => record.backend === activeBackend(deps))
  return {
    action: 'list_installed',
    ok: true,
    installed: installedPluginRows(records),
    returned: records.length,
    note: 'Store plugins installed on this machine for the active backend.',
  }
}

async function installPluginAction(
  ctx: StoreToolContext,
  deps: StoreToolsDeps,
  exec: ToolRunContext,
  target: string,
): Promise<PluginResult> {
  if (target === '') return { action: 'install', ok: false, error: 'plugin id or name is required for action=\'install\'.' }
  if (deps.installPlugin === undefined) return { action: 'install', ok: false, error: 'Plugin installation is not available in this host.' }
  const entries = await pluginLibraryEntries(deps, exec.signal)
  const resolution = pickTarget(entries, target)
  if (resolution.status === 'ambiguous') {
    return {
      action: 'install',
      ok: false,
      error: `'${target}' matches more than one plugin: ${resolution.matches.map(entry => `${entry.name} (${entry.id})`).slice(0, 8).join(', ')}. Ask the user which one they mean and pass its id.`,
    }
  }
  if (resolution.status === 'missing') {
    return {
      action: 'install',
      ok: false,
      error: `No plugin matching '${target}' was found in the marketplace. Run action='search' first and use an id from the results.`,
    }
  }
  const entry = resolution.entry
  const records = (await deps.installedPlugins?.() ?? []).filter(record => record.backend === activeBackend(deps))
  if (records.some(record => record.slug === entry.slug || record.id === entry.id || record.name === entry.name)) {
    return {
      action: 'install',
      ok: true,
      alreadyInstalled: true,
      installed: [{ slug: entry.slug, name: entry.name, version: entry.version }],
      note: 'This plugin is already installed on this machine; nothing was downloaded.',
    }
  }
  if (entry.version === '') return { action: 'install', ok: false, error: `'${entry.name}' has no published version to install yet.` }
  const pricing = deps.capabilities?.().pricing ?? true
  if (pricing && entry.pricingTier === 'PRO_INDIVIDUAL' && !entry.purchased) {
    return { action: 'install', ...purchaseRequired(entry) }
  }
  const gate = await approvalGate(ctx, exec, 'plugin_market', pluginInstallCard(entry))
  if (gate.kind === 'denied') return { action: 'install', ok: false, cancelled: true, error: gate.message }
  try {
    const result = await deps.installPlugin(entry.id, entry.version, exec.signal)
    return {
      action: 'install',
      ok: true,
      installed: [{
        slug: result.installed,
        skillId: entry.id,
        name: entry.name,
        version: result.version,
        ...(entry.pluginType === undefined ? {} : { pluginType: entry.pluginType }),
      }],
      sha256: result.sha256,
      restartRequired: result.restartRequired,
      note: result.restartRequired
        ? 'The plugin is installed and takes effect after the next host restart.'
        : 'The plugin is installed on this machine. Restart or reload the host if its UI does not appear immediately.',
    }
  } catch (error) {
    if (error instanceof SaasError && error.code === 'skill_not_purchased') {
      return { action: 'install', ...purchaseRequired(entry) }
    }
    throw error
  }
}

async function uninstallPluginAction(
  ctx: StoreToolContext,
  deps: StoreToolsDeps,
  exec: ToolRunContext,
  target: string,
): Promise<PluginResult> {
  if (target === '') return { action: 'uninstall', ok: false, error: 'plugin slug or id is required for action=\'uninstall\'.' }
  if (deps.uninstallPlugin === undefined) return { action: 'uninstall', ok: false, error: 'Plugin uninstall is not available in this host.' }
  const records = (await deps.installedPlugins?.() ?? []).filter(record => record.backend === activeBackend(deps))
  if (records.length === 0) {
    return { action: 'uninstall', ok: false, error: 'No store plugins are installed on this machine for the active backend.' }
  }
  const resolution = pickTarget(records.map(record => ({ id: record.id, slug: record.slug, name: record.name })), target)
  if (resolution.status === 'ambiguous') {
    return {
      action: 'uninstall',
      ok: false,
      error: `'${target}' matches more than one installed plugin: ${resolution.matches.map(entry => entry.slug).join(', ')}. Pass the exact slug.`,
    }
  }
  if (resolution.status === 'missing') {
    return { action: 'uninstall', ok: false, error: `'${target}' is not an installed store plugin.` }
  }
  const record = records.find(item => item.slug === resolution.entry.slug)
  if (record === undefined) return { action: 'uninstall', ok: false, error: 'Internal: resolved plugin record missing.' }
  const gate = await approvalGate(ctx, exec, 'plugin_market', pluginUninstallCard(record.slug, record.version, record.name))
  if (gate.kind === 'denied') return { action: 'uninstall', ok: false, cancelled: true, error: gate.message }
  await deps.uninstallPlugin(record.slug)
  return { action: 'uninstall', ok: true, uninstalled: record.slug, note: 'The plugin was removed from this host.' }
}

function pluginMarketTool(ctx: StoreToolContext, deps: StoreToolsDeps): ToolDefinition {
  return defineTool({
    name: 'plugin_market',
    description: PLUGIN_MARKET_DESCRIPTION,
    parameters: {
      action: {
        type: 'string',
        enum: ['search', 'list_installed', 'install', 'uninstall'],
        required: true,
        description: 'search / list_installed = read-only; install / uninstall change this host, each gated by its own card.',
      },
      query: { type: 'string', description: 'action=\'search\' only: what the user needs; omit to list all plugins.' },
      plugin: { type: 'string', description: 'action=\'install\' / \'uninstall\': store id, slug or name.' },
      limit: { type: 'integer', description: `action='search' only: result limit (default ${String(DEFAULT_SEARCH_LIMIT)}, max ${String(MAX_SEARCH_LIMIT)}).` },
    },
    output: {
      schema: {
        type: 'object',
        additionalProperties: true,
        properties: {
          action: { type: 'string', required: true },
          ok: { type: 'boolean', required: true },
          results: { type: 'array', items: RESULT_LINE },
          installed: { type: 'array', items: INSTALLED_LINE },
          totalAvailable: { type: 'integer' },
          returned: { type: 'integer' },
          alreadyInstalled: { type: 'boolean' },
          purchaseRequired: { type: 'boolean' },
          cancelled: { type: 'boolean' },
          restartRequired: { type: 'boolean' },
          error: { type: 'string' },
          note: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    presentCall: args => ({
      card: 'generic',
      title: `plugin market · ${args.action}${args.plugin !== undefined ? ` ${args.plugin}` : ''}`,
      kind: args.action === 'search' ? 'search' : 'other',
    }),
    async execute(args, exec): Promise<PluginResult> {
      try {
        if (args.action === 'search') return await searchPluginAction(deps, exec, args.query ?? '', args.limit)
        if (args.action === 'list_installed') return await listInstalledPluginsAction(deps)
        if (args.action === 'install') return await installPluginAction(ctx, deps, exec, args.plugin ?? '')
        return await uninstallPluginAction(ctx, deps, exec, args.plugin ?? '')
      } catch (error) {
        return { action: args.action, ok: false, error: describeError(error) }
      }
    },
  })
}

/**
 * Register both chat tools into the host tool registry. Effect-owned: the
 * returned disposer unregisters both.
 * @param ctx - plugin context (tool registry, skill discovery, approval seam).
 * @param deps - store internals shared with the HTTP routes.
 * @returns the composite disposer.
 */
export function registerStoreTools(ctx: StoreToolContext, deps: StoreToolsDeps): () => void {
  const disposers = [
    ctx.tools.register(publishTool(ctx, deps)),
    ctx.tools.register(marketTool(ctx, deps)),
  ]
  if (deps.previewPlugin !== undefined && deps.publishPlugin !== undefined) {
    disposers.push(ctx.tools.register(publishPluginTool(ctx, deps)))
  }
  if (deps.installPlugin !== undefined && deps.uninstallPlugin !== undefined && deps.installedPlugins !== undefined) {
    disposers.push(ctx.tools.register(pluginMarketTool(ctx, deps)))
  }
  return () => {
    for (const dispose of disposers) dispose()
  }
}
