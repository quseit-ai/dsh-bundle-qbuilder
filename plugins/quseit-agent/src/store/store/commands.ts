/**
 * Human command surface of the skill store: `/quseit-skill-publish-to-hub`.
 *
 * A command runs directly against the agent without a model message, and
 * outside any turn — so it cannot reuse the tool's approval card
 * (`approval.request()` requires an open turn and fails closed otherwise).
 * Consent is the human gesture instead: a bare name previews, and the same
 * line with `--yes` performs the upload. The tool path keeps its approval gate.
 */

import {
  listLocalSkills,
  type LocalSkillCatalog,
} from '../skill-pack/index.ts'
import {
  publishStoreAction,
  type PublishResult,
  type StorePluginPreview,
  type StorePublishResult,
  type StoreToolsDeps,
} from './actions.ts'

/** Command name without the leading slash. */
const HUB_COMMAND = 'quseit-skill-publish-to-hub'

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
export interface StoreCommandContext extends LocalSkillCatalog {
  readonly commands: {
    register(definition: {
      readonly name: string
      readonly description: string
      readonly input: { readonly hint: string }
      readonly handler: (invocation: CommandInvocation) => CommandResult | Promise<CommandResult>
    }): () => void
  }
}

/** One parsed hub command line. */
interface HubArgs {
  skill?: string
  slug?: string
  version?: string
  submitReview: boolean
  yes: boolean
  error?: string
}

const HUB_HINT = '[<skill>] [--slug=<slug>] [--version=<version>] [--submit-review] [--yes]'

/**
 * Parse the free-form text after the command name. Flags may appear before or
 * after the skill; only one skill name is accepted.
 * @param raw - exact text following the command name, separator space included.
 * @returns the parsed request, or `error` naming the first problem.
 */
function parseHubArgs(raw: string): HubArgs {
  const args: HubArgs = { submitReview: false, yes: false }
  for (const token of raw.trim().split(/\s+/u).filter(token => token !== '')) {
    if (token === '--yes') { args.yes = true; continue }
    if (token === '--submit-review') { args.submitReview = true; continue }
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
      return { ...args, error: `未知选项 "${token}"。可用：${HUB_HINT}` }
    }
    if (args.skill !== undefined) {
      return { ...args, error: '一次只能发布一个技能。' }
    }
    args.skill = token
  }
  return args
}

/** Render the publishable-skills listing for a bare invocation. */
function renderCatalog(skills: readonly { readonly name: string; readonly slug: string }[]): CommandResult {
  if (skills.length === 0) {
    return { kind: 'error', text: '本机没有可发布的本地技能。请先在项目或用户技能目录中创建 SKILL.md。' }
  }
  return {
    kind: 'success',
    text: [
      '本机可发布的技能：',
      ...skills.map(skill => `  ${skill.name} (${skill.slug})`),
      '发布前先预演：/quseit-skill-publish-to-hub <skill>',
    ].join('\n'),
  }
}

/** Render one action's result as the command card text. */
function renderResult(result: PublishResult, committed: boolean): CommandResult {
  if (!result.ok) {
    return { kind: 'error', text: `发布失败：${result.error ?? '未知错误'}` }
  }
  const head = result.skill === undefined
    ? ''
    : `  ${result.skill.name} → ${result.skill.slug} · v${result.skill.version}`
  if (result.preview !== undefined) {
    return {
      kind: 'success',
      text: [
        '预演（未上传）：',
        head,
        `  文件 ${String(result.preview.fileCount)} 个 · ${String(result.preview.totalBytes)} 字节`
          + `（压缩后 ${String(result.preview.zipBytes)}）· sha256 ${result.preview.sha256}`,
        committed ? '' : '确认无误后，在命令后追加 --yes 上传。',
      ].filter(line => line !== '').join('\n'),
    }
  }
  const status = result.published?.status ?? ''
  return {
    kind: 'success',
    text: [
      status === 'IN_REVIEW' && result.action === 'submit_review'
        ? '已提交审核（IN_REVIEW）：'
        : '已上传到技能商店（等待审核）：',
      head,
      result.published === undefined ? '' : `  状态：${status} · sha256 ${result.published.sha256}`,
      '审核通过后其他成员才能安装。',
    ].filter(line => line !== '').join('\n'),
  }
}

// ── /quseit-plugin-publish-to-hub ──────────────────────────────────────────

const PLUGIN_HUB_COMMAND = 'quseit-plugin-publish-to-hub'
const PLUGIN_HUB_HINT = '<dir> [--category=<key>] [--yes]'

interface PluginHubArgs {
  dir?: string
  category?: string
  yes: boolean
  error?: string
}

