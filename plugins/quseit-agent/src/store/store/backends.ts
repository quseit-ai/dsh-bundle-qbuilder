import type { StorePublishResult } from './actions.ts'

export type BackendId = 'quseit' | 'skillhub'
export type ItemKind = 'SKILL' | 'PLUGIN'
export type PluginType = 'DSH' | 'QBUILDER'

export interface StoreCapabilities {
  backend: BackendId
  pricing: boolean
  agentSpace: boolean
  submitReview: boolean
  pluginPublish: boolean
  localPluginPublish: boolean
  pluginInstall: boolean
}

export interface BackendAccount {
  linked: boolean
  email: string | null
  expiresAt?: number | null
}

export interface PublishPackageRequest {
  manifest: {
    name: string
    slug: string
    description: string
    version: string
    triggers?: readonly string[]
    pluginType?: PluginType
    packageName?: string
    extensionId?: string
  }
  zip: Uint8Array
  sha256: string
  files: readonly string[]
  totalBytes: number
  category?: string
  signal?: AbortSignal
}

export interface NetworkSnapshot {
  apiBaseUrl: string
  defaultApiBaseUrl: string
  overridden: boolean
}

export interface StoreBackend {
  readonly id: BackendId
  readonly capabilities: StoreCapabilities
  readonly defaultApiBaseUrl: string
  apiBaseUrl(): string
  account(): BackendAccount
  login(email: string, password: string): Promise<BackendAccount>
  logout(): Promise<void>
  verify(): Promise<BackendAccount | undefined>
  network(): NetworkSnapshot
  setNetwork(apiBaseUrl: string): Promise<NetworkSnapshot>
  library(kind: ItemKind, signal?: AbortSignal): Promise<unknown>
  mine(kind: ItemKind, signal?: AbortSignal): Promise<unknown>
  detail(id: string, signal?: AbortSignal): Promise<unknown>
  categories(): Promise<unknown>
  publishSkill(request: PublishPackageRequest): Promise<StorePublishResult>
  publishPlugin(request: PublishPackageRequest): Promise<StorePublishResult>
  submitReview(slug: string, signal?: AbortSignal): Promise<StorePublishResult>
  download(id: string, version: string, kind: ItemKind, signal?: AbortSignal): Promise<Uint8Array>
  quote(id: string): Promise<unknown>
  purchase(id: string): Promise<unknown>
}
