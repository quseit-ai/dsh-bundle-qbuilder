import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import { SkillStudioIcon } from './SkillStudioIcon.tsx'
import { SkillStudioPage, type StudioInjected } from './SkillStudioPage.tsx'
import { en, zh, type StudioKey } from './locales.ts'

export const inject = ['slots', 'locale']

const NS = 'dshx.skill-studio'
const PANEL_ID = 'skill-studio' as MainPanelId

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap { 'dshx.skill-studio': StudioKey }
}

/**
 * The studio's browser half. The enablement glue mounts this child plugin only
 * while the `quseit-skill-studio` row is enabled.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { en, zh }), 'dshx-studio: dictionaries')
  const t = ctx.locale.bind(NS)
  const strings = Object.defineProperties({} as StudioInjected['strings'], Object.fromEntries(
    (Object.keys(en) as StudioKey[]).map(key => [key, { enumerable: true, get: () => t(key) }]),
  ))
  const injected: StudioInjected = { strings }

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: PANEL_ID,
    locale: NS,
    inject: () => injected,
  }, SkillStudioPage))

  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: PANEL_ID,
    order: 15,
    locale: NS,
    label: () => t('panel'),
  }, SkillStudioIcon))
}
