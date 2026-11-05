import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  latestVersion,
  normalizeEntry,
  normalizeLibrary,
  pickTarget,
  queryTerms,
  searchEntries,
} from '../src/store/store/market.ts'

/** One library row with the fields the normalizer reads. */
function row(overrides = {}) {
  return {
    id: 'sk-1',
    slug: 'pdf-report',
    name: 'PDF Report',
    description: 'Build a PDF report from a table.',
    category: 'documents',
    tags: ['pdf'],
    triggers: ['生成 PDF 报表'],
    pricing_tier: 'FREE',
    price_pts: 0,
    ...overrides,
  }
}

// ── normalizeEntry / normalizeLibrary ──────────────────────────────────────

test('normalizeEntry drops rows without an id', () => {
  assert.equal(normalizeEntry({ name: 'x' }), undefined)
  assert.equal(normalizeEntry(null), undefined)
  assert.equal(normalizeEntry([row()]), undefined)
})

test('normalizeEntry falls back to slug then id for a missing name', () => {
  assert.equal(normalizeEntry(row({ name: '' })).name, 'pdf-report')
  assert.equal(normalizeEntry(row({ name: '', slug: '' })).name, 'sk-1')
})

test('normalizeEntry treats free tiers and explicit purchases as owned', () => {
  assert.equal(normalizeEntry(row({ pricing_tier: 'FREE' })).purchased, true)
  assert.equal(normalizeEntry(row({ pricing_tier: '' })).purchased, true)
  assert.equal(normalizeEntry(row({ pricing_tier: 'PRO_INDIVIDUAL' })).purchased, false)
  assert.equal(normalizeEntry(row({ pricing_tier: 'PRO_INDIVIDUAL', purchased: true })).purchased, true)
  assert.equal(normalizeEntry(row({ pricing_tier: 'pro_individual' })).pricingTier, 'PRO_INDIVIDUAL')
})

test('normalizeEntry keeps the price verbatim', () => {
  assert.equal(normalizeEntry(row({ price_pts: '99.50' })).pricePts, '99.50')
  assert.equal(normalizeEntry(row({ price_pts: 99.5 })).pricePts, '99.5')
  assert.equal(normalizeEntry(row({ price_pts: null })).pricePts, '')
})

test('latestVersion prefers the last of versions[]', () => {
  assert.equal(latestVersion({ version: '0.1.0', versions: [{ version: '1.0.0' }, { version: '1.2.0' }] }), '1.2.0')
  assert.equal(latestVersion({ version: '0.1.0' }), '0.1.0')
  assert.equal(latestVersion({ versions: [] }), '')
})

test('normalizeLibrary accepts the envelope and a bare array', () => {
  assert.equal(normalizeLibrary({ items: [row(), row({ id: 'sk-2' })] }).length, 2)
  assert.equal(normalizeLibrary([row()]).length, 1)
  assert.deepEqual(normalizeLibrary({ nope: true }), [])
})

// ── queryTerms ─────────────────────────────────────────────────────────────

test('queryTerms splits on ASCII and CJK punctuation', () => {
  const terms = queryTerms('PDF,报表、表格 / data')
  const words = terms.map(([term]) => term)
  assert.ok(words.includes('pdf'))
  assert.ok(words.includes('data'))
  assert.ok(words.includes('报表'))
  assert.ok(words.includes('表格'))
})

test('queryTerms expands long CJK words into low-weight bigrams', () => {
  const terms = new Map(queryTerms('表格数据分析'))
  assert.equal(terms.get('表格数据分析'), 1)
  assert.equal(terms.get('数据'), 0.4)
  assert.equal(terms.get('分析'), 0.4)
  assert.equal(terms.get('表'), undefined)
})

test('queryTerms leaves short CJK words and ASCII words unexpanded', () => {
  assert.deepEqual(queryTerms('报表'), [['报表', 1]])
  assert.deepEqual(queryTerms('spreadsheet'), [['spreadsheet', 1]])
})

test('queryTerms returns nothing for blank input', () => {
  assert.deepEqual(queryTerms(''), [])
  assert.deepEqual(queryTerms('  ,，、 '), [])
})

// ── searchEntries ──────────────────────────────────────────────────────────

const market = [
  normalizeEntry(row({ id: 'sk-1', slug: 'pdf-report', name: 'PDF Report', description: 'Documents.' })),
  normalizeEntry(row({
    id: 'sk-2',
    slug: 'sheet-crunch',
    name: '数据分析',
    description: 'Crunch numbers.',
    tags: ['excel'],
    triggers: [],
  })),
  normalizeEntry(row({
    id: 'sk-3',
    slug: 'notes',
    name: 'Quick Notes',
    description: 'Take notes and export a PDF.',
    tags: [],
    triggers: [],
  })),
]

test('searchEntries lists the market alphabetically without a query', () => {
  const names = searchEntries(market, '', 10).map(entry => entry.name)
  assert.deepEqual([...names].sort((left, right) => left.localeCompare(right)), names)
})

test('searchEntries ranks a name hit above a description hit', () => {
  const ids = searchEntries(market, 'pdf', 10).map(entry => entry.id)
  assert.deepEqual(ids, ['sk-1', 'sk-3'])
})

test('searchEntries finds a CJK skill through bigrams', () => {
  assert.deepEqual(searchEntries(market, '表格数据分析', 10).map(entry => entry.id), ['sk-2'])
})

test('searchEntries returns nothing on a real miss', () => {
  assert.deepEqual(searchEntries(market, 'kubernetes helm chart', 10), [])
})

test('searchEntries honours the limit', () => {
  assert.equal(searchEntries(market, '', 2).length, 2)
})

// ── pickTarget ─────────────────────────────────────────────────────────────

const candidates = [
  { id: 'sk-1', slug: 'pdf-report', name: 'PDF Report' },
  { id: 'sk-2', slug: 'sheet-crunch', name: 'Sheet Crunch' },
  { id: 'sk-3', slug: 'sheet-magic', name: 'Sheet Magic' },
]

test('pickTarget resolves an exact id first', () => {
  assert.deepEqual(pickTarget(candidates, 'sk-2'), { status: 'found', entry: candidates[1] })
})

test('pickTarget resolves an exact slug case-insensitively', () => {
  assert.deepEqual(pickTarget(candidates, 'PDF-Report'), { status: 'found', entry: candidates[0] })
})

test('pickTarget resolves an exact name case-insensitively', () => {
  assert.deepEqual(pickTarget(candidates, 'sheet magic'), { status: 'found', entry: candidates[2] })
})

test('pickTarget resolves one substring hit', () => {
  assert.deepEqual(pickTarget(candidates, 'pdf'), { status: 'found', entry: candidates[0] })
})

test('pickTarget never guesses between ambiguous partial hits', () => {
  const resolution = pickTarget(candidates, 'sheet')
  assert.equal(resolution.status, 'ambiguous')
  assert.deepEqual(resolution.matches.map(entry => entry.id), ['sk-2', 'sk-3'])
})

test('pickTarget reports a miss', () => {
  assert.deepEqual(pickTarget(candidates, 'kubernetes'), { status: 'missing' })
  assert.deepEqual(pickTarget(candidates, ''), { status: 'missing' })
})
