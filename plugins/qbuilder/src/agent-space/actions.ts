/**
 * Push-to-AgentSpace action shared by the model-facing tool and the human
 * `/quseit-skill-publish-to-space` command. The caller owns consent: the tool
 * raises the harness approval card, while the command's `--yes` flag is the
 * human gesture. This module never touches the approval service — a command
 * runs outside a turn, where `approval.request()` is unavailable.
 */

import {
  resolveLocalSkill,
  SaasError,
  type LocalSkillCatalog,
  type PackOverrides,
} from '../skill-pack/index.ts'
import { ContentChangedError, type LocalPreview, type PushOutcome } from './push.ts'

/** The AgentSpace internals the chat surfaces share with the HTTP routes. */
export interface AgentSpaceToolsDeps {
  readonly previewLocal: (dir: string, overrides?: PackOverrides) => Promise<LocalPreview>
  readonly pushLocal: (
    dir: string,
    previewHash: string,
    overrides?: PackOverrides,
    signal?: AbortSignal,
  ) => Promise<PushOutcome>
}

/**
 * Canonical result value of the push surface's every action. A type alias (not
 * an interface) so the tool schema's `Record<string, JsonValue>` accepts it
 * through the implicit index-signature rule.
 */
export type PushResult = {
  action: string
  ok: boolean
  skill?: { name: string; slug: string; version: string }
  preview?: { fileCount: number; totalBytes: number; zipBytes: number; sha256: string; files: string[] }
  pushed?: { slug: string; version: string; status: string }
  cancelled?: boolean
  error?: string
  note?: string
}

/** The agent and cancellation slice a push runs on. */
export interface AgentSpaceActionExec {
  readonly agent?: object
  readonly signal: AbortSignal
}

/** One push request, independent of who issued it. */
export interface AgentSpaceActionInput {
  readonly action: 'preview' | 'push'
  /** Frontmatter name or directory name of the local skill. */
  readonly skill: string
  readonly slug?: string
  readonly version?: string
  /**
   * Raised before the upload. Absent = the caller has already collected
   * consent (a human-typed command line).
   */
  readonly confirm?: (preview: LocalPreview) => Promise<AgentSpaceActionVerdict>
}

/** The caller's verdict on one confirmation question. */
export type AgentSpaceActionVerdict =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly message: string }

/** Turn any failure into a user/model-facing error string (never paths or headers). */
export function describeError(error: unknown): string {
  if (error instanceof ContentChangedError) {
    return 'The skill changed after preview, so nothing was pushed. Preview it again and show the user the new '
      + 'metadata before pushing.'
  }
  if (error instanceof SaasError) {
    if (error.status === 401) {
      return 'No AgentSpace account is linked. Ask the user to sign in to the skill store in settings, then retry.'
    }
    if (error.code === 'aas_not_enabled') {
      return 'AgentSpace is not enabled for this organization, so nothing was pushed. The user must enable it in '
        + 'the AgentSpace configuration before retrying.'
    }
    return `${error.code}: ${error.message}`
  }
  return error instanceof Error ? error.message : String(error)
}

/** The archive summary both actions report. */
function previewView(preview: LocalPreview): NonNullable<PushResult['preview']> {
  return {
    fileCount: preview.files.length,
    totalBytes: preview.totalBytes,
    zipBytes: preview.zipBytes,
    sha256: preview.sha256,
    files: [...preview.files],
  }
}

/**
 * Preview or push one locally-authored skill into the private AgentSpace
 * library.
 * @param ctx - skill registry and working-directory services.
 * @param deps - push internals shared with the HTTP routes.
 * @param input - the requested action and its metadata overrides.
 * @param exec - the calling agent (when any) and cancellation.
 * @returns the canonical result value; failures are `ok: false`, never thrown.
 */
export async function pushAgentSpaceAction(
  ctx: LocalSkillCatalog,
  deps: AgentSpaceToolsDeps,
  input: AgentSpaceActionInput,
  exec: AgentSpaceActionExec,
): Promise<PushResult> {
  const overrides: PackOverrides = {}
  if (input.slug !== undefined && input.slug !== '') overrides.slug = input.slug
  if (input.version !== undefined && input.version !== '') overrides.version = input.version
  try {
    const located = await resolveLocalSkill(ctx, exec, input.skill)
    if (located.status === 'error') return { action: input.action, ok: false, error: located.message }

    const preview = await deps.previewLocal(located.skill.dir, overrides)
    if (input.action === 'preview') {
      return {
        action: input.action,
        ok: true,
        skill: {
          name: preview.manifest.name,
          slug: preview.manifest.slug,
          version: preview.manifest.version,
        },
        preview: previewView(preview),
        note: 'Dry-run only; it targets the user\'s PRIVATE AgentSpace library (no review). To upload, call '
          + 'action=\'push\' — an in-app confirmation card asks the user directly.',
      }
    }

    const verdict = input.confirm === undefined
      ? { allowed: true as const }
      : await input.confirm(preview)
    if (!verdict.allowed) {
      return { action: input.action, ok: false, cancelled: true, error: verdict.message }
    }
    const pushed = await deps.pushLocal(located.skill.dir, preview.sha256, overrides, exec.signal)
    return {
      action: input.action,
      ok: true,
      skill: {
        name: pushed.manifest.name,
        slug: pushed.manifest.slug,
        version: pushed.manifest.version,
      },
      pushed: {
        slug: pushed.manifest.slug,
        version: pushed.manifest.version,
        status: pushed.status,
      },
      note: 'The skill is now in the user\'s private AgentSpace library. It did NOT go to the organization '
        + 'store and is not waiting for review. Read the stored metadata back to the user and confirm it is '
        + 'what they intended.',
    }
  } catch (error) {
    return { action: input.action, ok: false, error: describeError(error) }
  }
}
