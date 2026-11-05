import { isCoverageKey, type CoverageKey } from '../../shared/coverage.ts'

export interface ExtractedFollowup {
  cardId: string
  question: string
  dimension: CoverageKey | null
}

export interface ExtractedProtocol {
  coverageUpdates: Record<string, unknown>
  followupCard: ExtractedFollowup | null
  cleanContent: string
}

/**
 * Find the first complete top-level `{...}` object at or after `from`.
 * String- and escape-aware, so braces inside question text cannot break the
 * count.
 */
export function jsonBlockAt(
  text: string,
  from: number,
): { json: string; start: number; end: number } | null {
  const start = text.indexOf('{', from)
  if (start === -1) return null
  let depth = 0
  let inString = false
  let escaped = false
  for (let index = start; index < text.length; index += 1) {
    const character = text[index]
    if (escaped) { escaped = false; continue }
    if (inString) {
      if (character === '\\') escaped = true
      else if (character === '"') inString = false
      continue
    }
    if (character === '"') inString = true
    else if (character === '{') depth += 1
    else if (character === '}') {
      depth -= 1
      if (depth === 0) return { json: text.slice(start, index + 1), start, end: index + 1 }
    }
  }
  return null
}

const NAMED_ENTITIES: Record<string, string> = {
  quot: '"', amp: '&', lt: '<', gt: '>', apos: "'", nbsp: ' ',
}

/**
 * Reverse the two text-level manglings that keep a structured block from
 * parsing without changing its meaning: HTML entities standing in for quotes
 * and brackets, and backslash-escaped punctuation the model adds to "protect"
 * a marker.
 */
export function normalizeProtocolText(text: unknown): string {
  return String(text ?? '')
    .replace(/&#x([0-9a-f]+);/giu, (match, digits: string) => {
      try { return String.fromCodePoint(Number.parseInt(digits, 16)) } catch { return match }
    })
    .replace(/&#([0-9]+);/gu, (match, digits: string) => {
      try { return String.fromCodePoint(Number.parseInt(digits, 10)) } catch { return match }
    })
    .replace(/&(quot|amp|lt|gt|apos|nbsp);/giu, (match, name: string) =>
      NAMED_ENTITIES[name.toLowerCase()] ?? match)
    .replace(/\\+([<>_/])/gu, '$1')
}

/**
 * Parse one block body, retrying after normalization only when the raw text is
 * rejected. Valid raw text always wins.
 */
export function parseProtocolBlock(json: string): unknown {
  for (const candidate of [json, normalizeProtocolText(json)]) {
    try { return JSON.parse(candidate) } catch { /* next candidate */ }
  }
  return null
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? value as Record<string, unknown>
    : null
}

/**
 * Split one reply into protocol data and prose. Tolerant of the malformed
 * variants models emit: a wrong closer, a missing opening marker, or a bare
 * JSON object. A block that cannot be parsed is left in the prose so the user
 * still sees it.
 */
export function extractStructuredData(content: string): ExtractedProtocol {
  let coverageUpdates: Record<string, unknown> = {}
  let followupCard: ExtractedFollowup | null = null
  let cleanContent = String(content ?? '')

  const takeBlock = (
    openPattern: RegExp,
    objectKey: string,
  ): Record<string, unknown> | null => {
    let spanStart: number
    let objectFrom: number
    const marker = openPattern.exec(cleanContent)
    if (marker !== null) {
      spanStart = marker.index
      objectFrom = marker.index + marker[0].length
    } else {
      const bare = cleanContent.search(
        new RegExp(`\\{\\s*(?:"${objectKey}"|&quot;${objectKey}&quot;)\\s*:`),
      )
      if (bare === -1) return null
      spanStart = bare
      objectFrom = bare
    }
    const block = jsonBlockAt(cleanContent, objectFrom)
    if (block === null) return null
    const parsed = asRecord(parseProtocolBlock(block.json))
    if (parsed === null) return null
    cleanContent = cleanContent.slice(0, spanStart) + cleanContent.slice(block.end)
    return parsed
  }

  // Card first: its block may be closed by a stray coverage closer.
  const cardParsed = takeBlock(/<!--\s*FOLLOWUP_CARD_JSON\s*-->/u, 'followup_card')
  const card = asRecord(cardParsed?.followup_card)
  if (card !== null && typeof card.question === 'string' && card.question !== '') {
    followupCard = {
      cardId: typeof card.id === 'string' && card.id !== ''
        ? card.id
        : `fc-${String(Date.now())}-${Math.random().toString(36).slice(2, 8)}`,
      question: normalizeProtocolText(card.question),
      dimension: isCoverageKey(card.dimension) ? card.dimension : null,
    }
  }

  const coverageParsed = takeBlock(/<!--\s*COVERAGE_JSON\s*-->/u, 'coverage')
  const coverage = asRecord(coverageParsed?.coverage)
  if (coverage !== null) coverageUpdates = coverage

  // Strip leftover delimiters (wrong/missing closers) so protocol noise never
  // reaches the UI or the transcript, then decode leftover entities.
  cleanContent = normalizeProtocolText(cleanContent)
    .replace(/<!--\s*\/?(?:FOLLOWUP_CARD_JSON|COVERAGE_JSON)\s*-->/gu, '')
    .replace(/\n{3,}/gu, '\n\n')
    .trim()

  return { coverageUpdates, followupCard, cleanContent }
}

/** Prose with protocol blocks removed; malformed variants are guarded too. */
export function stripProtocol(text: string): string {
  return extractStructuredData(text).cleanContent
}
