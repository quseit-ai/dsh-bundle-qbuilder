import type { Context as ClientContext } from '@deepseek-ai/cordis'
import * as storeClient from './store/index.ts'
import { enabledComponents, reconcileComponents, type InventoryEntry } from './enablement.ts'

/**
 * Structural slice of the Host remote the glue reads. Declared here because
 * this package carries no `@deepseek-ai/dsh-api-remotes` types dependency;
 * the Harness provides the service, this half only names what it uses.
 */
interface RemoteFace {
  readonly pluginInventory: {
    list(): Promise<
      { ok: true, value: { entries: readonly InventoryEntry[] } } | { ok: false }
    >
  }
  $on(event: 'plugin-manager/changed', handler: () => void): () => void
}

/** The client context plus the remote service this package injects. */
type GlueContext = ClientContext & { readonly remote: RemoteFace }

/**
 * The package's single browser bundle. Registers every component's UI as a
 * child fiber gated by the plugin-manager rows: the store component mounts
 * while its row runs, the studio component joins when it lands. When the
 * inventory cannot be read the fallback mounts every registered component
 * (the pre-glue behavior), logged once, never blocking boot.
 */
export const inject = ['slots', 'locale', 'remote', 'remote.pluginInventory']

/** Component registry: row subpath → browser half. The studio entry lands with the studio. */
const COMPONENTS: Readonly<Record<string, object | undefined>> = { store: storeClient }

export function apply(ctx: ClientContext): void {
  const remote = (ctx as GlueContext).remote
  const fibers = new Map<string, { dispose(): void | Promise<void> }>()
  const wanted = async (): Promise<ReadonlySet<string>> => {
    try {
      const inventory = await remote.pluginInventory.list()
      if (inventory.ok) return enabledComponents(inventory.value.entries)
      ctx.logger.warn('quseit-agent: plugin inventory refused; mounting every component')
    } catch (error) {
      ctx.logger.warn('quseit-agent: plugin inventory unreachable; mounting every component', error)
    }
    return new Set(Object.keys(COMPONENTS))
  }
  ctx.effect(() => {
    let stopped = false
    const sync = (): void => {
      void wanted().then(target => {
        if (stopped) return
        reconcileComponents(ctx, COMPONENTS, target, fibers)
      })
    }
    sync()
    const off = remote.$on('plugin-manager/changed', sync)
    return () => {
      stopped = true
      off()
      for (const fiber of fibers.values()) void fiber.dispose()
      fibers.clear()
    }
  }, 'quseit-agent: component enablement')
}
