import type { Context as ClientContext } from '@deepseek-ai/cordis'
import * as storeClient from './store/index.ts'

/**
 * Interim entry: mounts the store component unconditionally. Task 4 replaces
 * this with the enablement glue that follows the plugin-manager rows.
 * @param ctx - browser plugin context.
 */
export const inject = ['slots', 'locale']

export function apply(ctx: ClientContext): void {
  ctx.plugin(storeClient)
}
