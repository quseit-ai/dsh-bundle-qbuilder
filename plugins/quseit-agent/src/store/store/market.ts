/**
 * Pure marketplace helpers for the skill_market chat tool: entry
 * normalization, keyword scoring, and unique-target resolution. Ported from
 * qagent-webui's `api/skills_market_tool.py` (design record #61) with the
 * store's slug-based identity in place of the hub id. No I/O, no state — the
 * unit tests cover these directly.
 */

/** One library entry normalized for model consumption. */
export interface MarketEntry {
  /** Store skill id; the exact handle `action='install'` accepts. */
  id: string
  slug: string
  name: string
  description: string
  version: string
  category: string
  tags: string[]
  triggers: string[]
  /** Marked by the caller against the local installation records. */
  installed: boolean
  /** Free tiers count as owned (the store panel's convention). */
  purchased: boolean
  pricingTier: string
  /** Price as text, verbatim; empty reads as free. */
  pricePts: string
  /** Package kind reported by a dual-backend library, when present. */
  kind?: string
  /** Plugin ecosystem type (`DSH` / `QBUILDER`), when present. */
  pluginType?: string
}

function text(source: Record<string, unknown>, key: string): string {
  const value = source[key]
  return typeof value === 'string' ? value.trim() : ''
}

function list(source: Record<string, unknown>, key: string): string[] {
  const value = source[key]
  if (!Array.isArray(value)) return []
  return value.filter((entry): entry is string => typeof entry === 'string' && entry.trim() !== '')
}

/** A PTS amount as text, VERBATIM; floating it would show a price off in the last place. */
function ptsText(source: Record<string, unknown>, key: string): string {
  const value = source[key]
  if (typeof value === 'string') return value.trim()
  if (typeof value === 'number' && !Number.isNaN(value)) return String(value)
  return ''
}

/** The newest of the entry's `versions[]`, or its `version` field. */
export function latestVersion(source: Record<string, unknown>): string {
  const versions = source.versions
  if (Array.isArray(versions) && versions.length > 0) {
    const last = versions[versions.length - 1]
    if (typeof last === 'object' && last !== null && !Array.isArray(last)) {
      return text(last as Record<string, unknown>, 'version')
    }
  }
  return text(source, 'version')
}

/**
 * Collapse one raw library row into the stable shape the model sees. Rows
 * without an id are dropped by returning `undefined`.
 * @param raw - one `items[]` element of `GET /api/v1/skills/library`.
 */
export function normalizeEntry(raw: unknown): MarketEntry | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined
  const source = raw as Record<string, unknown>
  const id = text(source, 'id')
  if (id === '') return undefined
  const pricingTier = text(source, 'pricing_tier').toUpperCase()
  const kind = text(source, 'kind')
  const pluginType = text(source, 'plugin_type')
  return {
    id,
    slug: text(source, 'slug'),
    name: text(source, 'name') || text(source, 'slug') || id,
    description: text(source, 'description'),
    version: latestVersion(source),
    category: text(source, 'category'),
    tags: list(source, 'tags'),
    triggers: list(source, 'triggers'),
    installed: false,
    purchased: source.purchased === true || pricingTier === '' || pricingTier === 'FREE',
    pricingTier,
    pricePts: ptsText(source, 'price_pts'),
    ...(kind === '' ? {} : { kind }),
    ...(pluginType === '' ? {} : { pluginType }),
  }
}

/** Normalize the library envelope `{ items }` (a bare array tolerated). */
export function normalizeLibrary(body: unknown): MarketEntry[] {
  const rows = typeof body === 'object' && body !== null && !Array.isArray(body)
    ? (body as Record<string, unknown>).items
    : body
  if (!Array.isArray(rows)) return []
  const entries: MarketEntry[] = []
  for (const row of rows) {
    const entry = normalizeEntry(row)
    if (entry !== undefined) entries.push(entry)
  }
  return entries
}

// ── keyword matching ───────────────────────────────────────────────────────

/** Hit weights: name > triggers/tags > category > description. */
const FIELD_WEIGHTS: ReadonlyArray<readonly [keyof MarketEntry & string, number]> = [
  ['name', 5],
  ['triggers', 3],
  ['tags', 3],
  ['category', 2],
  ['description', 1],
]

const TERM_SPLIT = /[\s,，、;；/|]+/u
const ASCII_WORD = /[A-Za-z0-9]/u

