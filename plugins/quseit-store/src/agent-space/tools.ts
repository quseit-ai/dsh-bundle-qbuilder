/**
 * Chat surface of AgentSpace: the `publish_skill_to_agentspace` tool, the
 * personal-library counterpart of the skill store's `publish_skill_to_store`.
 * It shares the HTTP route's push pipeline (`pushLocalSkill`) and resolves the
 * local catalog through the same scoped discovery, so a skill the conversation
 * can see is a skill that can be pushed.
 *
 * Pushing changes the user's private library, so it is gated in CODE through
 * the harness approval seam: `'allowed-once'` is the only grant; rejection,
 * cancellation, a missing service, or an agent-less call all fail closed with a
 * pointer to the AgentSpace page. The platform token never enters the model
 * context — results carry outcomes only.
 */

import type {} from '@deepseek-ai/dsh-skill'
import { defineTool, type ToolDefinition, type ToolRunContext } from '@deepseek-ai/dsh-tools'
import {
  pushAgentSpaceAction,
  type AgentSpaceToolsDeps,
  type PushResult,
} from './actions.ts'
import type { LocalPreview } from './push.ts'

export type { AgentSpaceToolsDeps, PushResult } from './actions.ts'

/**
 * The context seams the tool touches, declared structurally so the unit tests
 * can drive the handler without a Cordis application.
 */
export interface AgentSpaceToolContext {
  readonly tools: { register(definition: ToolDefinition): () => void }
  readonly skills: {
    list(options?: {
      readonly cwd?: string
      readonly signal?: AbortSignal
      /** Viewing scope: omitted reads the root layer alone. */
      readonly scope?: object
    }): Promise<readonly { readonly name: string; readonly path?: string; readonly provider?: string; readonly source?: string }[]>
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

const PANEL_POINTER = 'Ask the user to use the AgentSpace page (智空间) instead.'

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
  ctx: AgentSpaceToolContext,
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
    ctx.logger.warn(`dshx-agent-space: approval gate failed: ${String(error)}`)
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
        message: 'The user did not confirm (rejected, or the approval policy is "never"); nothing was pushed. '
          + PANEL_POINTER,
      }
    case 'cancelled':
      return { kind: 'denied', message: 'The confirmation was cancelled; nothing was pushed.' }
    default:
      return {
        kind: 'denied',
        message: `No approval answerer was available, so the request failed closed; nothing was pushed. ${PANEL_POINTER}`,
      }
  }
}

// ── shared helpers ─────────────────────────────────────────────────────────

function pushCard(preview: LocalPreview): Bilingual {
  const kb = Math.max(1, Math.round(preview.totalBytes / 1024))
  const head = `${preview.manifest.name} → ${preview.manifest.slug} · v${preview.manifest.version}`
  const files = `Files / 文件: ${String(preview.files.length)} (${String(kb)} KB)`
  return {
    en: [
      'Push skill to your AgentSpace (智空间) private library:',
      `  ${head}`,
      `  ${files}`,
      '  Hidden files are never packaged. The skill is available to your own AgentSpace account only;',
      '  it does NOT enter the organization skill store or its review queue.',
    ].join('\n'),
    zh: [
      '推送技能到你的智空间（AgentSpace）私有技能库：',
      `  ${head}`,
      `  ${files}`,
      '  隐藏文件不会打包。该技能只供你自己的智空间账号使用，',
      '  不会进入机构技能商店，也不需要审核。',
    ].join('\n'),
  }
}

// ── publish_skill_to_agentspace ────────────────────────────────────────────

