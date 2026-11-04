import type { Context as ClientContext } from '@deepseek-ai/cordis'
import { apply as applyBrand } from './brand/index.ts'
import { apply as applyStore } from './store/index.ts'

/** Union of the two halves: the brand needs slots, the store also needs locale. */
export const inject = ['slots', 'locale']

/**
 * Occupy the sidebar brand slots and register the store settings section from
 * one browser bundle.
 * @param ctx - browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  applyBrand(ctx)
  applyStore(ctx)
}
