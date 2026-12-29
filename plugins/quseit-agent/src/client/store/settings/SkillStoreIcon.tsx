import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'

type IconProps = PropsRuntime<'sidebar.panellist'>

/**
 * Sidebar glyph for the store panel: a small shopping bag.
 * @param props - requested square edge and selection state.
 * @returns the icon.
 */
export function SkillStoreIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4.5 8.5h15l-1 11h-13z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M8.5 8.5V6.8a3.5 3.5 0 0 1 7 0v1.7" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
