/**
 * Human command surface of AgentSpace: `/quseit-skill-publish-to-space`.
 *
 * Same reasoning as the store command: a command runs outside any turn, so the
 * tool's approval card is unavailable. A bare name previews and `--yes`
 * performs the push; the tool path keeps its approval gate.
 */

import {
  listLocalSkills,
  type LocalSkillCatalog,
} from '../skill-pack/index.ts'
import { pushAgentSpaceAction, type AgentSpaceToolsDeps, type PushResult } from './actions.ts'

/** Command name without the leading slash. */
const SPACE_COMMAND = 'quseit-skill-publish-to-space'

/** The human-command shape this surface needs; declared structurally for tests. */
interface CommandInvocation {
  readonly agent: object
  readonly rawInput: string
  readonly signal: AbortSignal
}

/** Expected command outcome rendered directly by the dispatching UI. */
type CommandResult =
  | { readonly kind: 'success'; readonly text?: string }
  | { readonly kind: 'error'; readonly text: string }

/** The command registry slice this plugin registers into. */
export interface AgentSpaceCommandContext extends LocalSkillCatalog {
  readonly commands: {
    register(definition: {
      readonly name: string
      readonly description: string
      readonly input: { readonly hint: string }
      readonly handler: (invocation: CommandInvocation) => CommandResult | Promise<CommandResult>
    }): () => void
  }
}

/** One parsed space command line. */
interface SpaceArgs {
  skill?: string
  slug?: string
  version?: string
  yes: boolean
  error?: string
}

const SPACE_HINT = '[<skill>] [--slug=<slug>] [--version=<version>] [--yes]'

/**
 * Parse the free-form text after the command name. Flags may appear before or
 * after the skill; only one skill name is accepted.
 * @param raw - exact text following the command name, separator space included.
 * @returns the parsed request, or `error` naming the first problem.
 */
function parseSpaceArgs(raw: string): SpaceArgs {
  const args: SpaceArgs = { yes: false }
  for (const token of raw.trim().split(/\s+/u).filter(token => token !== '')) {
    if (token === '--yes') { args.yes = true; continue }
    if (token.startsWith('--slug=')) {
      args.slug = token.slice('--slug='.length)
      if (args.slug === '') return { ...args, error: '--slug 需要一个值：--slug=<slug>。' }
      continue
    }
    if (token.startsWith('--version=')) {
      args.version = token.slice('--version='.length)
      if (args.version === '') return { ...args, error: '--version 需要一个值：--version=<version>。' }
      continue
    }
    if (token.startsWith('--')) {
      return { ...args, error: `未知选项 "${token}"。可用：${SPACE_HINT}` }
    }
    if (args.skill !== undefined) {
      return { ...args, error: '一次只能推送一个技能。' }
    }
    args.skill = token
  }
  return args
}

/** Render the pushable-skills listing for a bare invocation. */
function renderCatalog(skills: readonly { readonly name: string; readonly slug: string }[]): CommandResult {
  if (skills.length === 0) {
    return { kind: 'error', text: '本机没有可推送的本地技能。请先在项目或用户技能目录中创建 SKILL.md。' }
  }
  return {
    kind: 'success',
    text: [
      '本机可推送到智空间的技能：',
      ...skills.map(skill => `  ${skill.name} (${skill.slug})`),
      '推送前先预演：/quseit-skill-publish-to-space <skill>',
    ].join('\n'),
  }
}

/** Render one action's result as the command card text. */
function renderResult(result: PushResult): CommandResult {
  if (!result.ok) {
    return { kind: 'error', text: `推送失败：${result.error ?? '未知错误'}` }
  }
  const head = result.skill === undefined
    ? ''
    : `  ${result.skill.name} → ${result.skill.slug} · v${result.skill.version}`
  if (result.preview !== undefined) {
    return {
      kind: 'success',
      text: [
        '预演（未推送）：',
        head,
        `  文件 ${String(result.preview.fileCount)} 个 · ${String(result.preview.totalBytes)} 字节`
          + `（压缩后 ${String(result.preview.zipBytes)}）· sha256 ${result.preview.sha256}`,
        '确认无误后，在命令后追加 --yes 推送。',
      ].filter(line => line !== '').join('\n'),
    }
  }
  return {
    kind: 'success',
    text: [
      `已推送到智空间（状态：${result.pushed?.status ?? 'pushed'}）：`,
      head,
      '  只进入你自己的私有技能库，不会进入机构技能商店，也不需要审核。',
    ].filter(line => line !== '').join('\n'),
  }
}

/**
 * Register `/quseit-skill-publish-to-space` into the host command registry.
 * @param ctx - command registry plus skill discovery services.
 * @param deps - push internals shared with the HTTP routes and tools.
 * @returns the disposer removing the command.
 */
export function registerAgentSpaceCommands(
  ctx: AgentSpaceCommandContext,
  deps: AgentSpaceToolsDeps,
): () => void {
  return ctx.commands.register({
    name: SPACE_COMMAND,
    description: '推送本地技能到你的智空间私有技能库（不进入机构商店，无需审核）',
    input: { hint: SPACE_HINT },
    async handler({ agent, rawInput, signal }) {
      const args = parseSpaceArgs(rawInput)
      if (args.error !== undefined) return { kind: 'error', text: args.error }
      const exec = { agent, signal }
      if (args.skill === undefined) {
        return renderCatalog(await listLocalSkills(ctx, exec))
      }
      const overrides = {
        ...args.slug === undefined ? {} : { slug: args.slug },
        ...args.version === undefined ? {} : { version: args.version },
      }
      // `--yes` is the human consent; without it the line only previews.
      const result = await pushAgentSpaceAction(ctx, deps, {
        action: args.yes ? 'push' : 'preview',
        skill: args.skill,
        ...overrides,
      }, exec)
      return renderResult(result)
    },
  })
}
