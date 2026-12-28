import { mkdir, rename, rm } from 'node:fs/promises'
import { dirname } from 'node:path'
import { SaasError } from '../skill-pack/index.ts'
import { detectPluginManifest, extractPackage, findPackageRoot, type PluginManifest } from './plugin-pack.ts'
import type { PluginInstallation } from './spec.ts'

export interface PluginManagerService {
  installBundle(spec: string, options?: { enabled?: boolean }): Promise<unknown> | unknown
  removeBundle(name: string): Promise<unknown> | unknown
}

export interface QBuilderExtensionInstaller {
  install(input: { directory: string; extensionId: string; manifest?: unknown }): Promise<unknown> | unknown
  remove(input: { extensionId: string }): Promise<unknown> | unknown
}

export interface PluginHostServices {
  pluginManager?: PluginManagerService
  qbuilder?: QBuilderExtensionInstaller
}

export interface PluginChangeOutcome {
  restartRequired?: boolean
  packageName?: string
  extensionId?: string
}

function errorMessage(error: unknown, fallback: string): string {
  if (error instanceof Error && error.message !== '') return error.message
  if (typeof error === 'string' && error !== '') return error
  if (typeof error === 'object' && error !== null) {
    const record = error as Record<string, unknown>
    for (const key of ['message', 'reason', 'code']) {
      if (typeof record[key] === 'string' && record[key] !== '') return record[key] as string
    }
  }
  return fallback
}

function unwrapChange(value: unknown, action: string): Record<string, unknown> {
  let current = value
  for (let depth = 0; depth < 4; depth += 1) {
    if (typeof current !== 'object' || current === null) return {}
    const record = current as Record<string, unknown>
    if (record.ok === false) throw new Error(errorMessage(record.error ?? record.message, `${action} failed.`))
    if (record.application === 'failed' || record.application === 'cancelled') {
      throw new Error(errorMessage(record.error, `${action} ${String(record.application)}.`))
    }
    if (record.value !== undefined) {
      current = record.value
      continue
    }
    return record
  }
  return {}
}

function requireManager(services: PluginHostServices): PluginManagerService {
  if (services.pluginManager === undefined) {
    throw new SaasError(400, 'plugin_host_unsupported', 'This DSH host does not expose pluginManager, so DSH plugins cannot be installed here.')
  }
  return services.pluginManager
}

function requireQBuilder(services: PluginHostServices): QBuilderExtensionInstaller {
  if (services.qbuilder === undefined) {
    throw new SaasError(400, 'qbuilder_installer_unavailable', 'No QBuilder extension installer is available in this host; install QBUILDER plugins from the QBuilder desktop app.')
  }
  return services.qbuilder
}

async function installOnHost(
  services: PluginHostServices,
  manifest: PluginManifest,
  directory: string,
): Promise<PluginChangeOutcome> {
  if (manifest.pluginType === 'DSH') {
    const manager = requireManager(services)
    const packageName = manifest.packageName ?? manifest.name
    const result = unwrapChange(await manager.installBundle(directory, { enabled: true }), 'DSH plugin installation')
    return {
      packageName: typeof result.bundle === 'string' && result.bundle !== '' ? result.bundle : packageName,
      restartRequired: result.application === 'restart-required',
    }
  }
  const installer = requireQBuilder(services)
  const extensionId = manifest.extensionId ?? manifest.slug
  await installer.install({ directory, extensionId, manifest })
  return { extensionId }
}

async function removeFromHost(
  services: PluginHostServices,
  record: Pick<PluginInstallation, 'pluginType' | 'packageName' | 'name' | 'extensionId' | 'slug'>,
): Promise<void> {
  if (record.pluginType === 'DSH') {
    const manager = requireManager(services)
    const name = record.packageName ?? record.name
    unwrapChange(await manager.removeBundle(name), 'DSH plugin removal')
    return
  }
  const installer = requireQBuilder(services)
  await installer.remove({ extensionId: record.extensionId ?? record.slug })
}

