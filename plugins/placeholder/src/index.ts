import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

/**
 * Stacking probe and live template for new plugins: the row carries no
 * config, so the schema exists only for shape parity with qbuilder's entry.
 */
export interface Config {}

export const Config: z<Config> = z.object({})

export const name = 'dshx-placeholder'

/**
 * Mount the probe: one line proves the second bundle row reached a plugin in
 * a real host boot.
 *
 * Printed straight to stdout on purpose: cordis's logger only buffers until
 * an exporter is registered, and a bare profile has none, so `ctx.logger`
 * would make the probe silent. Real plugins log through `ctx.logger`.
 * @param ctx - Host plugin context.
 */
export function apply(ctx: Context): void {
  console.log('dshx-placeholder mounted')
}
