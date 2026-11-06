import type { Context } from '@deepseek-ai/cordis'
// Side-effect type import: declaration-merges `ctx.skills`.
import type {} from '@deepseek-ai/dsh-skill'
import z from '@deepseek-ai/schemastery'
import { loadVendoredMetaSkill, registerVendoredMetaSkill } from './shared/meta-skill.ts'

/**
 * Carrier row entry: the row that names the package exactly. Its main job is to
 * keep an exact-name Loader entry active so client-modules contributes this
 * package's single browser bundle; the component rows (./store, ./studio
 * subpath entries) carry the other host halves.
 *
 * It also registers the bundled yao-meta-skill with the host skill registry at
 * the standard bundled precedence (below a store installation), so agents can
 * invoke the skill regardless of which component rows the deployment switches
 * on — while a user's own store installation still wins the name. The studio
 * row reads the same packaged copy directly for its prompt.
 */
export interface Config {}

export const Config: z<Config> = z.object({})

export const name = 'quseit-agent'

export const inject = ['skills']

export function apply(ctx: Context): void {
  const metaSkill = loadVendoredMetaSkill()
  if (metaSkill === undefined) return
  ctx.effect(
    () => registerVendoredMetaSkill(ctx, metaSkill),
    'quseit-agent: bundled yao-meta-skill',
  )
}
