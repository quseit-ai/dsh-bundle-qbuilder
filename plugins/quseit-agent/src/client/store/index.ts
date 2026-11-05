import type { Context as ClientContext } from '@deepseek-ai/cordis'
import * as brand from './brand/index.ts'
import * as settings from './settings/index.ts'

/**
 * The quseit-skill-store browser half: brand occupants plus the store
 * settings section, mounted as child fibers so the enablement glue can mount
 * and dispose the whole component as one unit.
 * @param ctx - browser plugin context.
 */
export const inject = ['slots', 'locale']

export const name = 'quseit-skill-store-ui'

export function apply(ctx: ClientContext): void {
  ctx.plugin(brand)
  ctx.plugin(settings)
}