const PUSH_DESCRIPTION = 'Push a locally-authored skill into the user\'s OWN AgentSpace (智空间) private library — '
  + 'the personal skill space tied to their platform account — NOT the organization skill store. '
  + 'Trigger phrases: 发布到智空间 / 推送到智空间 / 放到我的智空间 / publish this skill to my AgentSpace.\n'
  + 'DESTINATION: this tool is the PRIVATE library only. For the shared organization marketplace '
  + '(技能商店 / 技能市场, with review), use publish_skill_to_store instead. A bare 发布 / 上传 naming no '
  + 'destination: ask \'到机构技能商店还是你的智空间？\' BEFORE calling anything.\n'
  + 'Actions:\n'
  + '- action=\'preview\': dry-run. Packs the skill locally and returns the effective slug/version, file count, '
  + 'size, and archive hash. Use it to discuss metadata with the user or diagnose failures.\n'
  + '- action=\'push\': uploads into the caller\'s private AgentSpace library. The confirmation card is raised '
  + 'and AWAITED INSIDE this call — by the time you see a result the user has already clicked, and the push '
  + 'either completed (ok=true) or was not approved. Do NOT collect a textual confirmation yourself; call it '
  + 'when the user asks. TENSE: when you speak, the card is already behind you — never say a card \'will\' '
  + 'appear; report success in the past tense.\n'
  + 'Metadata: pass slug (a short kebab-case English identifier) when the skill\'s name cannot produce one; the '
  + 'platform requires an ASCII slug. Never invent metadata — the archive ships the skill\'s own SKILL.md.\n'
  + 'Only locally-authored skills are eligible; skills installed from the store are rejected. The push lands in '
  + 'the user\'s private library immediately — it is not sent for review. After ok=true, read the stored '
  + 'metadata back from the result and confirm it with the user; if they want changes, edit the local SKILL.md '
  + 'and call action=\'push\' again (the same version is overwritten; bumping version creates a new one).\n'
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

const PUSHED_BODY = {
  type: 'object',
  additionalProperties: true,
  properties: {
    slug: { type: 'string' },
    version: { type: 'string' },
    status: { type: 'string' },
  },
} as const

/**
 * Build the AgentSpace publish tool over the shared push pipeline.
 * @param ctx - plugin context (tool registry, skill discovery, approval seam).
 * @param deps - push internals shared with the HTTP routes.
 */
function publishTool(ctx: AgentSpaceToolContext, deps: AgentSpaceToolsDeps): ToolDefinition {
  return defineTool({
    name: 'publish_skill_to_agentspace',
    description: PUSH_DESCRIPTION,
    parameters: {
      action: {
        type: 'string',
        enum: ['preview', 'push'],
        required: true,
        description: 'preview = dry-run; push = upload into the private AgentSpace library, gated by an '
          + 'in-app confirmation card.',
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
          pushed: PUSHED_BODY,
          cancelled: { type: 'boolean' },
          error: { type: 'string' },
          note: { type: 'string' },
        },
      },
      render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
    },
    presentCall: args => ({
      card: 'generic',
      title: `agentspace · ${args.action} ${args.skill_name}`,
      kind: 'other',
    }),
    async execute(args, exec): Promise<PushResult> {
      // The tool keeps the approval gate: the model can be wrong about what
      // the user asked for, while a typed command line is the user's own.
      const confirm = async (preview: LocalPreview) => {
        const gate = await approvalGate(ctx, exec, 'publish_skill_to_agentspace', pushCard(preview))
        return gate.kind === 'allowed' ? { allowed: true as const } : { allowed: false as const, message: gate.message }
      }
      return pushAgentSpaceAction(ctx, deps, {
        action: args.action,
        skill: args.skill_name,
        ...args.slug === undefined ? {} : { slug: args.slug },
        ...args.version === undefined ? {} : { version: args.version },
        confirm,
      }, exec)
    },
  })
}

/**
 * Register the AgentSpace chat tool into the host tool registry. Effect-owned:
 * the returned disposer unregisters it.
 * @param ctx - plugin context (tool registry, skill discovery, approval seam).
 * @param deps - push internals shared with the HTTP routes.
 * @returns the disposer.
 */
export function registerAgentSpaceTools(ctx: AgentSpaceToolContext, deps: AgentSpaceToolsDeps): () => void {
  return ctx.tools.register(publishTool(ctx, deps))
}
