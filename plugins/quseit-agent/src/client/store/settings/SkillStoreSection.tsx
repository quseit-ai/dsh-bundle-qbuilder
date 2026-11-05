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
  agentSpace: string
  agentSpaceHint: string
}

export interface SkillStoreInjected {
  strings: SkillStoreStrings
  /** Sign-up page URL from the brand snapshot; an empty string hides the hint. */
  signUpUrl: string
  account(): Promise<AccountView>
  login(email: string, password: string): Promise<unknown>
  logout(): Promise<unknown>
  agentSpaceEnabled(): Promise<boolean>
  openAgentSpace(): Promise<void>
  library(): Promise<unknown>
  installed(): Promise<{ skills: InstallationView[] }>
  install(id: string, version: string): Promise<unknown>
  uninstall(slug: string): Promise<unknown>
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

/** A store route answers 401 only when the host holds no usable platform account. */
function isUnauthorized(error: unknown): boolean {
  return typeof error === 'object' && error !== null && (error as { status?: unknown }).status === 401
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
    strings, signUpUrl, account, login, logout, agentSpaceEnabled, openAgentSpace,
    library, installed, install, uninstall,
  } = props
  const [auth, setAuth] = useState<AuthState>({ phase: 'checking' })
  const [agentSpace, setAgentSpace] = useState(false)
  const [loginOpen, setLoginOpen] = useState(false)
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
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

  const submitLogin = async (event: FormEvent<HTMLFormElement>): Promise<void> => {
    event.preventDefault()
    const address = email.trim()
    if (address === '' || password === '') return
    setLoggingIn(true)
    setLoginError(undefined)
    try {
      await login(address, password)
      setAuth({ phase: 'signed-in', email: address })
      setLoginOpen(false)
      setPassword('')
    } catch (error) {
      setLoginError(failure(error, strings.loginFailed).text)
    } finally {
      setLoggingIn(false)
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
              onClick={() => { setLoginError(undefined); setLoginOpen(true) }}>{strings.signIn}</button>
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
          {loginError === undefined ? null : <p className={css.loginError} role="alert">{loginError}</p>}
          {signUpUrl === '' ? null : (
            <p className={css.signUpHint}>
              {strings.signUpPrompt}{' '}
              <a className={css.signUpLink} href={signUpUrl} target="_blank" rel="noopener noreferrer">
                {strings.signUp}
              </a>
            </p>
          )}
        </form>
      </Modal>
    </section>
  )
}
