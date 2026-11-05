import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

/**
 * Carrier row entry: the row that names the package exactly. It mounts no
 * host behavior — its only job is to keep an exact-name Loader entry active
 * so client-modules contributes this package's single browser bundle. The
 * component rows (./store, ./studio subpath entries) carry the host halves.
 */
export interface Config {}

export const Config: z<Config> = z.object({})

export const name = 'quseit-agent'

export function apply(_ctx: Context): void {}
