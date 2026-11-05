import { useEffect, useRef } from 'react'
import type { FormEvent, KeyboardEvent } from 'react'
import { CompileReport, type CompileReportInjected } from './CompileReport.tsx'
import { FollowupCard } from './FollowupCard.tsx'
import type { StudioKey } from './locales.ts'
import type { FollowupRequest, StudioState } from './state.ts'
import css from './ChatView.module.css'

export interface ChatViewInjected {
  state: StudioState
  draft: string
  setDraft(value: string): void
  active: FollowupRequest | null
  /** The compile run shown inline as a message; null before the first compile. */
  report: CompileReportInjected | null
  sending: boolean
  strings: Record<StudioKey, string>
  onDraftFollowup(value: string): void
  onSend(text: string): void
  onAnswer(text: string): void
  onSkip(): void
}

/** Bubble stream, the inline compile report, and the composer. */
export function ChatView(props: ChatViewInjected) {
  const { state, draft, setDraft, active, report, sending, strings } = props
  const endRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ block: 'end' })
  }, [state.messages, active, report?.steps, report?.compiled, report?.error])

  const submit = (event: FormEvent<HTMLFormElement>): void => {
    event.preventDefault()
    props.onSend(draft)
  }
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>): void => {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault()
      props.onSend(draft)
    }
  }

  return (
    <div className={css.chat}>
      <div className={css.stream}>
        {state.messages.map(message => (
          <div key={message.id} className={`${css.bubble} ${css[message.role]}${message.streaming ? ` ${css.streaming}` : ''}`}>
            {message.content === '' && message.streaming
              ? <span className={css.typing}>{strings.sending}</span>
              : message.content}
            {message.asks === undefined
              ? null
              : (
                <div className={css.settled}>
                  <span className={css.settledQuestion}>{message.asks.question}</span>
                  <span className={css.settledAnswer}>
                    {message.asks.skipped
                      ? strings.skipped
                      : message.asks.answer ?? ''}
                  </span>
                </div>
              )}
          </div>
        ))}
        {report === null ? null : <CompileReport {...report} />}
        <div ref={endRef} />
      </div>

      {active === null
        ? null
        : (
          <FollowupCard
            request={active}
            strings={strings}
            onChange={props.onDraftFollowup}
            onAnswer={props.onAnswer}
            onSkip={props.onSkip}
          />
        )}

      <form className={css.composer} onSubmit={submit}>
        <div className={css.composerBox}>
          <textarea
            className={css.input}
            rows={2}
            value={draft}
            disabled={sending || active !== null}
            placeholder={strings.placeholder}
            onChange={event => setDraft(event.target.value)}
            onKeyDown={keyDown}
          />
          <button className={css.send} type="submit" disabled={sending || active !== null || draft.trim() === ''}>
            {sending ? strings.sending : strings.send}
          </button>
        </div>
      </form>
    </div>
  )
}
