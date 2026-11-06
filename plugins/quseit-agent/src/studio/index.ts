import type { IncomingMessage, ServerResponse } from 'node:http'
import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-connection'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import type {} from '@deepseek-ai/dsh-host-webserver'
// Side-effect type import: declaration-merges `ctx.emit` for the catalog refresh.
import type {} from '@deepseek-ai/dsh-plugin-manager/types'
import z from '@deepseek-ai/schemastery'
import { buildMetaSkillGuidance, loadVendoredMetaSkill } from '../shared/meta-skill.ts'
import { buildGenerationSystemPrompt } from '../shared/prompts.ts'
import { handleChat } from './chat.ts'
import { handleCompile } from './compile.ts'
import { failResponse } from './http.ts'
import { ctxLlmPort, resolveDefaultRoute } from './model.ts'

export interface Config {
  /** Directory receiving `<slug>/SKILL.md` bundles; the watched user skill root by default. */
  skillsDir: string
  /** Maximum JSON request body for studio routes. */
  maxBodyBytes: number
  /** End-to-end deadline for one model call. */
  timeoutMs: number
  /** Maximum generated SKILL.md size. */
  maxSkillFileBytes: number
}

export const Config: z<Config> = z.object({
  skillsDir: z.string().default(dshHomePath('skills')),
  maxBodyBytes: z.natural().min(1).default(64 * 1024),
  timeoutMs: z.natural().min(1).default(120_000),
  maxSkillFileBytes: z.natural().min(1).default(256 * 1024),
})

export const name = 'quseit-skill-studio'
// `logger` is a built-in context property, not a provided service: listing it
// here would leave the fiber waiting for a service nothing ever registers.
export const inject = ['webServer', 'connection', 'llm']

const PREFIX = '/api/skill-studio'

/**
 * Mount the studio's two exact routes. The component row is the on/off switch:
 * while it is disabled these routes are not registered at all.
 */
export function apply(ctx: Context, config: Config): void {
  const port = ctxLlmPort(ctx)
  // The packaged skill is read once: the compile call cannot open reference
  // files, so every guideline it should honour must already be in the prompt.
  const metaSkill = loadVendoredMetaSkill()
  const systemPrompt = buildGenerationSystemPrompt(
    metaSkill === undefined ? undefined : buildMetaSkillGuidance(metaSkill),
  )

  function route(
    path: '/chat' | '/compile',
    run: (req: IncomingMessage, res: ServerResponse) => Promise<void>,
  ): void {
    ctx.effect(() => ctx.webServer.register({
      kind: 'exact',
      path: `${PREFIX}${path}`,
      handler: async (req, res) => {
        const admission = ctx.connection.admit(req)
        if ('rejection' in admission) {
          res.writeHead(admission.rejection, { 'cache-control': 'no-store' })
          res.end(admission.rejection === 401 ? 'unauthorized' : 'forbidden')
          return
        }
        if (req.method !== 'POST') {
          res.writeHead(405, { allow: 'POST, HEAD', 'cache-control': 'no-store' })
          res.end()
          return
        }
        try {
          await run(req, res)
        } catch (error) {
          failResponse(res, error)
        }
      },
    }), `quseit-skill-studio: POST ${PREFIX}${path}`)
  }

  route('/chat', (req, res) => handleChat(req, res, {
    port,
    route: () => resolveDefaultRoute(ctx),
    maxBodyBytes: config.maxBodyBytes,
    timeoutMs: config.timeoutMs,
    logger: ctx.logger,
  }))
  route('/compile', (req, res) => handleCompile(req, res, {
    port,
    route: () => resolveDefaultRoute(ctx),
    skillsDir: config.skillsDir,
    maxBodyBytes: config.maxBodyBytes,
    maxSkillFileBytes: config.maxSkillFileBytes,
    timeoutMs: config.timeoutMs,
    systemPrompt,
    // The browser skill catalog refreshes on this event; its reason union is
    // closed ('plugin' | 'bundle' | 'install' | 'remove') and a compiled skill
    // is an install from the catalog's point of view.
    announce: () => { ctx.emit('plugin-manager/changed', { reason: 'install' }) },
    logger: ctx.logger,
  }))
}
