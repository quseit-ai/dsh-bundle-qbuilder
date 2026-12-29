import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { privateAddressProblem } from './backend-address.ts'
import css from './SkillStoreSection.module.css'

export interface InstallationView {
  slug: string
  version: string
  skillId: string
  installedAt: number
}

export type BackendId = 'quseit' | 'skillhub'

export interface StoreCapabilities {
  backend: BackendId
  pricing: boolean
  agentSpace: boolean
  submitReview: boolean
  pluginPublish: boolean
  localPluginPublish: boolean
  pluginInstall: boolean
}

/** One backend's effective origin, as reported by the Host. */
export interface BackendAddressView {
  apiBaseUrl: string
  defaultApiBaseUrl: string
  overridden: boolean
}

export interface BackendView {
  backend: BackendId
  capabilities: StoreCapabilities
  apiBaseUrl: string
  overridden: boolean
  addresses: Record<BackendId, BackendAddressView>
}

export interface PluginInstallationView {
  backend: BackendId
  id: string
  slug: string
  name: string
  version: string
  pluginType: string
  sha256: string
  installedAt: number
}

export interface PluginPreviewView {
  manifest: {
    name: string
    slug: string
    version: string
    description: string
    pluginType: 'DSH' | 'QBUILDER'
  }
  files: string[]
  sha256: string
  totalBytes: number
  zipBytes: number
}

export interface AccountView {
  linked: boolean
  email: string | null
}

export interface SkillStoreStrings {
  title: string
  intro: string
  search: string
  refresh: string
  install: string
  uninstall: string
  badgeInstalled: string
  installedDone: string
  uninstalledDone: string
  purchaseRequired: string
  empty: string
  noMatches: string
  failed: string
  working: string
  signInTitle: string
  signInIntro: string
  signIn: string
  signOut: string
  signingIn: string
  signedInAs: string
  sessionExpired: string
  loginFailed: string
  signUpPrompt: string
  signUp: string
  email: string
  password: string
  cancel: string
  close: string
  rememberCredentials: string
  networkTitle: string
  networkIntro: string
  currentServer: string
  serverAddress: string
  useDefault: string
  save: string
  saving: string
  networkInvalid: string
  networkUnavailable: string
  agentSpace: string
  agentSpaceHint: string
  backendLabel: string
  backendQuseit: string
  backendSkillhub: string
  privateAddressTitle: string
  privateAddressIntro: string
  privateAddressLabel: string
  privateAddressPlaceholder: string
  privateAddressRequired: string
  privateAddressInvalid: string
  privateAddressEdit: string
  tabSkills: string
  tabPlugins: string
  pluginSearch: string
  pluginEmpty: string
  pluginType: string
  pluginInstalledDone: string
  pluginUninstalledDone: string
  pluginRestartRequired: string
  pluginInstallUnavailable: string
  localPluginTitle: string
  localPluginHint: string
  localPluginDir: string
  localPluginCategory: string
  localPluginCategoryHint: string
  preview: string
  publishing: string
  publish: string
  publishDone: string
  previewDone: string
  previewRequired: string
}

/** The platform origin the store talks to, as reported by the Host. */
export interface NetworkView {
  apiBaseUrl: string
  defaultApiBaseUrl: string
}

export interface SkillStoreInjected {
  strings: SkillStoreStrings
  account(): Promise<AccountView>
  login(email: string, password: string): Promise<unknown>
  logout(): Promise<unknown>
  agentSpaceEnabled(): Promise<boolean>
  openAgentSpace(): Promise<void>
  backend(): Promise<BackendView>
  setBackend(backend: BackendId, apiBaseUrl?: string): Promise<BackendView>
  library(kind?: 'SKILL' | 'PLUGIN'): Promise<unknown>
  installed(): Promise<{ skills: InstallationView[] }>
  install(id: string, version: string): Promise<unknown>
  uninstall(slug: string): Promise<unknown>
  pluginPreview(dir: string): Promise<PluginPreviewView>
  pluginPublish(dir: string, previewHash: string, category?: string): Promise<unknown>
  plugins(): Promise<{ plugins: PluginInstallationView[] }>
  pluginInstall(id: string, version: string): Promise<unknown>
  pluginUninstall(slug: string): Promise<unknown>
  /** Read the platform origin the store currently signs in against. */
  network(): Promise<NetworkView>
  /** Retarget the store; an empty address restores the configured default. */
  setNetwork(apiBaseUrl: string): Promise<NetworkView>
  /** Credentials saved by "remember account and password", if any. */
  remembered(): Promise<{ email: string; password: string }>
  /** Store the sign-in credentials, or clear them when `remember` is false. */
  saveRemembered(remember: boolean, email: string, password: string): Promise<void>
}

type StoreProps = (PropsRuntime<'settings.section'> | PropsRuntime<'main'>) & InjectFace<SkillStoreInjected>

interface LibraryEntry {
  id: string
  slug: string
  name: string
  description: string
  version: string
  purchased: boolean
}

interface Row extends LibraryEntry {
  installed?: InstallationView
}

interface PluginEntry {
  id: string
  slug: string
  name: string
  description: string
  version: string
  pluginType: string
  purchased: boolean
}

interface PluginRow extends PluginEntry {
  installed?: PluginInstallationView
}

interface Message {
  text: string
  tone: 'success' | 'error' | 'info'
}

type AuthState =
  | { phase: 'checking' }
  | { phase: 'signed-out'; notice?: string }
  | { phase: 'signed-in'; email: string }

const LOGIN_FORM_ID = 'dshx-store-login'
const NETWORK_FORM_ID = 'dshx-store-network'
const PRIVATE_ADDRESS_FORM_ID = 'dshx-store-private-address'

const rowButtonClass = `${css.secondaryButton} ${css.rowButton}`
const primaryButtonClass = `${css.primaryButton} ${css.rowButton}`

