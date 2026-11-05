import { COVERAGE_KEYS, type Coverage } from '../../shared/coverage.ts'
import type { StudioKey } from './locales.ts'
import css from './CoveragePanel.module.css'

export interface CoveragePanelInjected {
  coverage: Coverage
  strings: Record<StudioKey, string>
}

const LABEL_KEYS: Record<(typeof COVERAGE_KEYS)[number], StudioKey> = {
  problem: 'coverageProblem',
  triggers: 'coverageTriggers',
  workflow: 'coverageWorkflow',
  environment: 'coverageEnvironment',
  quality: 'coverageQuality',
}

const STATUS_KEYS = {
  unmentioned: 'statusUnmentioned',
  partial: 'statusPartial',
  ai_inferred: 'statusAiInferred',
  confirmed: 'statusConfirmed',
} as const

/** Five dimension cards with status colour and a progress bar. */
export function CoveragePanel({ coverage, strings }: CoveragePanelInjected) {
  const covered = COVERAGE_KEYS.filter(key => coverage[key].status !== 'unmentioned').length
  return (
    <aside className={css.panel} aria-label={strings.coverage}>
      <div className={css.head}>
        <span className={css.title}>{strings.coverage}</span>
        <span className={css.count}>{covered}/5</span>
      </div>
      <div className={css.bar}><span style={{ width: `${String((covered / 5) * 100)}%` }} /></div>
      <ul className={css.list}>
        {COVERAGE_KEYS.map((key) => {
          const dimension = coverage[key]
          return (
            <li key={key} className={`${css.row} ${css[dimension.status] ?? ''}`}>
              <span className={css.dot} aria-hidden="true" />
              <span className={css.label}>{strings[LABEL_KEYS[key]]}</span>
              <span className={css.status}>{strings[STATUS_KEYS[dimension.status]]}</span>
              {dimension.summary === '' ? null : <p className={css.summary}>{dimension.summary}</p>}
            </li>
          )
        })}
      </ul>
    </aside>
  )
}
