import type { InjectFace, PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import { SkillStoreSection, type SkillStoreInjected } from './SkillStoreSection.tsx'
import css from './SkillStoreSection.module.css'

type StorePanelProps = PropsRuntime<'main'> & InjectFace<SkillStoreInjected>

/**
 * Main-panel presentation of the store, opened from the sidebar "技能商店"
 * entry: the shared store section inside the scrollable page chrome.
 * @param props - runtime share plus the injected store operations.
 * @returns the store page.
 */
export function SkillStorePanel(props: StorePanelProps) {
  return (
    <div className={css.panel}>
      <SkillStoreSection {...props} />
    </div>
  )
}
