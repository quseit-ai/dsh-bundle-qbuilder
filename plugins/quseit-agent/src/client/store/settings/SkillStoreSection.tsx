import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import css from './SkillStoreSection.module.css'

export interface InstallationView {
  slug: string
  version: string
  skillId: string
  installedAt: number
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
  library(): Promise<unknown>
  installed(): Promise<{ skills: InstallationView[] }>
  install(id: string, version: string): Promise<unknown>
  uninstall(slug: string): Promise<unknown>
  /** Read the platform origin the store currently signs in against. */
  network(): Promise<NetworkView>
  /** Retarget the store; an empty address restores the configured default. */
  setNetwork(apiBaseUrl: string): Promise<NetworkView>
  /** Credentials saved by "remember account and password", if any. */
  remembered(): Promise<{ email: string; password: string }>
  /** Store the sign-in credentials, or clear them when `remember` is false. */
  saveRemembered(remember: boolean, email: string, password: string): Promise<void>
}

type StoreProps = PropsRuntime<'settings.section'> & InjectFace<SkillStoreInjected>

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

interface Message {
  text: string
  tone: 'success' | 'error'
}

type AuthState =
  | { phase: 'checking' }
  | { phase: 'signed-out'; notice?: string }
  | { phase: 'signed-in'; email: string }

const LOGIN_FORM_ID = 'dshx-store-login'
const NETWORK_FORM_ID = 'dshx-store-network'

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

function latestVersion(entry: Record<string, unknown>): string {
  const versions = entry.versions
  if (!Array.isArray(versions) || versions.length === 0) return ''
  const last = asRecord(versions[versions.length - 1])
  return text(last, 'version')
}

