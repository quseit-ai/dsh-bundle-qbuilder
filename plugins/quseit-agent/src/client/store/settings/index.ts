import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import { SkillStoreSection, type NetworkView, type SkillStoreInjected } from './SkillStoreSection.tsx'
import { en, zh, type SkillStoreKey } from './locales.ts'

export const inject = ['slots', 'locale']

const NS = 'dshx.skill-store'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap { 'dshx.skill-store': SkillStoreKey }
}
const PREFIX = 'api/skills'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(path.startsWith('/') ? path : `${PREFIX}/${path}`, {
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    ...init,
  })
  const body = await response.json().catch(() => ({})) as Record<string, unknown>
  if (!response.ok) {
    const message = typeof body.message === 'string' ? body.message : `The store request failed (${String(response.status)}).`
    const error = new Error(message) as Error & { code?: string; status?: number }
    if (typeof body.error === 'string') error.code = body.error
    error.status = response.status
    throw error
  }
  return body as T
}

/** Narrow the Host's network answer to the two origins the dialog shows. */
function networkView(body: Record<string, unknown>): NetworkView {
  return {
    apiBaseUrl: typeof body.apiBaseUrl === 'string' ? body.apiBaseUrl : '',
    defaultApiBaseUrl: typeof body.defaultApiBaseUrl === 'string' ? body.defaultApiBaseUrl : '',
  }
}

/**
 * Register the skill store settings section. All data operations and copy
 * arrive through the injected face; the component owns form state only.
 * @param ctx - browser plugin context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dshx-store: dictionaries')
  const t = ctx.locale.bind(NS)
  const strings = Object.defineProperties({} as SkillStoreInjected['strings'], Object.fromEntries(
    (Object.keys(en) as SkillStoreKey[]).map(key => [key, { enumerable: true, get: () => t(key) }]),
  ))
  const injected: SkillStoreInjected = {
    strings,
    account: async () => {
      const body = await request<{ linked?: unknown; email?: unknown }>('account')
      return {
        linked: body.linked === true,
        email: typeof body.email === 'string' && body.email !== '' ? body.email : null,
      }
    },
    login: async (email, password) => request('account/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),
    logout: async () => request('account/logout', { method: 'POST' }),
    agentSpaceEnabled: async () => {
      const body = await request<{ enabled?: unknown }>('/api/agent-space/status')
      return body.enabled === true
    },
    openAgentSpace: async () => {
      const ticket = await request<{ url: string }>('/api/agent-space/sso', { method: 'POST', body: '{}' })
      window.open(ticket.url, '_blank', 'noopener,noreferrer')
    },
    library: async () => request('library'),
    installed: async () => request('installed'),
    install: async (id, version) => request('install', {
      method: 'POST',
      body: JSON.stringify({ id, version }),
    }),
    uninstall: async (slug) => request('uninstall', { method: 'POST', body: JSON.stringify({ slug }) }),
    network: async () => networkView(await request<Record<string, unknown>>('network')),
    setNetwork: async (apiBaseUrl) => networkView(await request<Record<string, unknown>>('network', {
      method: 'POST',
      body: JSON.stringify({ apiBaseUrl }),
    })),
    remembered: async () => {
      const body = await request<Record<string, unknown>>('account/remembered')
      return {
        email: typeof body.email === 'string' ? body.email : '',
        password: typeof body.password === 'string' ? body.password : '',
      }
    },
    saveRemembered: async (remember, email, password) => {
      await request('account/remembered', {
        method: 'POST',
        body: JSON.stringify({ remember, email, password }),
      })
    },
  }
  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    // The settings nav rail picks its glyph by section id and falls back to
    // the General gear for unknown ids (SettingsRoot.navIcon in
    // ui-settings-general), so `skills-store` would sit next to General with
    // the same icon. No section can bring its own glyph, so this panel borrows
    // the one mapped id no stock section owns: `archived-sessions` renders the
    // archive-box icon, which reads as a library/store. The other free id,
    // `account`, is disabled by cordis.patch.yml and yields the person glyph;
    // `models`, `agent-presets`, and `plugins` are occupied by real sections.
    // If upstream ever registers an `archived-sessions` section, switch ids.
    id: 'archived-sessions',
    order: 20,
    label: () => t('sectionLabel'),
    inject: () => injected,
  }, SkillStoreSection))
}
