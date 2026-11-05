import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'

/** Placeholder until the store component moves here (Task 2). */
export interface Config {}

export const Config: z<Config> = z.object({})

export const name = 'quseit-skill-store'

export function apply(_ctx: Context): void {}
