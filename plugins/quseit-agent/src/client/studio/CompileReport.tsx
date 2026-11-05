import { CompileSteps, type CompileStep, type StepStatus } from './CompileSteps.tsx'
import type { CompiledResult } from './useStudio.ts'
import type { StudioKey } from './locales.ts'
import css from './CompileReport.module.css'

export interface CompileReportInjected {
  steps: Record<CompileStep, StepStatus>
  error?: string
  conflict: boolean
  rawProduct?: string
  compiled?: CompiledResult
  edited: string
  strings: Record<StudioKey, string>
  onEdit(value: string): void
  onRetry(): void
  onOverwrite(): void
  onDismiss(): void
}

/**
 * The compile run rendered as one message in the chat flow: the three-step
 * trail, the written path, a collapsible SKILL.md preview, and — when the
 * product was rejected — an inline editor with retry/overwrite actions.
 */
export function CompileReport(props: CompileReportInjected) {
  const { steps, error, conflict, rawProduct, compiled, edited, strings } = props
  const title = compiled !== undefined
    ? strings.compiled
    : error !== undefined ? strings.compileFailed : strings.compiling

  return (
    <div className={css.report} role="status">
      <div className={css.head}>
        <span className={css.badge}>{title}</span>
        <button className={css.dismiss} type="button" onClick={props.onDismiss}>{strings.close}</button>
      </div>
      <CompileSteps steps={steps} error={error} strings={strings} />

      {compiled === undefined ? null : (
        <div className={css.result}>
          <code className={css.path}>{compiled.path}</code>
          <p className={css.hint}>{strings.compiledHint}</p>
          <details className={css.details}>
            <summary className={css.summary}>{strings.viewContent}</summary>
            <pre className={css.preview}>{compiled.content}</pre>
          </details>
        </div>
      )}

      {rawProduct === undefined ? null : (
        <div className={css.result}>
          <p className={css.hint}>{strings.retryWithEdit}</p>
          <textarea
            className={css.editor}
            rows={12}
            value={edited}
            aria-label={strings.retryWithEdit}
            onChange={event => props.onEdit(event.target.value)}
          />
          <div className={css.actions}>
            <button className={css.primary} type="button" onClick={props.onRetry}>{strings.retry}</button>
            {conflict
              ? <button className={css.primary} type="button" onClick={props.onOverwrite}>{strings.overwrite}</button>
              : null}
          </div>
        </div>
      )}

      {conflict && rawProduct === undefined ? (
        <div className={css.actions}>
          <button className={css.primary} type="button" onClick={props.onOverwrite}>{strings.overwrite}</button>
        </div>
      ) : null}
    </div>
  )
}
