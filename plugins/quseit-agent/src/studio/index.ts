import type { Context } from '@deepseek-ai/cordis'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import z from '@deepseek-ai/schemastery'

/**
 * The quseit-skill-studio component: guided skill compilation. Routes and the
 * browser half are wired in later tasks; this task only fixes the row's config
 * surface and the services the component requires.
 */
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
export const inject = ['webServer', 'connection', 'llm', 'logger']

export function apply(_ctx: Context, _config: Config): void {}