function parsePluginHubArgs(raw: string): PluginHubArgs {
  const args: PluginHubArgs = { yes: false }
  for (const token of raw.trim().split(/\s+/u).filter(token => token !== '')) {
    if (token === '--yes') { args.yes = true; continue }
    if (token.startsWith('--category=')) {
      const value = token.slice('--category='.length)
      if (value === '') return { ...args, error: '--category 需要一个值：--category=<key>。' }
      args.category = value
      continue
    }
    if (token.startsWith('--')) {
      return { ...args, error: `未知选项 "${token}"。可用：${PLUGIN_HUB_HINT}` }
    }
    if (args.dir !== undefined) return { ...args, error: '一次只能发布一个插件目录。' }
    args.dir = token
  }
  return args
}

function renderPluginPublishResult(
  action: 'preview' | 'publish',
  preview: StorePluginPreview,
  published: StorePublishResult | undefined,
  committed: boolean,
): CommandResult {
  const head = `  ${preview.manifest.name} → ${preview.manifest.slug} · v${preview.manifest.version} [${preview.manifest.pluginType}]`
  if (!committed || published === undefined) {
    return {
      kind: 'success',
      text: [
        '插件发布预演（未上传）：',
        head,
        `  文件 ${String(preview.files.length)} 个 · ${String(preview.totalBytes)} 字节`
          + `（压缩后 ${String(preview.zipBytes)}）· sha256 ${preview.sha256}`,
        '确认无误后，在命令后追加 --yes 上传。',
      ].join('\n'),
    }
  }
  return {
    kind: 'success',
    text: [
      '已上传插件到插件商店（等待审核）：',
      head,
      `  状态：${published.status} · sha256 ${published.sha256}`,
      '审核通过后其他成员才能安装。',
    ].join('\n'),
  }
}

/**
 * Register `/quseit-skill-publish-to-hub` into the host command registry.
 * @param ctx - command registry plus skill discovery services.
 * @param deps - store internals shared with the HTTP routes and tools.
 * @returns the disposer removing the command.
 */
export function registerStoreCommands(ctx: StoreCommandContext, deps: StoreToolsDeps): () => void {
  const disposers = [ctx.commands.register({
    name: HUB_COMMAND,
    description: '发布本地技能到机构技能商店（上传后进入审核队列）',
    input: { hint: HUB_HINT },
    async handler({ agent, rawInput, signal }) {
      const args = parseHubArgs(rawInput)
      if (args.error !== undefined) return { kind: 'error', text: args.error }
      const exec = { agent, signal }
      if (args.skill === undefined) {
        return renderCatalog(await listLocalSkills(ctx, exec))
      }
      const overrides = {
        ...args.slug === undefined ? {} : { slug: args.slug },
        ...args.version === undefined ? {} : { version: args.version },
      }
      if (args.submitReview) {
        if (!args.yes) {
          return { kind: 'error', text: '提交审核会改变线上状态：请在命令后追加 --yes 确认。' }
        }
        const result = await publishStoreAction(
          ctx, deps, { action: 'submit_review', skill: args.skill, ...overrides }, exec,
        )
        return renderResult(result, true)
      }
      if (!args.yes) {
        const result = await publishStoreAction(
          ctx, deps, { action: 'preview', skill: args.skill, ...overrides }, exec,
        )
        return renderResult(result, false)
      }
      const result = await publishStoreAction(
        ctx, deps, { action: 'publish', skill: args.skill, ...overrides }, exec,
      )
      return renderResult(result, true)
    },
  })]
  if (deps.previewPlugin !== undefined && deps.publishPlugin !== undefined) {
    disposers.push(ctx.commands.register({
      name: PLUGIN_HUB_COMMAND,
      description: '打包并发布本地插件到插件商店（DSH / QBUILDER；上传后进入审核队列）',
      input: { hint: PLUGIN_HUB_HINT },
      async handler({ rawInput, signal }) {
        const args = parsePluginHubArgs(rawInput)
        if (args.error !== undefined) return { kind: 'error', text: args.error }
        if (args.dir === undefined) {
          return { kind: 'error', text: `用法：/${PLUGIN_HUB_COMMAND} ${PLUGIN_HUB_HINT}` }
        }
        try {
          const preview = await deps.previewPlugin!(args.dir)
          if (!args.yes) return renderPluginPublishResult('preview', preview, undefined, false)
          const published = await deps.publishPlugin!(args.dir, preview.sha256, args.category, signal)
          return renderPluginPublishResult('publish', preview, published, true)
        } catch (error) {
          return { kind: 'error', text: `插件发布失败：${error instanceof Error && error.message !== '' ? error.message : '未知错误'}` }
        }
      },
    }))
  }
  return () => {
    for (const dispose of disposers) dispose()
  }
}
