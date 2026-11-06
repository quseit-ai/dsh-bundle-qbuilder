import { existsSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import type { SkillCandidate, SkillDefinition, SkillProvider } from '@deepseek-ai/dsh-skill'
import { load as loadYaml } from 'js-yaml'

/** Registry name of the vendored skill. */
export const META_SKILL_NAME = 'yao-meta-skill'
/** Upstream version recorded in the vendored frontmatter. */
export const META_SKILL_VERSION = '1.1.0'

/**
 * References inlined into the generation prompt, in reading order. The set is
 * deliberately smaller than the vendored `references/` directory: these are
 * the files that shape one SKILL.md, while eval, packaging, governance, and
 * promotion material targets artifacts this stage does not produce.
 */
export const META_SKILL_INLINE_REFERENCES = [
  'skill-engineering-method.md',
  'authoring-discipline.md',
  'skill-ir-method.md',
  'skill-archetypes.md',
  'non-skill-decision-tree.md',
  'output-quality-risk.md',
] as const

export interface MetaSkillFrontmatter {
  name: string
  description: string
  [key: string]: unknown
}

export interface VendoredMetaSkill {
  /** Directory containing `SKILL.md` and `references/`. */
  dir: string
  frontmatter: MetaSkillFrontmatter
  /** The skill body after frontmatter removal, ready for `ctx.skills.register`. */
  content: string
  /** Inline references paired with their file names, missing files omitted. */
  references: { name: string; body: string }[]
}

/**
 * Walk up from a module file to its nearest package root and return the
 * vendored skill directory there. Mirrors the brand resolver: a fixed `../../`
 * works from `src/shared/` but resolves to the package's parent from the
 * bundled `lib/studio.js`.
 * @param moduleUrl - the importing module's URL (`import.meta.url`).
 * @returns the absolute path to `skills/yao-meta-skill`.
 */
export function resolveVendoredMetaSkillDir(moduleUrl: string): string {
  let directory = dirname(fileURLToPath(moduleUrl))
  for (let depth = 0; depth < 6; depth += 1) {
    if (existsSync(join(directory, 'package.json'))) {
      return join(directory, 'skills', META_SKILL_NAME)
    }
    const parent = dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  return join(dirname(fileURLToPath(moduleUrl)), '..', '..', 'skills', META_SKILL_NAME)
}

function splitFrontmatter(text: string): { yaml: string; body: string } | undefined {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/u.exec(text.replace(/^﻿/u, ''))
  return match === null ? undefined : { yaml: match[1], body: match[2] }
}

/**
 * Read the vendored skill and its inline references. A missing `SKILL.md` means
 * the bundle is incomplete, so the caller falls back to the plain generation
 * prompt rather than failing the studio row; a missing reference is skipped.
 * @param moduleUrl - the importing module's URL (`import.meta.url`).
 * @returns the loaded bundle, or `undefined` when `SKILL.md` is absent.
 */
export function loadVendoredMetaSkill(moduleUrl: string = import.meta.url): VendoredMetaSkill | undefined {
  const dir = resolveVendoredMetaSkillDir(moduleUrl)
  const skillFile = join(dir, 'SKILL.md')
  if (!existsSync(skillFile)) return undefined
  const text = readFileSync(skillFile, 'utf8')
  const split = splitFrontmatter(text)
  if (split === undefined) return undefined
  let parsed: unknown
  try {
    parsed = loadYaml(split.yaml)
  } catch {
    return undefined
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return undefined
  const record = parsed as Record<string, unknown>
  if (typeof record.name !== 'string' || typeof record.description !== 'string') return undefined
  const references: { name: string; body: string }[] = []
  for (const name of META_SKILL_INLINE_REFERENCES) {
    const path = join(dir, 'references', name)
    if (!existsSync(path)) continue
    references.push({ name, body: readFileSync(path, 'utf8').trim() })
  }
  return {
    dir,
    frontmatter: record as MetaSkillFrontmatter,
    content: split.body.trim(),
    references,
  }
}

/**
 * Frame the vendored references for the generation call. The host contract in
 * `GENERATION_SYSTEM_PROMPT` stays authoritative: the meta skill's multi-file
 * output contract and tool-backed steps cannot run inside one completion, so
 * the preamble re-scopes them to "write the corresponding contract into the
 * SKILL.md body" instead of letting the model emit or claim extra artifacts.
 * @param skill - the loaded vendored skill.
 * @returns the guidance section appended to the generation system prompt.
 */
export function buildMetaSkillGuidance(skill: VendoredMetaSkill): string {
  const intro = [
    `## 技能撰写规范（${META_SKILL_NAME} v${META_SKILL_VERSION}，内置摘录）`,
    '',
    '以下正文摘自内置的 yao-meta-skill（MIT，Yao Team）references 目录，用于组织结构与设定质量标准。它们不替代上面的硬性要求；两者冲突时以硬性要求为准。本阶段只产出一个 SKILL.md，因此：',
    '',
    '- 不产出 `agents/interface.yaml`、`references/`、`scripts/`、`evals/`、`reports/` 等附加文件。文中要求生成这些文件的步骤，改为在正文中写清对应的契约、边界或验收点。',
    '- 文中提到的脚本与评审流程（如 `trigger_eval.py`、`optimize_description.py`、blind holdout）在本阶段不可用。采纳其意图（例如 description 必须写明触发动作与排除项），不要声称执行过。',
    '- 指向未内联文件的链接不可读取；只使用本段已给出的内容。',
    '- 对话记录已经完成需求提取。不要重新提问，不要输出追问卡或覆盖率 JSON。',
  ].join('\n')
  const sections = skill.references.map(reference => [
    `### references/${reference.name}`,
    '',
    reference.body,
  ].join('\n'))
  return [intro, ...sections].join('\n\n')
}

/** Registry provider name for the packaged copy. */
const PROVIDER_NAME = 'dshx-bundled-meta-skill'
/**
 * Candidate rank: the standard precedence for packaged/bundled skill roots
 * (`BUNDLED_SKILL_RANK` from `@deepseek-ai/dsh-skill`, hardcoded for the same
 * reason the store hardcodes `STORE_RANK`). Lower ranks win a duplicate name,
 * so the store provider's 300 wins whenever the user has the skill installed;
 * this 600 copy only fills the gap on machines without that installation.
 */
const BUNDLED_RANK = 600

/**
 * Register the vendored skill as a lowest-precedence provider so agents can
 * invoke it like any installed skill. A store installation of the same name
 * outranks this copy, and the user's files are never touched — registration
 * only adds an in-memory catalog entry pointing at the packaged directory.
 * @param ctx - host context with the `skills` service injected.
 * @param skill - the loaded vendored skill.
 * @returns the registry disposer.
 */
export function registerVendoredMetaSkill(ctx: Context, skill: VendoredMetaSkill): () => void {
  const upstreamMetadata = typeof skill.frontmatter.metadata === 'object'
    && skill.frontmatter.metadata !== null && !Array.isArray(skill.frontmatter.metadata)
    ? { ...(skill.frontmatter.metadata as Record<string, unknown>) }
    : {}
  const candidate: SkillCandidate = {
    name: skill.frontmatter.name,
    description: skill.frontmatter.description,
    invocation: { modelInvocable: true, userInvocable: true },
    source: 'bundled',
    provider: PROVIDER_NAME,
    resourceBase: { kind: 'directory', path: skill.dir },
    path: join(skill.dir, 'SKILL.md'),
    rank: BUNDLED_RANK,
    locator: skill.dir,
    metadata: { ...upstreamMetadata, version: META_SKILL_VERSION },
  }
  const provider: SkillProvider = {
    name: PROVIDER_NAME,
    // The packaged copy is read once at apply and cannot change while the
    // process runs, so both methods answer from that snapshot.
    list: async () => [candidate],
    get: async () => ({
      name: candidate.name,
      description: candidate.description,
      invocation: candidate.invocation,
      source: 'bundled',
      provider: PROVIDER_NAME,
      resourceBase: candidate.resourceBase,
      path: candidate.path,
      metadata: candidate.metadata,
      content: skill.content,
    }) as SkillDefinition,
  }
  return ctx.skills.registerProvider(() => provider)
}
