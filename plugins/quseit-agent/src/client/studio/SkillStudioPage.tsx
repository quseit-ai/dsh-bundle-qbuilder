import { useEffect, useState } from 'react'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { ChatView } from './ChatView.tsx'
import { CoveragePanel } from './CoveragePanel.tsx'
import type { CompileReportInjected } from './CompileReport.tsx'
import { useStudio } from './useStudio.ts'
import type { StudioKey } from './locales.ts'
import css from './SkillStudioPage.module.css'

export interface StudioInjected {
  strings: Record<StudioKey, string>
}

type PageProps = PropsRuntime<'main'> & InjectFace<StudioInjected>

/**
 * Studio main panel: chat column with the inline compile report, coverage
 * rail, and the header's compile action. Compile progress and results are
 * messages in the flow — the panel opens no dialog.
 */
export function SkillStudioPage({ strings }: PageProps) {
  const studio = useStudio(strings)
  // A rejected product is hand-editable inline; retrying submits it as `content`.
  const [edited, setEdited] = useState('')
  useEffect(() => { setEdited(studio.rawProduct ?? '') }, [studio.rawProduct])

  const report: CompileReportInjected | null = studio.compiling
    || studio.compiled !== undefined
    || studio.compileError !== undefined
    ? {
        steps: studio.steps,
        error: studio.compileError,
        conflict: studio.conflict,
        rawProduct: studio.rawProduct,
        compiled: studio.compiled,
        edited,
        strings,
        onEdit: setEdited,
        onRetry: () => { void studio.compile(false, edited) },
        onOverwrite: () => { void studio.compile(true) },
        onDismiss: studio.dismissCompiled,
      }
    : null

  return (
    <section className={css.page} aria-label={strings.title}>
      <header className={css.header}>
        <div className={css.headingText}>
          <h1 className={css.title}>{strings.title}</h1>
          <p className={css.intro}>{strings.intro}</p>
        </div>
        <button
          className={css.compile}
          type="button"
          disabled={studio.state.sending || studio.compiling || studio.state.messages.length < 2}
          onClick={() => { void studio.compile() }}
        >
          {studio.compiling ? strings.compiling : strings.compile}
        </button>
      </header>
      <div className={css.body}>
        <ChatView
          state={studio.state}
          draft={studio.draft}
          setDraft={studio.setDraft}
          active={studio.state.active}
          report={report}
          sending={studio.state.sending}
          strings={strings}
          onDraftFollowup={studio.draftFollowup}
          onSend={(text) => { void studio.send(text) }}
          onAnswer={(text) => { void studio.answer(text) }}
          onSkip={studio.skip}
        />
        <CoveragePanel coverage={studio.state.coverage} strings={strings} />
      </div>
    </section>
  )
}