function asRecord(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : {}
}

/** The library answers `{ items, total }`; tolerate a bare array or `{ skills }` from older hosts. */
function asList(value: unknown): Record<string, unknown>[] {
  if (Array.isArray(value)) return value.map(entry => asRecord(entry))
  const record = asRecord(value)
  for (const key of ['items', 'skills']) {
    const list = record[key]
    if (Array.isArray(list)) return list.map(entry => asRecord(entry))
  }
  return []
}

function text(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  return typeof value === 'string' ? value : ''
}

/** String or finite-number identifier as text; SkillHub returns numeric ids. */
function identifier(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  if (typeof value === 'string') return value
  if (typeof value === 'number' && Number.isFinite(value)) return String(value)
  return ''
}

function latestVersion(entry: Record<string, unknown>): string {
  const versions = entry.versions
  if (!Array.isArray(versions) || versions.length === 0) return ''
  const last = asRecord(versions[versions.length - 1])
  return identifier(last, 'version')
}

function toLibrary(value: unknown, pricing = true): LibraryEntry[] {
  return asList(value)
    .map(entry => ({
      id: identifier(entry, 'id'),
      slug: text(entry, 'slug') || text(entry, 'name'),
      name: text(entry, 'name') || text(entry, 'slug'),
      description: text(entry, 'description'),
      version: identifier(entry, 'version') || latestVersion(entry),
      purchased: !pricing || entry.purchased === true || text(entry, 'pricing_tier') === 'FREE',
    }))
    .filter(entry => entry.slug !== '')
}

function toPlugins(value: unknown, pricing: boolean): PluginEntry[] {
  return asList(value)
    .map(entry => ({
      id: identifier(entry, 'id'),
      slug: text(entry, 'slug') || text(entry, 'name'),
      name: text(entry, 'name') || text(entry, 'slug'),
      description: text(entry, 'description'),
      version: identifier(entry, 'version') || latestVersion(entry),
      pluginType: text(entry, 'plugin_type').toUpperCase() || text(entry, 'pluginType').toUpperCase(),
      purchased: !pricing || entry.purchased === true || text(entry, 'pricing_tier') === 'FREE',
    }))
    .filter(entry => entry.slug !== '')
}

/** Join the catalog with local installations by slug; installed-only skills still get a row. */
function toRows(library: readonly LibraryEntry[], installed: readonly InstallationView[]): Row[] {
  const installedBySlug = new Map(installed.map(entry => [entry.slug, entry]))
  const rows: Row[] = library.map((entry) => {
    const match = installedBySlug.get(entry.slug)
    return match === undefined ? entry : { ...entry, installed: match }
  })
  const known = new Set(library.map(entry => entry.slug))
  const installedOnly = installed
    .filter(entry => !known.has(entry.slug))
    .sort((left, right) => left.slug.localeCompare(right.slug))
    .map(entry => ({
      id: '',
      slug: entry.slug,
      name: entry.slug,
      description: '',
      version: entry.version,
      purchased: true,
      installed: entry,
    }))
  return [...rows, ...installedOnly]
}

function toPluginRows(
  library: readonly PluginEntry[],
  installed: readonly PluginInstallationView[],
  backend: BackendId,
): PluginRow[] {
  const active = installed.filter(entry => entry.backend === backend)
  const installedBySlug = new Map(active.map(entry => [entry.slug, entry]))
  const installedByName = new Map(active.map(entry => [entry.name, entry]))
  const installedById = new Map(active.map(entry => [entry.id, entry]))
  const rows: PluginRow[] = library.map((entry) => {
    const match = installedBySlug.get(entry.slug) ?? installedByName.get(entry.name) ?? installedById.get(entry.id)
    return match === undefined ? entry : { ...entry, installed: match }
  })
  const known = new Set(library.flatMap(entry => [entry.slug, entry.name, entry.id]))
  const installedOnly = active
    .filter(entry => !known.has(entry.slug) && !known.has(entry.name) && !known.has(entry.id))
    .sort((left, right) => left.slug.localeCompare(right.slug))
    .map(entry => ({
      id: entry.id,
      slug: entry.slug,
      name: entry.name || entry.slug,
      description: '',
      version: entry.version,
      pluginType: entry.pluginType,
      purchased: true,
      installed: entry,
    }))
  return [...rows, ...installedOnly]
}

/** Case-insensitive substring match across the fields a row shows. */
function matches(row: Row, needle: string): boolean {
  return [row.name, row.slug, row.description].some(part => part.toLowerCase().includes(needle))
}

function matchesPlugin(row: PluginRow, needle: string): boolean {
  return [row.name, row.slug, row.description, row.pluginType].some(part => part.toLowerCase().includes(needle))
}

function failure(error: unknown, fallback: string): Message {
  const message = error instanceof Error && error.message !== '' ? error.message : fallback
  return { text: message, tone: 'error' }
}

/**
 * A 404 on the network route means the running Host predates the route (the
 * app was updated but not restarted), not that the address is wrong.
 */
function networkFailure(error: unknown, strings: SkillStoreStrings): string {
  if (typeof error === 'object' && error !== null && (error as { status?: unknown }).status === 404) {
    return strings.networkUnavailable
  }
  return failure(error, strings.failed).text
}

/** A store route answers 401 only when the host holds no usable platform account. */
function isUnauthorized(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { status?: unknown }).status === 401
}

/** The registration entry is the active backend's own origin. */
function registerUrl(apiBaseUrl: string, backend: BackendId): string {
  if (apiBaseUrl === '') return ''
  const base = apiBaseUrl.replace(/\/+$/u, '')
  if (backend === 'skillhub') return `${base}/register`
  const separator = base.includes('?') ? '&' : '?'
  return `${base}${separator}redirect=register`
}

