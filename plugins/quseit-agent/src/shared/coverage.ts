/** The five knowledge dimensions the cognitive compiler tracks. */
export type CoverageKey = 'problem' | 'triggers' | 'workflow' | 'environment' | 'quality'

/** How much of one dimension the conversation has established. */
export type CoverageStatus = 'confirmed' | 'partial' | 'ai_inferred' | 'unmentioned'

export interface CoverageDimension {
  status: CoverageStatus
  summary: string
}

export type Coverage = Record<CoverageKey, CoverageDimension>

export const COVERAGE_KEYS = [
  'problem', 'triggers', 'workflow', 'environment', 'quality',
] as const satisfies readonly CoverageKey[]

export const COVERAGE_LABELS: Record<CoverageKey, string> = {
  problem: '问题定位',
  triggers: '触发场景',
  workflow: '操作流程',
  environment: '运行环境',
  quality: '验收标准',
}

const STATUSES: ReadonlySet<string> = new Set<CoverageStatus>([
  'confirmed', 'partial', 'ai_inferred', 'unmentioned',
])

/** Whether a value names one of the five dimensions. */
export function isCoverageKey(value: unknown): value is CoverageKey {
  return typeof value === 'string' && (COVERAGE_KEYS as readonly string[]).includes(value)
}

/** A fresh five-dimension snapshot, all unmentioned. */
export function createCoverage(): Coverage {
  return Object.fromEntries(
    COVERAGE_KEYS.map(key => [key, { status: 'unmentioned', summary: '' }]),
  ) as Coverage
}

/**
 * Apply one reply's `COVERAGE_JSON` payload. Unknown keys and statuses are
 * ignored so a malformed block cannot corrupt the tracker.
 * @param current - the previous snapshot (never mutated).
 * @param updates - parsed `coverage` object, shape unverified by the protocol.
 * @returns the next snapshot.
 */
export function applyCoverageUpdates(current: Coverage, updates: unknown): Coverage {
  if (typeof updates !== 'object' || updates === null) return current
  const record = updates as Record<string, unknown>
  const next = { ...current }
  for (const key of COVERAGE_KEYS) {
    const update = record[key]
    if (typeof update !== 'object' || update === null) continue
    const fields = update as Record<string, unknown>
    const status = typeof fields.status === 'string' && STATUSES.has(fields.status)
      ? fields.status as CoverageStatus
      : next[key].status
    const summary = typeof fields.summary === 'string' && fields.summary !== ''
      ? fields.summary
      : next[key].summary
    next[key] = { status, summary }
  }
  return next
}

export const COVERAGE_PATTERNS: Record<CoverageKey, RegExp> = {
  problem: /问题|problem|解决|solve|痛点|pain.?point|需求|need|目的|purpose|目标|goal/iu,
  triggers: /触发|trigger|关键词|keyword|怎么说|phrase|用户会说|user.?say|唤醒|activate|当用户|when.?user/iu,
  workflow: /流程|workflow|步骤|step|命令|command|参数|param|调用|invoke|脚本|script|操作|operation|输出|output/iu,
  environment: /环境|environment|依赖|depend|安装|install|api.?key|密钥|token|平台|platform|windows|macos|linux|python|node/iu,
  quality: /验收|accept|验证|verif|检查|check|错误|error|红线|red.?flag|不要|avoid|失败|fail|正确|correct|做对|做错/iu,
}

/**
 * The reference implementation's guard for replies that omit `COVERAGE_JSON`:
 * a keyword hit promotes an unmentioned dimension to `partial` with a short
 * excerpt. Mentioned dimensions are left alone.
 * @param current - the previous snapshot (never mutated).
 * @param text - all user and assistant prose in the conversation.
 * @returns the next snapshot.
 */
export function fallbackCoverageUpdate(current: Coverage, text: string): Coverage {
  const next = { ...current }
  for (const key of COVERAGE_KEYS) {
    if (next[key].status !== 'unmentioned') continue
    const pattern = COVERAGE_PATTERNS[key]
    const match = pattern.exec(text)
    if (match === null) continue
    const start = Math.max(0, match.index - 10)
    next[key] = {
      status: 'partial',
      summary: text.slice(start, match.index + 40).trim(),
    }
  }
  return next
}
