import type { StudioKey } from './locales.ts'
import css from './CompileSteps.module.css'

export type CompileStep = 'generate' | 'validate' | 'write'
export type StepStatus = 'pending' | 'running' | 'done' | 'error' | 'skipped'

export interface CompileStepsInjected {
  steps: Record<CompileStep, StepStatus>
  error?: string
  strings: Record<StudioKey, string>
}

const ORDER: readonly CompileStep[] = ['generate', 'validate', 'write']
const LABEL_KEYS: Record<CompileStep, StudioKey> = {
  generate: 'generate',
  validate: 'validate',
  write: 'write',
}
const STATUS_KEYS: Record<StepStatus, StudioKey> = {
  pending: 'stepPending',
  running: 'stepRunning',
  done: 'stepDone',
  error: 'stepError',
  skipped: 'stepSkipped',
}

/** The visible generate → validate → write trail shown inside the chat flow. */
export function CompileSteps({ steps, error, strings }: CompileStepsInjected) {
  return (
    <div className={css.steps} role="status">
      {ORDER.map((step) => {
        const status = steps[step]
        return (
          <div key={step} className={`${css.row} ${css[status] ?? ''}`}>
            <span className={css.icon} aria-hidden="true" />
            <span className={css.label}>{strings[LABEL_KEYS[step]]}</span>
            <span className={css.status}>{strings[STATUS_KEYS[status]]}</span>
          </div>
        )
      })}
      {error === undefined ? null : <p className={css.error}>{error}</p>}
    </div>
  )
}
