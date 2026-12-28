/**
 * Publish-to-store action shared by the model-facing tool and the human
 * `/quseit-skill-publish-to-hub` command. The caller owns consent: the tool
 * raises the harness approval card, while the command's `--yes` flag is the
 * human gesture. This module never touches the approval service — a command
 * runs outside a turn, where `approval.request()` is unavailable.
 */

import {
  resolveLocalSkill,
  type LocalSkillCatalog,
  type PackOverrides,
  type SaasClient,
  type SkillManifest,
} from '../skill-pack/index.ts'
import type { Installation, PluginInstallation } from './spec.ts'
import type { BackendId, StoreCapabilities } from './backends.ts'
import type { PluginManifest } from './plugin-pack.ts'
import { describeError } from './errors.ts'

/** What `installSkill` returns; mirrors the `POST /api/skills/install` body. */
export interface StoreInstallResult {
  readonly installed: string
  readonly version: string
  readonly sha256: string
}

/** What `previewSkill` returns; mirrors the `POST /api/skills/preview` body. */
export interface StorePreview {
  readonly manifest: SkillManifest
  readonly files: readonly string[]
  readonly sha256: string
  readonly totalBytes: number
  readonly zipBytes: number
}

/** What `publishSkill` returns; mirrors the `POST /api/skills/publish` body. */
export interface StorePublishResult {
  readonly skillId: string
  readonly version: string
  readonly sha256: string
  readonly status: string
  readonly kind?: 'SKILL' | 'PLUGIN'
  readonly pluginType?: 'DSH' | 'QBUILDER'
}

export interface StorePluginPreview {
  manifest: PluginManifest
  files: string[]
  sha256: string
  totalBytes: number
  zipBytes: number
}

export interface StorePluginInstallResult {
  installed: string
  version: string
  sha256: string
  plugin: PluginInstallation
  restartRequired: boolean
}

/** The store internals the chat surfaces share with the HTTP routes. */
export interface StoreToolsDeps {
  readonly client: SaasClient
  /** Signed-in account email for the confirmation cards; `null` when linked indirectly. */
  readonly email: () => string | null
  readonly marketLibrary?: (kind: 'SKILL' | 'PLUGIN', signal?: AbortSignal) => Promise<unknown>
  readonly backendId?: () => BackendId
  readonly capabilities?: () => StoreCapabilities
  readonly previewSkill: (dir: string, overrides?: PackOverrides) => Promise<StorePreview>
  readonly publishSkill: (
    dir: string,
    previewHash: string,
    overrides?: PackOverrides,
    signal?: AbortSignal,
  ) => Promise<StorePublishResult>
  readonly submitReviewSkill?: (slug: string, signal?: AbortSignal) => Promise<StorePublishResult>
  readonly installSkill: (id: string, version: string, signal?: AbortSignal) => Promise<StoreInstallResult>
  readonly uninstallSkill: (slug: string) => Promise<void>
  readonly installedRecords: () => Promise<readonly Installation[]>
  readonly previewPlugin?: (dir: string) => Promise<StorePluginPreview>
  readonly publishPlugin?: (
    dir: string,
    previewHash: string,
    category?: string,
    signal?: AbortSignal,
  ) => Promise<StorePublishResult>
  readonly installedPlugins?: () => Promise<readonly PluginInstallation[]>
  readonly installPlugin?: (
    id: string,
    version: string,
    signal?: AbortSignal,
  ) => Promise<StorePluginInstallResult>
  readonly uninstallPlugin?: (slug: string) => Promise<void>
}

/**
 * Canonical result value of the publish surface's every action. A type alias
 * (not an interface) so the tool schema's `Record<string, JsonValue>` accepts
 * it through the implicit index-signature rule.
 */
export type PublishResult = {
  action: string
  ok: boolean
  skill?: { name: string; slug: string; version: string }
  preview?: { fileCount: number; totalBytes: number; zipBytes: number; sha256: string; files: string[] }
  published?: { skillId: string; version: string; status: string; sha256: string; kind?: string; pluginType?: string }
  cancelled?: boolean
  error?: string
  note?: string
}

/** The agent and cancellation slice a publish runs on. */
export interface StoreActionExec {
  readonly agent?: object
  readonly signal: AbortSignal
}

/** What a changing action asks the caller to confirm before it happens. */
export type StoreActionConfirmRequest =
  | { readonly kind: 'publish'; readonly preview: StorePreview }
  | { readonly kind: 'review'; readonly manifest: SkillManifest }

/** The caller's verdict on one confirmation question. */
export type StoreActionVerdict =
  | { readonly allowed: true }
  | { readonly allowed: false; readonly message: string }

/** One publish request, independent of who issued it. */
export interface StoreActionInput {
  readonly action: 'preview' | 'publish' | 'submit_review'
  /** Frontmatter name or directory name of the local skill. */
  readonly skill: string
  readonly slug?: string
  readonly version?: string
  /**
   * Raised before an upload or a review submission. Absent = the caller has
   * already collected consent (a human-typed command line).
   */
  readonly confirm?: (request: StoreActionConfirmRequest) => Promise<StoreActionVerdict>
}