/**
 * Split a query into `(term, weight)` pairs. A long pure-CJK word additionally
 * expands into low-weight bigrams: 「表格数据分析」 must still hit a skill named
 * 「数据分析」, which plain substring matching would miss.
 */
export function queryTerms(query: string): Array<[string, number]> {
  const terms = new Map<string, number>()
  for (const raw of String(query ?? '').trim().split(TERM_SPLIT)) {
    if (raw === '') continue
    const term = raw.toLowerCase()
    terms.set(term, Math.max(terms.get(term) ?? 0, 1))
    if (raw.length > 2 && !ASCII_WORD.test(raw)) {
      for (let index = 0; index < raw.length - 1; index += 1) {
        const bigram = raw.slice(index, index + 2).toLowerCase()
        terms.set(bigram, Math.max(terms.get(bigram) ?? 0, 0.4))
      }
    }
  }
  return [...terms.entries()]
}

function haystack(entry: MarketEntry, field: string): string {
  const value = (entry as unknown as Record<string, unknown>)[field]
  return Array.isArray(value)
    ? value.join(' ').toLowerCase()
    : String(value ?? '').toLowerCase()
}

function scoreEntry(entry: MarketEntry, terms: ReadonlyArray<readonly [string, number]>): number {
  let score = 0
  for (const [term, weight] of terms) {
    if (term === entry.slug.toLowerCase()) score += 10 * weight
    for (const [field, fieldWeight] of FIELD_WEIGHTS) {
      if (term !== '' && haystack(entry, field).includes(term)) score += fieldWeight * weight
    }
  }
  return score
}

/**
 * Rank entries against the query; without terms the list is alphabetical.
 * @param entries - normalized library entries.
 * @param query - the user's need in their own words; empty lists the market.
 * @param limit - maximum results.
 */
export function searchEntries(entries: readonly MarketEntry[], query: string, limit: number): MarketEntry[] {
  const terms = queryTerms(query)
  if (terms.length === 0) {
    return [...entries].sort((left, right) => left.name.localeCompare(right.name)).slice(0, limit)
  }
  const hits: Array<[MarketEntry, number]> = []
  for (const entry of entries) {
    const score = scoreEntry(entry, terms)
    if (score > 0) hits.push([entry, score])
  }
  hits.sort((left, right) => right[1] - left[1] || left[0].name.localeCompare(right[0].name))
  return hits.map(([entry]) => entry).slice(0, limit)
}

// ── target resolution ──────────────────────────────────────────────────────

/** Anything `pickTarget` can resolve: id/slug exact, then name. */
export interface TargetCandidate {
  readonly id?: string
  readonly slug?: string
  readonly name: string
}

/** One resolution outcome; `ambiguous` hands the candidates back to the model. */
export type TargetResolution<T extends TargetCandidate> =
  | { readonly status: 'found'; readonly entry: T }
  | { readonly status: 'ambiguous'; readonly matches: readonly T[] }
  | { readonly status: 'missing' }

/**
 * Resolve one name/id/slug to a unique entry: exact id → exact slug → exact
 * name → single substring hit. Multiple hits never guess — the caller shows
 * the candidates so the model asks the user.
 * @param candidates - entries to resolve against.
 * @param target - the user- or model-supplied name.
 */
export function pickTarget<T extends TargetCandidate>(candidates: readonly T[], target: string): TargetResolution<T> {
  const needle = String(target ?? '').trim()
  if (needle === '') return { status: 'missing' }
  const lowered = needle.toLowerCase()

  const exactId = candidates.filter(entry => entry.id === needle)
  if (exactId.length === 1) return { status: 'found', entry: exactId[0]! }
  const exactSlug = candidates.filter(entry => entry.slug?.toLowerCase() === lowered)
  if (exactSlug.length === 1) return { status: 'found', entry: exactSlug[0]! }

  const exactName = candidates.filter(entry => entry.name.toLowerCase() === lowered)
  if (exactName.length === 1) return { status: 'found', entry: exactName[0]! }
  if (exactName.length > 1) return { status: 'ambiguous', matches: exactName }

  const partial = candidates.filter(entry => entry.name.toLowerCase().includes(lowered)
    || (entry.slug ?? '').toLowerCase().includes(lowered))
  if (partial.length === 1) return { status: 'found', entry: partial[0]! }
  if (partial.length > 1) return { status: 'ambiguous', matches: partial }
  return { status: 'missing' }
}
