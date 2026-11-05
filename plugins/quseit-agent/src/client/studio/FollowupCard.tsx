import { useEffect, useState } from 'react'
import type { FollowupRequest } from './state.ts'
import type { StudioKey } from './locales.ts'
import css from './FollowupCard.module.css'

export interface FollowupCardInjected {
  request: FollowupRequest
  strings: Record<StudioKey, string>
  onChange(value: string): void
  onAnswer(text: string): void
  onSkip(): void
}

/**
 * The followup popup seated above the composer, visually mirroring the native
 * question card: title row, question, answer box, answer/skip actions.
 */
export function FollowupCard(props: FollowupCardInjected) {
  const { request, strings } = props
  const [value, setValue] = useState(request.draft)

  useEffect(() => { setValue(request.draft) }, [request.cardId, request.draft])

  return (
    <div className={css.card} role="group" aria-label={strings.followup}>
      <div className={css.head}>
        <span className={css.badge}>{strings.followup}</span>
        <span className={css.dimension}>
          {request.dimension === null ? '' : strings[`coverage${capitalise(request.dimension)}` as StudioKey]}
        </span>
      </div>
      <p className={css.question}>{request.question}</p>
      <textarea
        className={css.input}
        rows={2}
        autoFocus
        value={value}
        placeholder={strings.followupPlaceholder}
        onChange={(event) => {
          setValue(event.target.value)
          props.onChange(event.target.value)
        }}
      />
      <div className={css.actions}>
        <button className={css.secondary} type="button" onClick={props.onSkip}>{strings.skip}</button>
        <button
          className={css.primary}
          type="button"
          disabled={value.trim() === ''}
          onClick={() => props.onAnswer(value)}
        >{strings.answer}</button>
      </div>
    </div>
  )
}

function capitalise(key: string): string {
  return key.charAt(0).toUpperCase() + key.slice(1)
}