export interface InstallPluginInput {
  zip: Uint8Array
  sha256: string
  targetDir: string
  backend: 'quseit' | 'skillhub'
  id: string
  services: PluginHostServices
  previousFor: (manifest: PluginManifest) => PluginInstallation | undefined
}

export async function installPlugin(input: InstallPluginInput): Promise<{ manifest: PluginManifest; record: PluginInstallation; outcome: PluginChangeOutcome }> {
  const staging = `${input.targetDir}.staging-${Date.now().toString(36)}`
  await mkdir(dirname(input.targetDir), { recursive: true, mode: 0o700 })
  await rm(staging, { recursive: true, force: true })
  await rm(input.targetDir, { recursive: true, force: true })
  await mkdir(staging, { recursive: true, mode: 0o700 })
  let manifest: PluginManifest | undefined
  try {
    await extractPackage(input.zip, staging)
    const root = await findPackageRoot(staging)
    manifest = await detectPluginManifest(root)
    if (manifest === undefined) throw new Error('no supported plugin manifest was found')
    if (manifest.pluginType === 'DSH') requireManager(input.services)
    else requireQBuilder(input.services)
    await rename(root, input.targetDir)
  } catch (error) {
    await rm(staging, { recursive: true, force: true })
    await rm(input.targetDir, { recursive: true, force: true })
    if (error instanceof SaasError) throw error
    throw new SaasError(400, 'invalid_plugin_package', `The plugin package could not be unpacked: ${errorMessage(error, 'unknown error')}`)
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
  if (manifest === undefined) throw new SaasError(400, 'invalid_plugin_package', 'The plugin package has no manifest.')

  const previous = input.previousFor(manifest)
  if (previous !== undefined) {
    try {
      await removeFromHost(input.services, previous)
    } catch (error) {
      await rm(input.targetDir, { recursive: true, force: true })
      throw new SaasError(500, 'plugin_install_failed', `The previous plugin could not be removed: ${errorMessage(error, 'unknown error')}`)
    }
  }

  let outcome: PluginChangeOutcome
  try {
    outcome = await installOnHost(input.services, manifest, input.targetDir)
  } catch (error) {
    await rm(input.targetDir, { recursive: true, force: true }).catch(() => {})
    if (previous !== undefined) {
      try {
        await installOnHost(input.services, {
          name: previous.name,
          slug: previous.slug,
          version: previous.version,
          description: '',
          pluginType: previous.pluginType,
          packageName: previous.packageName,
          extensionId: previous.extensionId,
        }, previous.cachePath)
      } catch (rollbackError) {
        throw new SaasError(
          500,
          'plugin_install_failed',
          `${errorMessage(error, 'The plugin installation failed.')} Restoring the previous version also failed: ${errorMessage(rollbackError, 'unknown error')}`,
        )
      }
    }
    if (error instanceof SaasError) throw error
    throw new SaasError(500, 'plugin_install_failed', errorMessage(error, 'The plugin installation failed.'))
  }

  const record: PluginInstallation = {
    backend: input.backend,
    id: input.id,
    slug: manifest.slug,
    name: manifest.name,
    version: manifest.version,
    pluginType: manifest.pluginType,
    ...(manifest.packageName === undefined ? {} : { packageName: manifest.packageName }),
    ...(manifest.extensionId === undefined ? {} : { extensionId: manifest.extensionId }),
    sha256: input.sha256,
    cachePath: input.targetDir,
    installedAt: Date.now(),
  }
  if (previous !== undefined && previous.cachePath !== input.targetDir) {
    await rm(previous.cachePath, { recursive: true, force: true }).catch(() => {})
  }
  return { manifest, record, outcome }
}

export async function uninstallPlugin(record: PluginInstallation, services: PluginHostServices): Promise<void> {
  await removeFromHost(services, record)
  await rm(record.cachePath, { recursive: true, force: true }).catch(() => {})
}
