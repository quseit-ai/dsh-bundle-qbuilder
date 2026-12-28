import type { Context as ClientContext } from '@deepseek-ai/cordis'
import * as settings from './settings/index.ts'

/**
 * The quseit-skill-store browser half: the store settings section, mounted as
 * a child fiber so the enablement glue can mount and dispose the whole
 * component as one unit. The DSH sidebar logo and title are left to DSH.
 * @param ctx - browser plugin context.
 */
export const inject = ['slots', 'locale']

export const name = 'quseit-skill-store-ui'

export function apply(ctx: ClientContext): void {
  ctx.plugin(settings)
}
