import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'

type IconProps = PropsRuntime<'sidebar.panellist'>

/**
 * Sidebar glyph for the studio panel: a small spark inside a document outline.
 */
export function SkillStudioIcon({ size }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6 3.5h8l4 4v13H6z" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M14 3.5v4h4" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
      <path d="M12 11v5M9.5 13.5h5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" />
    </svg>
  )
}
