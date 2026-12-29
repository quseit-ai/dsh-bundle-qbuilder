import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import {
  SkillStoreSection,
  type BackendAddressView,
  type BackendView,
  type NetworkView,
  type PluginInstallationView,
  type PluginPreviewView,
  type SkillStoreInjected,
} from './SkillStoreSection.tsx'
import { SkillStoreIcon } from './SkillStoreIcon.tsx'
import { SkillStorePanel } from './SkillStorePanel.tsx'
import { en, zh, type SkillStoreKey } from './locales.ts'

export const inject = ['slots', 'locale']

const NS = 'dshx.skill-store'
const PANEL_ID = 'skill-store' as MainPanelId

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

function addressView(value: unknown): BackendAddressView {
  const source = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
  return {
    apiBaseUrl: typeof source.apiBaseUrl === 'string' ? source.apiBaseUrl : '',
    defaultApiBaseUrl: typeof source.defaultApiBaseUrl === 'string' ? source.defaultApiBaseUrl : '',
    overridden: source.overridden === true,
  }
}

function backendView(body: Record<string, unknown>): BackendView {
  const capabilities = typeof body.capabilities === 'object' && body.capabilities !== null
    ? body.capabilities as Record<string, unknown>
    : {}
  const backend = body.backend === 'skillhub' ? 'skillhub' : 'quseit'
  const addresses = typeof body.addresses === 'object' && body.addresses !== null
    ? body.addresses as Record<string, unknown>
    : {}
  return {
    backend,
    capabilities: {
      backend,
      pricing: capabilities.pricing === true,
      agentSpace: capabilities.agentSpace === true,
      submitReview: capabilities.submitReview === true,
      pluginPublish: capabilities.pluginPublish === true,
      localPluginPublish: capabilities.localPluginPublish === true,
      pluginInstall: capabilities.pluginInstall === true,
    },
    apiBaseUrl: typeof body.apiBaseUrl === 'string' ? body.apiBaseUrl : '',
    overridden: body.overridden === true,
    addresses: {
      quseit: addressView(addresses.quseit),
      skillhub: addressView(addresses.skillhub),
    },
  }
}

function pluginPreviewView(body: Record<string, unknown>): PluginPreviewView {
  const manifestRaw = typeof body.manifest === 'object' && body.manifest !== null ? body.manifest as Record<string, unknown> : {}
  const text = (source: Record<string, unknown>, key: string): string =>
    typeof source[key] === 'string' ? source[key] as string : ''
  return {
    manifest: {
      name: text(manifestRaw, 'name'),
      slug: text(manifestRaw, 'slug'),
      version: text(manifestRaw, 'version'),
      description: text(manifestRaw, 'description'),
      pluginType: text(manifestRaw, 'pluginType') === 'QBUILDER' ? 'QBUILDER' : 'DSH',
    },
    files: Array.isArray(body.files) ? body.files.filter((entry): entry is string => typeof entry === 'string') : [],
    sha256: text(body, 'sha256'),
    totalBytes: typeof body.totalBytes === 'number' ? body.totalBytes : 0,
    zipBytes: typeof body.zipBytes === 'number' ? body.zipBytes : 0,
  }
}

function pluginInstallationView(value: unknown): PluginInstallationView {
  const source = typeof value === 'object' && value !== null ? value as Record<string, unknown> : {}
  const text = (key: string): string => typeof source[key] === 'string' ? source[key] as string : ''
  return {
    backend: source.backend === 'skillhub' ? 'skillhub' : 'quseit',
    id: text('id'),
    slug: text('slug'),
    name: text('name'),
    version: text('version'),
    pluginType: text('pluginType'),
    sha256: text('sha256'),
    installedAt: typeof source.installedAt === 'number' ? source.installedAt : 0,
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
    library: async (kind = 'SKILL') => request(kind === 'PLUGIN' ? 'library?kind=PLUGIN' : 'library'),
    installed: async () => request('installed'),
    install: async (id, version) => request('install', {
      method: 'POST',
      body: JSON.stringify({ id, version }),
    }),
    uninstall: async (slug) => request('uninstall', { method: 'POST', body: JSON.stringify({ slug }) }),
    backend: async () => backendView(await request<Record<string, unknown>>('backend')),
    setBackend: async (backend, apiBaseUrl) => backendView(await request<Record<string, unknown>>('backend', {
      method: 'POST',
      body: JSON.stringify(apiBaseUrl === undefined ? { backend } : { backend, apiBaseUrl }),
    })),
    pluginPreview: async dir => pluginPreviewView(await request<Record<string, unknown>>('plugin-preview', {
      method: 'POST',
      body: JSON.stringify({ dir }),
    })),
    pluginPublish: async (dir, previewHash, category) => request('plugin-publish', {
      method: 'POST',
      body: JSON.stringify({ dir, previewHash, ...(category === undefined || category === '' ? {} : { category }) }),
    }),
    plugins: async () => {
      const body = await request<{ plugins?: unknown }>('plugins')
      return { plugins: Array.isArray(body.plugins) ? body.plugins.map(entry => pluginInstallationView(entry)) : [] }
    },
    pluginInstall: async (id, version) => request('plugin-install', {
      method: 'POST',
      body: JSON.stringify({ id, version }),
    }),
    pluginUninstall: async slug => request('plugin-uninstall', { method: 'POST', body: JSON.stringify({ slug }) }),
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

  // The sidebar navigation entry sits under the studio panel (order 15) and
  // opens the same store surface as a main panel.
  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
    inject: () => injected,
  }, SkillStorePanel))

  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 20,
    locale: NS,
    label: () => t('sectionLabel'),
  }, SkillStoreIcon))
}
