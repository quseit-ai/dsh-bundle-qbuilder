/**
 * Locate one locally-authored, publishable skill in the layered skill
 * registry. Shared by the skill-store and AgentSpace chat tools so both
 * publish surfaces resolve the same catalog view — and the same candidate
 * rules — that a conversation's agent sees.
 */

import { basename, dirname } from 'node:path'

/** One publishable local skill; `slug` is its directory name. */
export interface LocalSkill {
  readonly name: string
  readonly slug: string
  readonly dir: string
}

/** Resolution over the local catalog: found, or an error the model can relay. */
export type LocalSkillResolution =
  | { readonly status: 'found'; readonly skill: LocalSkill }
  | { readonly status: 'error'; readonly message: string }

/** The subset of `SkillSummary` discovery consumes, kept structural for tests. */
export interface LocalSkillCandidate {
  readonly name: string
  readonly path?: string
  readonly provider?: string
  readonly source?: string
}

/**
 * The registry view discovery needs. Both services are optional-shaped:
 * a host without `workingDirectory` still sees agent-scoped user skills, and
 * a registry without layered scopes may still answer the root list.
 */
export interface LocalSkillCatalog {
  readonly skills: {
    list(options?: {
      readonly cwd?: string
      readonly signal?: AbortSignal
      /** Viewing scope (the calling agent); omitted reads the root layer alone. */
      readonly scope?: object
    }): Promise<readonly LocalSkillCandidate[]>
  }
  readonly workingDirectory?: {
    ensure(agent: object, signal?: AbortSignal): Promise<string>
  }
}

/** The agent and cancellation slice of a running tool call. */
export interface LocalSkillExec {
  readonly agent?: object
  readonly signal: AbortSignal
}

/** Provider that owns skills installed from the store. */
const STORE_PROVIDER = 'dshx-skill-store'

/** One resolution against the publishable subset of the catalog. */
type LocalMatch =
  | { readonly status: 'found'; readonly skill: LocalSkill }
  | { readonly status: 'ambiguous'; readonly matches: readonly LocalSkill[] }
  | { readonly status: 'missing' }

/**
 * Resolve a target against publishable local skills: exact name → exact slug →
 * a single substring hit. Multiple hits never guess; the caller lists them so
 * the model asks the user.
 * @param candidates - locally-authored skills.
 * @param target - frontmatter name or directory name.
 */
function matchLocalSkill(candidates: readonly LocalSkill[], target: string): LocalMatch {
  const needle = String(target ?? '').trim()
  if (needle === '') return { status: 'missing' }
  const lowered = needle.toLowerCase()

  const exactName = candidates.filter(skill => skill.name.toLowerCase() === lowered)
  if (exactName.length === 1) return { status: 'found', skill: exactName[0]! }
  if (exactName.length > 1) return { status: 'ambiguous', matches: exactName }

  const exactSlug = candidates.filter(skill => skill.slug.toLowerCase() === lowered)
  if (exactSlug.length === 1) return { status: 'found', skill: exactSlug[0]! }
  if (exactSlug.length > 1) return { status: 'ambiguous', matches: exactSlug }

  const partial = candidates.filter(skill => skill.name.toLowerCase().includes(lowered)
    || skill.slug.toLowerCase().includes(lowered))
  if (partial.length === 1) return { status: 'found', skill: partial[0]! }
  if (partial.length > 1) return { status: 'ambiguous', matches: partial }
  return { status: 'missing' }
}

/**
 * Every locally-authored skill the calling agent can see. Store-installed and
 * bundled skills are excluded (a store skill is re-uploaded through its author,
 * not republished).
 *
 * The registry is layered, and the root layer carries no user or workspace
 * skills: an unscoped `list()` answers with nothing on an install whose skills
 * are discovered per agent. Read the catalog from the same view the `skill`
 * tool uses — this agent's scope plus its working directory.
 * @param ctx - registry and working-directory services.
 * @param exec - the running surface (agent, cancellation).
 * @returns the publishable candidates, in registry order.
 */
export async function listLocalSkills(
  ctx: LocalSkillCatalog,
  exec: LocalSkillExec,
): Promise<LocalSkill[]> {
  const cwd = exec.agent === undefined
    ? undefined
    : await ctx.workingDirectory?.ensure(exec.agent, exec.signal)
  const summaries = await ctx.skills.list({ cwd, signal: exec.signal, scope: exec.agent })
  const candidates: LocalSkill[] = []
  for (const summary of summaries) {
    if (summary.provider === STORE_PROVIDER) continue
    if (summary.source === 'bundled') continue
    if (typeof summary.path !== 'string' || !summary.path.endsWith('SKILL.md')) continue
    candidates.push({ name: summary.name, slug: basename(dirname(summary.path)), dir: dirname(summary.path) })
  }
  return candidates
}

/**
 * Resolve a model-supplied skill name against the local catalog and return
 * the directory to publish.
 * @param ctx - registry and working-directory services.
 * @param exec - the running tool call (agent, cancellation).
 * @param target - frontmatter name or directory name.
 */
export async function resolveLocalSkill(
  ctx: LocalSkillCatalog,
  exec: LocalSkillExec,
  target: string,
): Promise<LocalSkillResolution> {
  const candidates = await listLocalSkills(ctx, exec)
  if (candidates.length === 0) {
    return {
      status: 'error',
      message: 'No locally-authored skills are available to publish on this machine.',
    }
  }
  const resolution = matchLocalSkill(candidates, target)
  if (resolution.status === 'found') return { status: 'found', skill: resolution.skill }
  if (resolution.status === 'ambiguous') {
    const listed = resolution.matches.map(skill => skill.name).slice(0, 8).join(', ')
    return {
      status: 'error',
      message: `'${target}' matches more than one local skill: ${listed}. Ask the user which one they mean.`,
    }
  }
  return {
    status: 'error',
    message: `No local skill matching '${target}' was found. Available: ${candidates.map(skill => skill.name).slice(0, 12).join(', ')}.`,
  }
}