function toLibrary(value: unknown): LibraryEntry[] {
  return asList(value)
    .map(entry => ({
      id: text(entry, 'id'),
      slug: text(entry, 'slug'),
      name: text(entry, 'name') || text(entry, 'slug'),
      description: text(entry, 'description'),
      version: text(entry, 'version') || latestVersion(entry),
      purchased: entry.purchased === true || text(entry, 'pricing_tier') === 'FREE',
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

/** Case-insensitive substring match across the fields a row shows. */
function matches(row: Row, needle: string): boolean {
  return [row.name, row.slug, row.description].some(part => part.toLowerCase().includes(needle))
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

/** The registration entry is the platform's own origin with the register redirect. */
function registerUrl(apiBaseUrl: string): string {
  if (apiBaseUrl === '') return ''
  const separator = apiBaseUrl.includes('?') ? '&' : '?'
  return `${apiBaseUrl}${separator}redirect=register`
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
    library, installed, install, uninstall, network, setNetwork, remembered, saveRemembered,
  } = props
  const [auth, setAuth] = useState<AuthState>({ phase: 'checking' })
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
  const [query, setQuery] = useState('')

  const expire = useCallback((): void => {
    setAuth({ phase: 'signed-out', notice: strings.sessionExpired })
    setCatalog(undefined)
    setInstalledList([])
    setAgentSpace(false)
  }, [strings])

  const load = useCallback(async (): Promise<void> => {
    setBusy(true)
    setMessage(undefined)
    try {
      const [libraryResult, installedResult] = await Promise.all([library(), installed()])
      setCatalog(toLibrary(libraryResult))
      setInstalledList(installedResult.skills)
    } catch (error) {
      if (isUnauthorized(error)) {
        expire()
        return
      }
      setMessage(failure(error, strings.failed))
    } finally {
      setBusy(false)
    }
  }, [library, installed, strings, expire])

  // Detect the linked platform account once per section mount; the host keeps
  // the tokens, so only its answer decides which face to show.
  useEffect(() => {
    let live = true
    void account().then((current) => {
      if (!live) return
      setAuth(current.linked
        ? { phase: 'signed-in', email: current.email ?? '' }
        : { phase: 'signed-out' })
    }, (error: unknown) => {
      if (!live) return
      setAuth({ phase: 'signed-out', notice: failure(error, strings.failed).text })
    })
    return () => { live = false }
  }, [account, strings])

  // A completed sign-in is the only moment the library and the organization's
  // AgentSpace entitlement are worth asking for.
  useEffect(() => {
    if (auth.phase !== 'signed-in') return
    void load()
    let live = true
    void agentSpaceEnabled().then((enabled) => {
      if (live) setAgentSpace(enabled)
    }, () => {
      if (live) setAgentSpace(false)
    })
    return () => { live = false }
  }, [auth, load, agentSpaceEnabled])

  // Prefill from the Host before showing the form, so a remembered account
  // never flashes empty first. A missing route only costs the convenience.
  const openLogin = async (): Promise<void> => {
    setLoginError(undefined)
    // The registration link follows the origin the store actually signs in
    // against, runtime override included.
    const [saved, current] = await Promise.allSettled([remembered(), network()])
    if (saved.status === 'fulfilled') {
      setEmail(saved.value.email)
      setPassword(saved.value.password)
      setRemember(saved.value.password !== '')
    } else {
      setRemember(false)
    }
    setSignUpHref(current.status === 'fulfilled' ? registerUrl(current.value.apiBaseUrl) : '')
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
      try {
        await saveRemembered(remember, address, password)
      } catch {
        // The session is already established; the checkbox keeps its value.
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
      setSignUpHref(registerUrl(view.apiBaseUrl))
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
      setAgentSpace(false)
      setQuery('')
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
    setMessage(undefined)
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
      setBusy(false)
    }
  }

  const uninstallRow = async (slug: string): Promise<void> => {
    setBusy(true)
    setMessage(undefined)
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
      setBusy(false)
    }
  }

  const rows = toRows(catalog ?? [], installedList)
  const needle = query.trim().toLowerCase()
  // Filtering stays client-side: the library is one page of the catalog, so
  // the search narrows what was loaded rather than querying the platform.
  const visible = needle === '' ? rows : rows.filter(row => matches(row, needle))

  return (
    <section className={css.section} aria-label={strings.title}>
      <div className={css.heading}>
        <div className={css.headingText}>
          <h2 className={css.title}>{strings.title}</h2>
          <p className={css.intro}>{strings.intro}</p>
        </div>
        {auth.phase === 'signed-in' && agentSpace
          ? (
            <button className={css.secondaryButton} type="button" disabled={busy}
              title={strings.agentSpaceHint}
              onClick={() => { void openAgentSpacePage() }}>{strings.agentSpace}</button>
          )
          : null}
      </div>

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

            <div className={css.listBar}>
              <input className={css.search} type="search" value={query}
                placeholder={strings.search} aria-label={strings.search}
                disabled={catalog === undefined}
                onChange={event => setQuery(event.target.value)} />
              <button className={css.secondaryButton} type="button" disabled={busy}
                onClick={() => { void load() }}>{strings.refresh}</button>
            </div>

            {catalog === undefined
              ? (message === undefined ? <p className={css.empty}>{strings.working}</p> : null)
              : visible.length === 0
                ? <p className={css.empty}>{needle === '' ? strings.empty : strings.noMatches}</p>
                : (
                  <ul className={css.rows}>
                    {visible.map((row) => {
                      const badge = row.installed === undefined
                        ? (row.purchased ? null : strings.purchaseRequired)
                        : strings.badgeInstalled
                      const installable = row.purchased && row.id !== '' && row.version !== ''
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
                                  onClick={() => { void installRow(row) }}>{strings.install}</button>
                              )
                              : (
                                <button className={rowButtonClass} type="button" disabled={busy}
                                  onClick={() => { void uninstallRow(row.slug) }}>{strings.uninstall}</button>
                              )}
                          </div>
                        </li>
                      )
                    })}
                  </ul>
                )}

            {message === undefined
              ? null
              : (
                <p className={`${css.message} ${message.tone === 'success' ? css.messageSuccess : css.messageError}`}
                  role={message.tone === 'error' ? 'alert' : 'status'}>
                  {message.text}
                </p>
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
          <label className={css.checkRow}>
            <input type="checkbox" checked={remember} disabled={loggingIn}
              onChange={event => toggleRemember(event.target.checked)} />
            <span>{strings.rememberCredentials}</span>
          </label>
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
    </section>
  )
}
