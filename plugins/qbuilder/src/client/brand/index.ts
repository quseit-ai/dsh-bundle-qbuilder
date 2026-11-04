import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import { BrandMark, BrandName } from './Brand.tsx'

export const inject = ['slots']

/**
 * Occupy the sidebar brand slots with the deployed site brand, shadowing any
 * shipped occupant (including the official artwork) at priority -10; the
 * slots system renders the lowest live priority.
 * @param ctx - browser plugin context with the slot registry available.
 */
export function apply(ctx: ClientContext): void {
  ctx.slots.inject('sidebar.brand.mark', () =>
    ctx.slots.inject('sidebar.brand.name', function* () {
      yield ctx.slots.register({ name: 'sidebar.brand.mark', priority: -10 }, BrandMark)
      yield ctx.slots.register({ name: 'sidebar.brand.name', priority: -10 }, BrandName)
    }))
}