/** Pack overrides from the optional slug/version pair. */
function overridesOf(input: StoreActionInput): PackOverrides {
  const overrides: PackOverrides = {}
  if (input.slug !== undefined && input.slug !== '') overrides.slug = input.slug
  if (input.version !== undefined && input.version !== '') overrides.version = input.version
  return overrides
}

/**
 * Preview, upload, or re-submit one locally-authored skill.
 * @param ctx - skill registry and working-directory services.
 * @param deps - store internals shared with the HTTP routes.
 * @param input - the requested action and its metadata overrides.
 * @param exec - the calling agent (when any) and cancellation.
 * @returns the canonical result value; failures are `ok: false`, never thrown.
 */
export async function publishStoreAction(
  ctx: LocalSkillCatalog,
  deps: StoreToolsDeps,
  input: StoreActionInput,
  exec: StoreActionExec,
): Promise<PublishResult> {
  const overrides = overridesOf(input)
  try {
    const located = await resolveLocalSkill(ctx, exec, input.skill)
    if (located.status === 'error') return { action: input.action, ok: false, error: located.message }

    if (input.action === 'submit_review') {
      // Packing here (rather than reading SKILL.md alone) keeps the slug the
      // archive would carry, including any --slug/--version overrides.
      const manifest = (await deps.previewSkill(located.skill.dir, overrides)).manifest
      if (deps.submitReviewSkill !== undefined) {
        const verdict = input.confirm === undefined
          ? { allowed: true as const }
          : await input.confirm({ kind: 'review', manifest })
        if (!verdict.allowed) {
          return { action: input.action, ok: false, cancelled: true, error: verdict.message }
        }
        const submitted = await deps.submitReviewSkill(manifest.slug, exec.signal)
        return {
          action: input.action,
          ok: true,
          skill: { name: manifest.name, slug: manifest.slug, version: manifest.version },
          published: { ...submitted },
          note: 'Submitted to the review queue. The platform sends no notification when the review lands; '
            + 'the user can see the state under their submissions in the console.',
        }
      }
      const rows = mineRows(await deps.client.request<unknown>(
        'GET', '/api/v1/skills/mine', undefined, false, exec.signal,
      ))
      const row = rows.find(entry => typeof entry.slug === 'string' && entry.slug === manifest.slug)
      if (row === undefined || typeof row.id !== 'string') {
        return {
          action: input.action,
          ok: false,
          error: `'${manifest.slug}' has no upload on the platform yet — publish it first (action='publish').`,
        }
      }
      const verdict = input.confirm === undefined
        ? { allowed: true as const }
        : await input.confirm({ kind: 'review', manifest })
      if (!verdict.allowed) {
        return { action: input.action, ok: false, cancelled: true, error: verdict.message }
      }
      await deps.client.request(
        'POST', `/api/v1/skills/${encodeURIComponent(row.id)}/submit_review`, {}, true, exec.signal,
      )
      return {
        action: input.action,
        ok: true,
        skill: { name: manifest.name, slug: manifest.slug, version: manifest.version },
        published: { skillId: row.id, version: manifest.version, status: 'IN_REVIEW', sha256: '' },
        note: 'Submitted to the review queue. The platform sends no notification when the review lands; '
          + 'the user can see the state under their submissions in the console.',
      }
    }

    const preview = await deps.previewSkill(located.skill.dir, overrides)
    const skill = {
      name: preview.manifest.name,
      slug: preview.manifest.slug,
      version: preview.manifest.version,
    }
    if (input.action === 'preview') {
      return {
        action: input.action,
        ok: true,
        skill,
        preview: {
          fileCount: preview.files.length,
          totalBytes: preview.totalBytes,
          zipBytes: preview.zipBytes,
          sha256: preview.sha256,
          files: [...preview.files],
        },
        note: 'Dry-run only; it targets the ORG skill store (with review). To upload, call action=\'publish\' '
          + '— an in-app confirmation card asks the user directly.',
      }
    }

    const verdict = input.confirm === undefined
      ? { allowed: true as const }
      : await input.confirm({ kind: 'publish', preview })
    if (!verdict.allowed) {
      return { action: input.action, ok: false, cancelled: true, error: verdict.message }
    }
    const published = await deps.publishSkill(located.skill.dir, preview.sha256, overrides, exec.signal)
    return {
      action: input.action,
      ok: true,
      skill,
      published: { ...published },
      note: `The skill is uploaded and waiting for review (${published.status}) — it is not visible to others yet. `
        + 'Read the stored metadata back to the user and confirm it is what they intended.',
    }
  } catch (error) {
    return { action: input.action, ok: false, error: describeError(error) }
  }
}

/** Minimal `{ items }`/array tolerance for `/api/v1/skills/mine`. */
function mineRows(body: unknown): Array<Record<string, unknown>> {
  const rows = typeof body === 'object' && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>).items
    : body
  if (!Array.isArray(rows)) return []
  return rows.filter((row): row is Record<string, unknown> =>
    typeof row === 'object' && row !== null && !Array.isArray(row))
}
