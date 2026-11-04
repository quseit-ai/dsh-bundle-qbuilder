/**
 * The local-skill push pipeline shared by the HTTP route and the chat tool:
 * pack, compare against the preview hash the user approved, upload, then
 * register the version in the caller's private AgentSpace library.
 */

import {
  DEFAULT_LIMITS,
  packSkill,
  SaasError,
  type PackOverrides,
  type SaasClient,
  type SkillManifest,
} from '../skill-pack/index.ts'
import type { Receipt } from './spec.ts'

/** The archive summary a preview and a push both report. */
export interface LocalPreview {
  readonly manifest: SkillManifest
  readonly files: readonly string[]
  readonly sha256: string
  readonly totalBytes: number
  readonly zipBytes: number
}

/** One completed push, as stored in the receipts table. */
export interface PushOutcome extends LocalPreview {
  readonly status: string
}

/** The services a push needs: the platform client and the receipt table. */
export interface PushDeps {
  readonly client: SaasClient
  readonly receipts: { put(key: string, value: Receipt): Promise<void> }
}

/** The skill directory changed between preview and an approved push. */
export class ContentChangedError extends Error {
  constructor() {
    super('The skill changed after preview; preview it again before pushing.')
  }
}

/**
 * Pack a skill directory without touching the network.
 * @param dir - skill root directory.
 * @param overrides - slug and version replacements.
 * @returns the archive summary.
 */
export async function previewLocalSkill(dir: string, overrides: PackOverrides = {}): Promise<LocalPreview> {
  const packed = await packSkill(dir, DEFAULT_LIMITS, overrides)
  return {
    manifest: packed.manifest,
    files: packed.files,
    sha256: packed.sha256,
    totalBytes: packed.totalBytes,
    zipBytes: packed.zip.byteLength,
  }
}

/**
 * Push one skill directory into the private AgentSpace library.
 *
 * The archive is rebuilt and compared with the hash the user saw on the
 * confirmation card, so an edit between preview and approval refuses instead of
 * pushing bytes nobody reviewed.
 * @param deps - platform client and receipt table.
 * @param dir - skill root directory.
 * @param previewHash - `sha256` the preview reported.
 * @param overrides - slug and version replacements.
 * @param signal - caller cancellation.
 * @returns the pushed version and its stored receipt status.
 * @throws {ContentChangedError} when the archive differs from the preview.
 */
export async function pushLocalSkill(
  deps: PushDeps,
  dir: string,
  previewHash: string,
  overrides: PackOverrides = {},
  signal?: AbortSignal,
): Promise<PushOutcome> {
  const packed = await packSkill(dir, DEFAULT_LIMITS, overrides)
  if (packed.sha256 !== previewHash) throw new ContentChangedError()
  const uploadId = await deps.client.upload(
    `${packed.manifest.slug}-${packed.manifest.version}.zip`,
    packed.zip,
    packed.sha256,
    signal,
  )
  const payload = {
    upload_id: uploadId,
    slug: packed.manifest.slug,
    name: packed.manifest.name,
    version: packed.manifest.version,
    description: packed.manifest.description,
  }
  let pushed: { status?: string } | undefined
  const idempotencyKey = crypto.randomUUID()
  try {
    pushed = await deps.client.request<{ status?: string }>(
      'POST', '/api/v1/aas/skills/push-local', payload, idempotencyKey, signal,
    )
  } catch (error) {
    // One retry keeps the same idempotency key, so a lost response cannot
    // create a second version.
    if (!(error instanceof SaasError) || error.status !== 502) throw error
    pushed = await deps.client.request<{ status?: string }>(
      'POST', '/api/v1/aas/skills/push-local', payload, idempotencyKey, signal,
    )
  }
  const receipt: Receipt = {
    slug: packed.manifest.slug,
    version: packed.manifest.version,
    sha256: packed.sha256,
    pushedAt: Date.now(),
    status: pushed.status ?? 'pushed',
  }
  await deps.receipts.put(receipt.slug, receipt)
  return {
    manifest: packed.manifest,
    files: packed.files,
    sha256: packed.sha256,
    totalBytes: packed.totalBytes,
    zipBytes: packed.zip.byteLength,
    status: receipt.status,
  }
}
