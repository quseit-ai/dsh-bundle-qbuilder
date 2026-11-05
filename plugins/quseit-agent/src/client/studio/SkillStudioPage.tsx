import { useEffect, useState } from 'react'
import { Modal } from '@deepseek-ai/dsh-client-ui-primitives'
import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { ChatView } from './ChatView.tsx'
import { CoveragePanel } from './CoveragePanel.tsx'
import { useStudio } from './useStudio.ts'
import type { StudioKey } from './locales.ts'
import css from './SkillStudioPage.module.css'

export interface StudioInjected {
  strings: Record<StudioKey, string>
}

type PageProps = PropsRuntime<'main'> & InjectFace<StudioInjected>

/**
 * Studio main panel: chat column, followup seat, coverage rail, and the
 * compile result dialog.
 */
export function SkillStudioPage({ strings }: PageProps) {
  const studio = useStudio(strings)
  // The trail appears as soon as compile starts and stays for the result dialog.
  const showSteps = studio.compiling || studio.compiled !== undefined || studio.compileError !== undefined
  // A rejected product is hand-editable; retrying submits it as `content`.
  const [edited, setEdited] = useState('')
  useEffect(() => { setEdited(studio.rawProduct ?? '') }, [studio.rawProduct])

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
          steps={showSteps ? studio.steps : null}
          compileError={studio.compileError}
          sending={studio.state.sending}
          strings={strings}
          onDraftFollowup={studio.draftFollowup}
          onSend={(text) => { void studio.send(text) }}
          onAnswer={(text) => { void studio.answer(text) }}
          onSkip={studio.skip}
        />
        <CoveragePanel coverage={studio.state.coverage} strings={strings} />
      </div>

      <Modal
        open={studio.compiled !== undefined || studio.compileError !== undefined}
        onClose={() => { studio.dismissCompiled() }}
        title={studio.compileError === undefined ? strings.compiled : strings.compileFailed}
        description={studio.compileError ?? strings.compiledHint}
        closeLabel={strings.close}
        footer={(
          <>
            {studio.rawProduct !== undefined
              ? (
                <button className={css.secondary} type="button"
                  onClick={() => { void studio.compile(false, edited) }}>{strings.retry}</button>
              )
              : null}
            {studio.conflict
              ? (
                <button className={css.secondary} type="button"
                  onClick={() => { void studio.compile(true) }}>{strings.overwrite}</button>
              )
              : null}
            <button className={css.secondary} type="button" onClick={() => { studio.dismissCompiled() }}>
              {strings.close}
            </button>
          </>
        )}
      >
        {studio.compiled === undefined ? null : (
          <div className={css.result}>
            <code className={css.path}>{studio.compiled.path}</code>
            <pre className={css.preview}>{studio.compiled.content}</pre>
          </div>
        )}
        {studio.rawProduct === undefined ? null : (
          <textarea
            className={css.editor}
            rows={14}
            value={edited}
            aria-label={strings.retryWithEdit}
            onChange={event => setEdited(event.target.value)}
          />
        )}
      </Modal>
    </section>
  )
}