const DEFAULT_CAPABILITIES: StoreCapabilities = {
  backend: 'quseit',
  pricing: true,
  agentSpace: true,
  submitReview: true,
  pluginPublish: true,
  localPluginPublish: false,
  pluginInstall: true,
}

const EMPTY_ADDRESS: BackendAddressView = { apiBaseUrl: '', defaultApiBaseUrl: '', overridden: false }

const DEFAULT_ADDRESSES: Record<BackendId, BackendAddressView> = {
  quseit: EMPTY_ADDRESS,
  skillhub: EMPTY_ADDRESS,
}

/**
 * Skill store settings page. The store is the only surface that needs the
 * platform account, so it owns the sign-in dialog: signed-out visitors see a
 * locked panel, signed-in visitors see the organization library plus the
 * AgentSpace entry when their organization has it enabled.
 * @param props - runtime owner share plus the injected store operations.
 * @returns the skill store section.
 */
export function SkillStoreSection(props: StoreProps) {
  const {
    strings, account, login, logout, agentSpaceEnabled, openAgentSpace,
    backend: loadBackend, setBackend, library, installed, install, uninstall,
    pluginPreview, pluginPublish, plugins, pluginInstall, pluginUninstall,
    network, setNetwork, remembered, saveRemembered,
  } = props
  const [auth, setAuth] = useState<AuthState>({ phase: 'checking' })
  const [backendId, setBackendId] = useState<BackendId>('quseit')
  const [capabilities, setCapabilities] = useState<StoreCapabilities>(DEFAULT_CAPABILITIES)
  const [backendAddresses, setBackendAddresses] = useState<Record<BackendId, BackendAddressView>>(DEFAULT_ADDRESSES)
  const [privateAddressOpen, setPrivateAddressOpen] = useState(false)
  const [privateAddressValue, setPrivateAddressValue] = useState('')
  const [privateAddressError, setPrivateAddressError] = useState<string | undefined>(undefined)
  const [privateAddressSaving, setPrivateAddressSaving] = useState(false)
  const [tab, setTab] = useState<'skills' | 'plugins'>('skills')
  const [pluginCatalog, setPluginCatalog] = useState<PluginEntry[] | undefined>(undefined)
  const [installedPlugins, setInstalledPlugins] = useState<PluginInstallationView[]>([])
  const [pluginQuery, setPluginQuery] = useState('')
  const [pluginDir, setPluginDir] = useState('')
  const [pluginCategory, setPluginCategory] = useState('')
  const [pluginPreviewResult, setPluginPreviewResult] = useState<PluginPreviewView | undefined>(undefined)
  const [previewedDir, setPreviewedDir] = useState('')
  const [pluginMessage, setPluginMessage] = useState<Message | undefined>(undefined)
  const [pluginPublishing, setPluginPublishing] = useState(false)
  const [agentSpace, setAgentSpace] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [networkOpen, setNetworkOpen] = useState(false)
  const [networkValue, setNetworkValue] = useState('')
  /** The origin the Host reports it is actually calling right now. */
  const [networkCurrent, setNetworkCurrent] = useState('')
  const [networkDefault, setNetworkDefault] = useState('')
  const [networkError, setNetworkError] = useState<string | undefined>(undefined)
  const [networkLoading, setNetworkLoading] = useState(false)
  const [networkSaving, setNetworkSaving] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [remember, setRemember] = useState(false)
  /** Sign-up page for the effective platform origin; empty hides the hint. */
  const [signUpHref, setSignUpHref] = useState('')
  const [loginError, setLoginError] = useState<string | undefined>(undefined)
  const [loggingIn, setLoggingIn] = useState(false)
  const [catalog, setCatalog] = useState<LibraryEntry[] | undefined>(undefined)
  const [installedList, setInstalledList] = useState<InstallationView[]>([])
  const [message, setMessage] = useState<Message | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  /** Row currently running an install/uninstall action (`skill:<slug>` or `plugin:<slug>`). */
  const [pending, setPending] = useState<string | undefined>(undefined)
  const [query, setQuery] = useState('')

  const expire = useCallback((): void => {
    setAuth({ phase: 'signed-out', notice: strings.sessionExpired })
    setCatalog(undefined)
    setInstalledList([])
    setPluginCatalog(undefined)
    setInstalledPlugins([])
    setAgentSpace(false)
  }, [strings])

  const load = useCallback(async (): Promise<void> => {
    setBusy(true)
    setMessage(undefined)
    try {
      const pricing = capabilities.pricing
      const [libraryResult, installedResult, pluginResult, pluginInstalledResult] = await Promise.all([
        library('SKILL'),
        installed(),
        library('PLUGIN'),
        plugins(),
      ])
      setCatalog(toLibrary(libraryResult, pricing))
      setInstalledList(installedResult.skills)
      setPluginCatalog(toPlugins(pluginResult, pricing))
      setInstalledPlugins(pluginInstalledResult.plugins)
    } catch (error) {
      if (isUnauthorized(error)) {
        expire()
        return
      }
      setMessage(failure(error, strings.failed))
    } finally {
      setBusy(false)
    }
  }, [library, installed, plugins, capabilities.pricing, strings, expire])

  const refreshAccount = useCallback(async (): Promise<void> => {
    setAuth({ phase: 'checking' })
    try {
      const current = await account()
      setAuth(current.linked
        ? { phase: 'signed-in', email: current.email ?? '' }
        : { phase: 'signed-out' })
    } catch (error) {
      setAuth({ phase: 'signed-out', notice: failure(error, strings.failed).text })
    }
  }, [account, strings])

  // Load the active backend capabilities first; the account probe follows the
  // same backend that the Host is about to call.
  useEffect(() => {
    let live = true
    void loadBackend().then((view) => {
      if (!live) return
      setBackendId(view.backend)
      setCapabilities(view.capabilities)
      setBackendAddresses(view.addresses)
      void refreshAccount()
    }, () => {
      if (live) void refreshAccount()
    })
    return () => { live = false }
  }, [loadBackend, refreshAccount])

  // A completed sign-in is the only moment the library and the organization's
  // AgentSpace entitlement are worth asking for.
  useEffect(() => {
    if (auth.phase !== 'signed-in') return
    void load()
    let live = true
    if (capabilities.agentSpace) {
      void agentSpaceEnabled().then((enabled) => {
        if (live) setAgentSpace(enabled)
      }, () => {
        if (live) setAgentSpace(false)
      })
    } else {
      setAgentSpace(false)
    }
    return () => { live = false }
  }, [auth, load, agentSpaceEnabled, capabilities.agentSpace])

  // Prefill from the Host before showing the form, so a remembered account
  // never flashes empty first. A missing route only costs the convenience.
  const openLogin = async (): Promise<void> => {
    setLoginError(undefined)
    // The registration link follows the origin the store actually signs in
    // against, runtime override included.
    const [saved, current] = await Promise.allSettled([
      capabilities.backend === 'quseit' ? remembered() : Promise.resolve({ email: '', password: '' }),
      network(),
    ])
    if (saved.status === 'fulfilled') {
      setEmail(saved.value.email)
      setPassword(saved.value.password)
      setRemember(saved.value.password !== '')
    } else {
      setRemember(false)
    }
    setSignUpHref(current.status === 'fulfilled' ? registerUrl(current.value.apiBaseUrl, capabilities.backend) : '')
    setLoginOpen(true)
  }

  const toggleRemember = (next: boolean): void => {
    setRemember(next)
    if (next) return
    // Clear immediately: an unchecked box must not leave a password on disk.
    void saveRemembered(false, '', '').catch(() => undefined)
  }

  const submitLogin = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const address = email.trim()
    if (address === '' || password === '') return
    setLoggingIn(true)
    setLoginError(undefined)
    try {
      await login(address, password)
      // Remembering is a convenience; a failed save must not fail the sign-in.
      if (capabilities.backend === 'quseit') {
        try {
          await saveRemembered(remember, address, password)
        } catch {
          // The session is already established; the checkbox keeps its value.
        }
      }
      setAuth({ phase: 'signed-in', email: address })
      setLoginOpen(false)
      setPassword('')
    } catch (error) {
      setLoginError(failure(error, strings.loginFailed).text)
    } finally {
      setLoggingIn(false)
    }
  }

  const openNetwork = async (): Promise<void> => {
    setNetworkError(undefined)
    setNetworkValue('')
    setNetworkCurrent('')
    setNetworkLoading(true)
    setNetworkOpen(true)
    try {
      const view = await network()
      setNetworkValue(view.apiBaseUrl)
      setNetworkCurrent(view.apiBaseUrl)
      setNetworkDefault(view.defaultApiBaseUrl)
    } catch (error) {
      setNetworkError(networkFailure(error, strings))
    } finally {
      setNetworkLoading(false)
    }
  }

  const submitNetwork = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const address = networkValue.trim()
    // An empty field restores the configured default; anything else must be a
    // URL, and the Host re-checks it before storing the override.
    if (address !== '' && !/^https?:\/\//iu.test(address)) {
      setNetworkError(strings.networkInvalid)
      return
    }
    setNetworkSaving(true)
    setNetworkError(undefined)
    try {
      const view = await setNetwork(address)
      setNetworkValue(view.apiBaseUrl)
      setNetworkCurrent(view.apiBaseUrl)
      setNetworkDefault(view.defaultApiBaseUrl)
      // The login dialog may still be open behind this one; its sign-up link
      // must follow the origin that was just saved.
      setSignUpHref(registerUrl(view.apiBaseUrl, capabilities.backend))
      setNetworkOpen(false)
    } catch (error) {
      setNetworkError(networkFailure(error, strings))
    } finally {
      setNetworkSaving(false)
    }
  }

  const signOut = async (): Promise<void> => {
    setBusy(true)
    setMessage(undefined)
    try {
      await logout()
    } catch (error) {
      setMessage(failure(error, strings.failed))
    } finally {
      setBusy(false)
      setAuth({ phase: 'signed-out' })
      setCatalog(undefined)
      setInstalledList([])
      setPluginCatalog(undefined)
      setInstalledPlugins([])
      setAgentSpace(false)
      setQuery('')
      setPluginQuery('')
    }
  }

  const applyBackendView = (view: BackendView): void => {
    setBackendId(view.backend)
    setCapabilities(view.capabilities)
    setBackendAddresses(view.addresses)
    setCatalog(undefined)
    setInstalledList([])
    setPluginCatalog(undefined)
    setInstalledPlugins([])
    setAgentSpace(false)
    setTab('skills')
    setPluginPreviewResult(undefined)
    setPreviewedDir('')
  }

  const switchBackend = async (next: BackendId, apiBaseUrl?: string): Promise<void> => {
    setBusy(true)
    setMessage(undefined)
    setPluginMessage(undefined)
    try {
      const view = await setBackend(next, apiBaseUrl)
      applyBackendView(view)
      await refreshAccount()
    } catch (error) {
      setMessage(failure(error, strings.failed))
    } finally {
      setBusy(false)
    }
  }

  // Private deployment signs in against the address the operator names; the
  // backend is not switched until that address is entered and accepted.
  const requestBackend = (next: BackendId): void => {
    if (next === backendId) return
    if (next === 'skillhub') {
      const saved = backendAddresses.skillhub
      setPrivateAddressValue(saved.overridden ? saved.apiBaseUrl : '')
      setPrivateAddressError(undefined)
      setPrivateAddressOpen(true)
      return
    }
    void switchBackend('quseit')
  }

  const openPrivateAddressEdit = (): void => {
    setPrivateAddressValue(backendAddresses.skillhub.apiBaseUrl)
    setPrivateAddressError(undefined)
    setPrivateAddressOpen(true)
  }

  const submitPrivateAddress = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const address = privateAddressValue.trim()
    const problem = privateAddressProblem(address)
    if (problem !== undefined) {
      setPrivateAddressError(problem === 'required' ? strings.privateAddressRequired : strings.privateAddressInvalid)
      return
    }
    setPrivateAddressSaving(true)
    setPrivateAddressError(undefined)
    try {
      const view = await setBackend('skillhub', address)
      applyBackendView(view)
      setPrivateAddressOpen(false)
      await refreshAccount()
    } catch (error) {
      setPrivateAddressError(failure(error, strings.failed).text)
    } finally {
      setPrivateAddressSaving(false)
    }
  }

  const openAgentSpacePage = async (): Promise<void> => {
    setBusy(true)
    setMessage(undefined)
    try {
      await openAgentSpace()
    } catch (error) {
      if (isUnauthorized(error)) {
        expire()
        return
      }
      setMessage(failure(error, strings.failed))
    } finally {
      setBusy(false)
    }
  }

  const installRow = async (row: Row): Promise<void> => {
    setBusy(true)
    setPending(`skill:${row.slug}`)
    setMessage({ text: strings.working, tone: 'info' })
    try {
      await install(row.id, row.version)
      await load()
      setMessage({ text: strings.installedDone, tone: 'success' })
    } catch (error) {
      if (isUnauthorized(error)) {
        expire()
        return
      }
      setMessage(failure(error, strings.failed))
    } finally {
      setPending(undefined)
      setBusy(false)
    }
  }

  const uninstallRow = async (slug: string): Promise<void> => {
    setBusy(true)
    setPending(`skill:${slug}`)
    setMessage({ text: strings.working, tone: 'info' })
    try {
      await uninstall(slug)
      await load()
      setMessage({ text: strings.uninstalledDone, tone: 'success' })
    } catch (error) {
      if (isUnauthorized(error)) {
        expire()
        return
      }
      setMessage(failure(error, strings.failed))
    } finally {
      setPending(undefined)
      setBusy(false)
    }
  }

  const installPluginRow = async (row: PluginRow): Promise<void> => {
    setBusy(true)
    setPending(`plugin:${row.slug}`)
    setPluginMessage({ text: strings.working, tone: 'info' })
    try {
      const result = await pluginInstall(row.id, row.version)
      await load()
      const record = asRecord(result)
      setPluginMessage({
        text: record.restartRequired === true ? strings.pluginRestartRequired : strings.pluginInstalledDone,
        tone: 'success',
      })
    } catch (error) {
      if (isUnauthorized(error)) {
        expire()
        return
      }
      setPluginMessage(failure(error, strings.failed))
    } finally {
      setPending(undefined)
      setBusy(false)
    }
  }

  const uninstallPluginRow = async (slug: string): Promise<void> => {
    setBusy(true)
    setPending(`plugin:${slug}`)
    setPluginMessage({ text: strings.working, tone: 'info' })
    try {
      await pluginUninstall(slug)
      await load()
      setPluginMessage({ text: strings.pluginUninstalledDone, tone: 'success' })
    } catch (error) {
      if (isUnauthorized(error)) {
        expire()
        return
      }
      setPluginMessage(failure(error, strings.failed))
    } finally {
      setPending(undefined)
      setBusy(false)
    }
  }

  const previewLocalPlugin = async (): Promise<void> => {
    const dir = pluginDir.trim()
    if (dir === '') return
    setBusy(true)
    setPluginMessage(undefined)
    try {
      const preview = await pluginPreview(dir)
      setPluginPreviewResult(preview)
      setPreviewedDir(dir)
      setPluginMessage({ text: strings.previewDone, tone: 'success' })
    } catch (error) {
      setPluginMessage(failure(error, strings.failed))
    } finally {
      setBusy(false)
    }
  }

  const publishLocalPlugin = async (): Promise<void> => {
    const dir = pluginDir.trim()
    if (dir === '' || pluginPreviewResult === undefined || previewedDir !== dir) {
      setPluginMessage({ text: strings.previewRequired, tone: 'error' })
      return
    }
    setBusy(true)
    setPluginPublishing(true)
    setPluginMessage(undefined)
    try {
      const result = await pluginPublish(dir, pluginPreviewResult.sha256, pluginCategory.trim())
      const record = asRecord(result)
      const status = text(record, 'status')
      setPluginPreviewResult(undefined)
      setPreviewedDir('')
      setPluginMessage({
        text: status === '' ? strings.publishDone : `${strings.publishDone} (${status})`,
        tone: 'success',
      })
    } catch (error) {
      setPluginMessage(failure(error, strings.failed))
    } finally {
      setBusy(false)
      setPluginPublishing(false)
    }
  }

  const rows = toRows(catalog ?? [], installedList)
  const needle = query.trim().toLowerCase()
  // Filtering stays client-side: the library is one page of the catalog, so
  // the search narrows what was loaded rather than querying the platform.
  const visible = needle === '' ? rows : rows.filter(row => matches(row, needle))
  const pluginRows = toPluginRows(pluginCatalog ?? [], installedPlugins, backendId)
  const pluginNeedle = pluginQuery.trim().toLowerCase()
  const visiblePlugins = pluginNeedle === '' ? pluginRows : pluginRows.filter(row => matchesPlugin(row, pluginNeedle))
  const previewFresh = pluginPreviewResult !== undefined && previewedDir === pluginDir.trim()

  return (
    <section className={css.section} aria-label={strings.title}>
      <div className={css.heading}>
        <div className={css.headingText}>
          <h2 className={css.title}>{strings.title}</h2>
          <p className={css.intro}>{strings.intro}</p>
        </div>
        {auth.phase === 'signed-in' && agentSpace && capabilities.agentSpace
          ? (
            <button className={`${css.secondaryButton} ${css.headingAction}`} type="button" disabled={busy}
              title={strings.agentSpaceHint}
              onClick={() => { void openAgentSpacePage() }}>{strings.agentSpace}</button>
          )
          : null}
      </div>

      <div className={css.backendBar}>
        <label className={css.backendLabel} htmlFor="dshx-store-backend">{strings.backendLabel}</label>
        <select id="dshx-store-backend" className={css.backendSelect} value={backendId} disabled={busy}
          onChange={(event) => { requestBackend(event.target.value === 'skillhub' ? 'skillhub' : 'quseit') }}>
          <option value="quseit">{strings.backendQuseit}</option>
          <option value="skillhub">{strings.backendSkillhub}</option>
        </select>
      </div>

      {backendId === 'skillhub'
        ? (
          <div className={css.backendAddress}>
            <span className={css.backendLabel}>{strings.privateAddressLabel}</span>
            <span className={css.backendAddressValue}>
              {backendAddresses.skillhub.apiBaseUrl === '' ? '—' : backendAddresses.skillhub.apiBaseUrl}
            </span>
            <button className={css.secondaryButton} type="button" disabled={busy}
              onClick={openPrivateAddressEdit}>{strings.privateAddressEdit}</button>
          </div>
        )
        : null}

      {auth.phase === 'checking' ? <p className={css.empty}>{strings.working}</p> : null}

      {auth.phase === 'signed-out'
        ? (
          <div className={css.locked}>
            <p className={css.lockedTitle}>{strings.signInTitle}</p>
            <p className={css.lockedIntro}>{auth.notice ?? strings.signInIntro}</p>
            <button className={css.primaryButton} type="button"
              onClick={() => { void openLogin() }}>{strings.signIn}</button>
          </div>
        )
        : null}

      {auth.phase === 'signed-in'
        ? (
          <>
            <div className={css.accountBar}>
              <span className={css.accountIdentity}>
                {strings.signedInAs}{' '}
                <span className={css.accountEmail}>{auth.email}</span>
              </span>
              <button className={rowButtonClass} type="button" disabled={busy}
                onClick={() => { void signOut() }}>{strings.signOut}</button>
            </div>

            <div className={css.tabs} role="tablist" aria-label={strings.title}>
              <button type="button" role="tab" aria-selected={tab === 'skills'}
                className={tab === 'skills' ? `${css.tab} ${css.tabActive}` : css.tab}
                onClick={() => setTab('skills')}>{strings.tabSkills}</button>
              <button type="button" role="tab" aria-selected={tab === 'plugins'}
                className={tab === 'plugins' ? `${css.tab} ${css.tabActive}` : css.tab}
                onClick={() => setTab('plugins')}>{strings.tabPlugins}</button>
            </div>

            {tab === 'skills'
              ? (
                <>
                  <div className={css.listBar}>
                    <input className={css.search} type="search" value={query}
                      placeholder={strings.search} aria-label={strings.search}
                      disabled={catalog === undefined}
                      onChange={event => setQuery(event.target.value)} />
                    <button className={css.secondaryButton} type="button" disabled={busy}
                      onClick={() => { void load() }}>{strings.refresh}</button>
                  </div>

                  {message === undefined
                    ? null
                    : (
                      <p className={`${css.message} ${message.tone === 'success' ? css.messageSuccess : message.tone === 'error' ? css.messageError : css.messageInfo}${message.tone === 'info' ? ` ${css.messageLoading}` : ''}`}
                        role={message.tone === 'error' ? 'alert' : 'status'}>
                        {message.tone === 'info' ? <span className={css.spinner} aria-hidden="true" /> : null}
                        {message.text}
                      </p>
                    )}

                  {catalog === undefined
                    ? (message === undefined ? <p className={css.empty}>{strings.working}</p> : null)
                    : visible.length === 0
                      ? <p className={css.empty}>{needle === '' ? strings.empty : strings.noMatches}</p>
                      : (
                        <ul className={css.rows}>
                          {visible.map((row) => {
                            const badge = row.installed === undefined
                              ? (row.purchased || !capabilities.pricing ? null : strings.purchaseRequired)
                              : strings.badgeInstalled
                            // SkillHub downloads address the archive by id only, so its
                            // rows stay installable even when no version is echoed.
                            const versionKnown = capabilities.backend === 'skillhub' || row.version !== ''
                            const installable = (row.purchased || !capabilities.pricing) && row.id !== '' && versionKnown
                            return (
                              <li key={row.slug} className={css.rowCard}>
                                <div className={css.rowIdentity}>
                                  <div className={css.rowHead}>
                                    <span className={css.rowName}>{row.name}</span>
                                    {row.version === '' ? null : <span className={css.rowVersion}>{row.version}</span>}
                                    {badge === null
                                      ? null
                                      : <span className={`${css.badge} ${row.installed === undefined ? '' : css.badgeInstalled}`}>{badge}</span>}
                                  </div>
                                  {row.description === '' ? null : <p className={css.rowDescription}>{row.description}</p>}
                                </div>
                                <div className={css.rowActions}>
                                  {row.installed === undefined
                                    ? (
                                      <button className={primaryButtonClass} type="button"
                                        disabled={busy || !installable}
                                        onClick={() => { void installRow(row) }}>
                                        {pending === `skill:${row.slug}` ? <span className={css.spinner} aria-hidden="true" /> : null}
                                        {strings.install}
                                      </button>
                                    )
                                    : (
                                      <button className={rowButtonClass} type="button" disabled={busy}
                                        onClick={() => { void uninstallRow(row.slug) }}>
                                        {pending === `skill:${row.slug}` ? <span className={css.spinner} aria-hidden="true" /> : null}
                                        {strings.uninstall}
                                      </button>
                                    )}
                                </div>
                              </li>
                            )
                          })}
                        </ul>
                      )}
                </>
              )
              : (
                <>
                  <div className={css.listBar}>
                    <input className={css.search} type="search" value={pluginQuery}
                      placeholder={strings.pluginSearch} aria-label={strings.pluginSearch}
                      disabled={pluginCatalog === undefined}
                      onChange={event => setPluginQuery(event.target.value)} />
                    <button className={css.secondaryButton} type="button" disabled={busy}
                      onClick={() => { void load() }}>{strings.refresh}</button>
                  </div>

                  {pluginMessage === undefined
                    ? null
                    : (
                      <p className={`${css.message} ${pluginMessage.tone === 'success' ? css.messageSuccess : pluginMessage.tone === 'error' ? css.messageError : css.messageInfo}${pluginMessage.tone === 'info' ? ` ${css.messageLoading}` : ''}`}
                        role={pluginMessage.tone === 'error' ? 'alert' : 'status'}>
                        {pluginMessage.tone === 'info' ? <span className={css.spinner} aria-hidden="true" /> : null}
                        {pluginMessage.text}
                      </p>
                    )}

                  {pluginCatalog === undefined
                    ? (pluginMessage === undefined ? <p className={css.empty}>{strings.working}</p> : null)
                    : visiblePlugins.length === 0
                      ? <p className={css.empty}>{pluginNeedle === '' ? strings.pluginEmpty : strings.noMatches}</p>
                      : (
                        <ul className={css.rows}>
                          {visiblePlugins.map((row) => {
                            const badge = row.installed === undefined
                              ? (row.purchased || !capabilities.pricing ? null : strings.purchaseRequired)
                              : strings.badgeInstalled
                            const versionKnown = capabilities.backend === 'skillhub' || row.version !== ''
                            const installable = capabilities.pluginInstall
                              && (row.purchased || !capabilities.pricing) && row.id !== '' && versionKnown
                            return (
                              <li key={row.slug} className={css.rowCard}>
                                <div className={css.rowIdentity}>
                                  <div className={css.rowHead}>
                                    <span className={css.rowName}>{row.name}</span>
                                    {row.version === '' ? null : <span className={css.rowVersion}>{row.version}</span>}
                                    {row.pluginType === '' ? null : <span className={css.badge}>{row.pluginType}</span>}
                                    {badge === null
                                      ? null
                                      : <span className={`${css.badge} ${row.installed === undefined ? '' : css.badgeInstalled}`}>{badge}</span>}
                                  </div>
                                  {row.description === '' ? null : <p className={css.rowDescription}>{row.description}</p>}
                                </div>
                                <div className={css.rowActions}>
                                  {row.installed === undefined
                                    ? (
                                      <button className={primaryButtonClass} type="button"
                                        title={capabilities.pluginInstall ? undefined : strings.pluginInstallUnavailable}
                                        disabled={busy || !installable}
                                        onClick={() => { void installPluginRow(row) }}>
                                        {pending === `plugin:${row.slug}` ? <span className={css.spinner} aria-hidden="true" /> : null}
                                        {strings.install}
                                      </button>
                                    )
                                    : (
                                      <button className={rowButtonClass} type="button" disabled={busy || !capabilities.pluginInstall}
                                        onClick={() => { void uninstallPluginRow(row.slug) }}>
                                        {pending === `plugin:${row.slug}` ? <span className={css.spinner} aria-hidden="true" /> : null}
                                        {strings.uninstall}
                                      </button>
                                    )}
                                </div>
                              </li>
                            )
                          })}
                        </ul>
                      )}

                  {capabilities.localPluginPublish
                    ? (
                      <div className={css.localPublish}>
                        <div className={css.localPublishHead}>
                          <p className={css.lockedTitle}>{strings.localPluginTitle}</p>
                          <p className={css.rowDescription}>{strings.localPluginHint}</p>
                        </div>
                        <label className={css.field}>
                          <span className={css.fieldLabel}>{strings.localPluginDir}</span>
                          <input className={css.input} type="text" value={pluginDir} spellCheck={false}
                            disabled={busy} onChange={(event) => {
                              const next = event.target.value
                              setPluginDir(next)
                              if (previewedDir !== next.trim()) setPluginPreviewResult(undefined)
                            }} />
                        </label>
                        <label className={css.field}>
                          <span className={css.fieldLabel}>{strings.localPluginCategory}</span>
                          <input className={css.input} type="text" value={pluginCategory} spellCheck={false}
                            placeholder={strings.localPluginCategoryHint} disabled={busy}
                            onChange={event => setPluginCategory(event.target.value)} />
                        </label>
                        {previewFresh && pluginPreviewResult !== undefined
                          ? (
                            <div className={css.pluginPreview}>
                              <span className={css.rowName}>{pluginPreviewResult.manifest.name}</span>
                              <span className={css.rowVersion}>{pluginPreviewResult.manifest.slug} · v{pluginPreviewResult.manifest.version}</span>
                              <span className={css.badge}>{pluginPreviewResult.manifest.pluginType}</span>
                              <span className={css.rowDescription}>
                                {String(pluginPreviewResult.files.length)} · {String(pluginPreviewResult.totalBytes)} B · {pluginPreviewResult.sha256.slice(0, 12)}
                              </span>
                            </div>
                          )
                          : null}
                        <div className={css.rowActions}>
                          <button className={css.secondaryButton} type="button"
                            disabled={busy || pluginDir.trim() === ''}
                            onClick={() => { void previewLocalPlugin() }}>{strings.preview}</button>
                          <button className={css.primaryButton} type="button"
                            disabled={busy || !previewFresh}
                            onClick={() => { void publishLocalPlugin() }}>
                            {pluginPublishing ? strings.publishing : strings.publish}
                          </button>
                        </div>
                      </div>
                    )
                    : null}
                </>
              )}
          </>
        )
        : null}

      <Modal
        open={loginOpen}
        onClose={() => { if (!loggingIn) setLoginOpen(false) }}
        title={strings.signInTitle}
        description={strings.signInIntro}
        closeLabel={strings.close}
        className={css.loginDialog}
        footer={(
          <>
            <button className={css.secondaryButton} type="button" disabled={loggingIn}
              onClick={() => setLoginOpen(false)}>{strings.cancel}</button>
            <button className={css.primaryButton} type="submit" form={LOGIN_FORM_ID} disabled={loggingIn}>
              {loggingIn ? strings.signingIn : strings.signIn}
            </button>
          </>
        )}
      >
        <form id={LOGIN_FORM_ID} className={css.loginForm} onSubmit={(event) => { void submitLogin(event) }}>
          <button className={css.dialogSettings} type="button"
            title={strings.networkTitle} aria-label={strings.networkTitle}
            onClick={() => { void openNetwork() }}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor"
              strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="12" cy="12" r="3" />
              <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
            </svg>
          </button>
          <label className={css.field}>
            <span className={css.fieldLabel}>{strings.email}</span>
            <input className={css.input} type="email" name="email" autoComplete="username" required
              data-modal-autofocus value={email} disabled={loggingIn}
              onChange={event => setEmail(event.target.value)} />
          </label>
          <label className={css.field}>
            <span className={css.fieldLabel}>{strings.password}</span>
            <input className={css.input} type="password" name="password" autoComplete="current-password" required
              value={password} disabled={loggingIn}
              onChange={event => setPassword(event.target.value)} />
          </label>
          {capabilities.backend === 'quseit'
            ? (
              <label className={css.checkRow}>
                <input type="checkbox" checked={remember} disabled={loggingIn}
                  onChange={event => toggleRemember(event.target.checked)} />
                <span>{strings.rememberCredentials}</span>
              </label>
            )
            : null}
          {loginError === undefined ? null : <p className={css.loginError} role="alert">{loginError}</p>}
          {signUpHref === '' ? null : (
            <p className={css.signUpHint}>
              {strings.signUpPrompt}{' '}
              <a className={css.signUpLink} href={signUpHref} target="_blank" rel="noopener noreferrer">
                {strings.signUp}
              </a>
            </p>
          )}
        </form>
      </Modal>

      <Modal
        open={networkOpen}
        onClose={() => { if (!networkSaving) setNetworkOpen(false) }}
        title={strings.networkTitle}
        description={strings.networkIntro}
        closeLabel={strings.close}
        footer={(
          <>
            <button className={css.secondaryButton} type="button" disabled={networkSaving || networkLoading}
              onClick={() => { setNetworkValue(networkDefault); setNetworkError(undefined) }}>{strings.useDefault}</button>
            <button className={css.secondaryButton} type="button" disabled={networkSaving}
              onClick={() => setNetworkOpen(false)}>{strings.cancel}</button>
            <button className={css.primaryButton} type="submit" form={NETWORK_FORM_ID}
              disabled={networkSaving || networkLoading}>
              {networkSaving ? strings.saving : strings.save}
            </button>
          </>
        )}
      >
        <form id={NETWORK_FORM_ID} className={css.loginForm} onSubmit={(event) => { void submitNetwork(event) }}>
          <p className={css.networkCurrent}>
            <span>{strings.currentServer}</span>
            <span className={css.networkCurrentValue}>{networkCurrent === '' ? '—' : networkCurrent}</span>
          </p>
          <label className={css.field}>
            <span className={css.fieldLabel}>{strings.serverAddress}</span>
            <input className={css.input} type="url" name="apiBaseUrl" inputMode="url" autoComplete="off"
              spellCheck={false} placeholder={networkDefault}
              data-modal-autofocus value={networkValue} disabled={networkLoading || networkSaving}
              onChange={event => setNetworkValue(event.target.value)} />
          </label>
          {networkError === undefined ? null : <p className={css.loginError} role="alert">{networkError}</p>}
        </form>
      </Modal>

      <Modal
        open={privateAddressOpen}
        onClose={() => { if (!privateAddressSaving) setPrivateAddressOpen(false) }}
        title={strings.privateAddressTitle}
        description={strings.privateAddressIntro}
        closeLabel={strings.close}
        footer={(
          <>
            <button className={css.secondaryButton} type="button" disabled={privateAddressSaving}
              onClick={() => setPrivateAddressOpen(false)}>{strings.cancel}</button>
            <button className={css.primaryButton} type="submit" form={PRIVATE_ADDRESS_FORM_ID}
              disabled={privateAddressSaving}>
              {privateAddressSaving ? strings.saving : strings.save}
            </button>
          </>
        )}
      >
        <form id={PRIVATE_ADDRESS_FORM_ID} className={css.loginForm} onSubmit={(event) => { void submitPrivateAddress(event) }}>
          <label className={css.field}>
            <span className={css.fieldLabel}>{strings.privateAddressLabel}</span>
            <input className={css.input} type="url" name="apiBaseUrl" inputMode="url" autoComplete="off"
              spellCheck={false} placeholder={strings.privateAddressPlaceholder}
              data-modal-autofocus value={privateAddressValue} disabled={privateAddressSaving}
              onChange={event => setPrivateAddressValue(event.target.value)} />
          </label>
          {privateAddressError === undefined ? null : <p className={css.loginError} role="alert">{privateAddressError}</p>}
        </form>
      </Modal>
    </section>
  )
}
