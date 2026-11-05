/**
 * Enablement glue between the plugin-manager rows and this package's browser
 * halves. The client bundle is one per package (carried by the exact-name
 * row), so which component rows are switched on must be read from the Host
 * inventory: `ctx.remote.pluginInventory.list()` answers entries keyed by
 * row module name, and the `plugin-manager/changed` event says when to
 * re-read. Pure logic lives here with structural interfaces so node --test
 * can run it without a browser.
 */

/** This package: the specifier component rows extend with their subpath. */
export const PKG = 'dsh-quseit-agent'

/** Structural slice of a plugin-inventory entry the mapping reads. */
export interface InventoryEntry {
  readonly moduleName: string
  readonly enabled: boolean
}

/** Structural slice of a client context reconcile needs (tests fake it). */
export interface MountContext {
  plugin(plugin: object): { dispose(): void | Promise<void> }
}

/** The component subpath a row module name names, or undefined (carrier, foreign, or nested). */
export function componentOf(moduleName: string): string | undefined {
  if (!moduleName.startsWith(`${PKG}/`)) return undefined
  const sub = moduleName.slice(PKG.length + 1)
  return sub === '' || sub.includes('/') ? undefined : sub
}

/** The enabled component subpaths of this package among the inventory entries. */
export function enabledComponents(entries: readonly InventoryEntry[]): ReadonlySet<string> {
  const enabled = new Set<string>()
  for (const entry of entries) {
    if (entry.enabled !== true) continue
    const sub = componentOf(entry.moduleName)
    if (sub !== undefined) enabled.add(sub)
  }
  return enabled
}

/**
 * Mount and dispose child fibers so exactly the wanted components with a
 * registered plugin run. A wanted component without a plugin (the studio
 * placeholder) never mounts; an unwanted one disposes.
 */
export function reconcileComponents(
  ctx: MountContext,
  components: Readonly<Record<string, object | undefined>>,
  wanted: ReadonlySet<string>,
  fibers: Map<string, { dispose(): void | Promise<void> }>,
): void {
  for (const [sub, plugin] of Object.entries(components)) {
    const running = fibers.get(sub)
    if (wanted.has(sub) && plugin !== undefined) {
      if (running === undefined) fibers.set(sub, ctx.plugin(plugin))
    } else if (running !== undefined) {
      fibers.delete(sub)
      void running.dispose()
    }
  }
}
