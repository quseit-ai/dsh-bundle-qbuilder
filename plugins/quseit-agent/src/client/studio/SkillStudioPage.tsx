import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { createStudioState } from './state.ts'
import { CoveragePanel } from './CoveragePanel.tsx'
import type { StudioKey } from './locales.ts'
import css from './SkillStudioPage.module.css'

export interface StudioInjected {
  strings: Record<StudioKey, string>
}

type PageProps = PropsRuntime<'main'> & InjectFace<StudioInjected>

/**
 * Studio main panel. The chat column and compile flow are wired in the next
 * task; this shell fixes the geometry and mounts the coverage rail.
 */
export function SkillStudioPage({ strings }: PageProps) {
  const state = createStudioState(strings.welcome)
  return (
    <section className={css.page} aria-label={strings.title}>
      <header className={css.header}>
        <div>
          <h1 className={css.title}>{strings.title}</h1>
          <p className={css.intro}>{strings.intro}</p>
        </div>
      </header>
      <div className={css.body}>
        <div className={css.chat}>
          <p className={css.placeholder}>{strings.placeholder}</p>
        </div>
        <CoveragePanel coverage={state.coverage} strings={strings} />
      </div>
    </section>
  )
}
