import type { Context } from '@deepseek-ai/cordis'
import z from '@deepseek-ai/schemastery'
import * as agentSpace from './agent-space/index.ts'
import * as brand from './brand.ts'
import * as store from './store/index.ts'

/**
 * One row mounts the whole site surface: the brand injector, the skill store,
 * and the AgentSpace entry. Each section keeps its own plugin config, mounted
 * as a child fiber, so a failure in one section stays inside that fiber while
 * the row id stays a single enable/disable switch.
 */
export interface Config {
  brand: brand.Config
  store: store.Config
  agentSpace: agentSpace.Config
}

export const Config: z<Config> = z.object({
  brand: brand.Config,
  store: store.Config,
  agentSpace: agentSpace.Config,
})

export const name = 'dshx-qbuilder'

// The acceptance harness builds its fixture archives through the same packer
// the store uses, so the built entry keeps that one export reachable.
export { packSkill } from './skill-pack/index.ts'

/**
 * Mount the three site plugins.
 * @param ctx - Host plugin context.
 * @param config - Per-section configuration, defaults filled by each schema.
 */
export function apply(ctx: Context, config: Config): void {
  ctx.plugin(brand, config.brand)
  ctx.plugin(store, config.store)
  ctx.plugin(agentSpace, config.agentSpace)
}
