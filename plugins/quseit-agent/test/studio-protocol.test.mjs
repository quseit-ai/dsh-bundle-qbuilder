import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  extractStructuredData, jsonBlockAt, normalizeProtocolText, parseProtocolBlock,
} from '../src/client/studio/protocol.ts'

const COVERAGE = '{"coverage":{"problem":{"status":"confirmed","summary":"编译技能"},'
  + '"triggers":{"status":"partial","summary":"触发词"},'
  + '"workflow":{"status":"unmentioned","summary":""},'
  + '"environment":{"status":"unmentioned","summary":""},'
  + '"quality":{"status":"unmentioned","summary":""}}}'

test('balanced extraction keeps braces inside strings', () => {
  const text = 'prefix {"question":"a {b} \\"c\\"","dimension":"problem"} suffix'
  const block = jsonBlockAt(text, 0)
  assert.equal(block.json, '{"question":"a {b} \\"c\\"","dimension":"problem"}')
  assert.equal(text.slice(block.start, block.end), block.json)
})

test('unterminated objects yield null', () => {
  assert.equal(jsonBlockAt('prefix {"a": 1', 0), null)
})

test('entities and backslash escapes are normalized when raw parsing fails', () => {
  const mangled = '{&quot;coverage&quot;:{&quot;problem&quot;:{&quot;status&quot;:&quot;partial&quot;,&quot;summary&quot;:&quot;\\_x&quot;}}}'
  const parsed = parseProtocolBlock(mangled)
  assert.equal(parsed.coverage.problem.status, 'partial')
  assert.equal(parsed.coverage.problem.summary, '_x')
})

test('valid raw JSON wins over normalization', () => {
  const raw = '{"coverage":{"problem":{"status":"partial","summary":"&quot;not a quote&quot;"}}}'
  const parsed = parseProtocolBlock(raw)
  assert.equal(parsed.coverage.problem.summary, '&quot;not a quote&quot;')
})

test('a well-formed coverage block is stripped from the prose', () => {
  const text = '先说结论。\n\n<!-- COVERAGE_JSON -->\n' + COVERAGE + '\n<!-- /COVERAGE_JSON -->'
  const result = extractStructuredData(text)
  assert.equal(result.cleanContent, '先说结论。')
  assert.equal(result.coverageUpdates.problem.status, 'confirmed')
  assert.equal(result.followupCard, null)
})

test('a followup card closed by the wrong marker still extracts', () => {
  const text = '需要确认触发词。\n\n<!-- FOLLOWUP_CARD_JSON -->\n'
    + '{"followup_card":{"id":"fc-1","question":"用户会怎么说？","dimension":"triggers"}}\n'
    + '<!-- /COVERAGE_JSON -->\n<!-- COVERAGE_JSON -->\n' + COVERAGE + '\n<!-- /COVERAGE_JSON -->'
  const result = extractStructuredData(text)
  assert.equal(result.followupCard.cardId, 'fc-1')
  assert.equal(result.followupCard.question, '用户会怎么说？')
  assert.equal(result.followupCard.dimension, 'triggers')
  assert.equal(result.coverageUpdates.problem.status, 'confirmed')
  assert.equal(result.cleanContent.includes('FOLLOWUP_CARD_JSON'), false)
})

test('a bare JSON block without markers is accepted', () => {
  const result = extractStructuredData('正文{"coverage":{"problem":{"status":"partial","summary":"x"}}}')
  assert.equal(result.coverageUpdates.problem.status, 'partial')
  assert.equal(result.cleanContent, '正文')
})

test('an unparseable block stays visible instead of disappearing', () => {
  const text = '正文\n<!-- COVERAGE_JSON -->\n{"coverage": '
  const result = extractStructuredData(text)
  assert.equal(result.coverageUpdates.problem, undefined)
  assert.ok(result.cleanContent.includes('{"coverage":'))
})

test('an unknown dimension is tolerated as null', () => {
  const text = '追问\n<!-- FOLLOWUP_CARD_JSON -->\n'
    + '{"followup_card":{"id":"fc-2","question":"继续？","dimension":"other"}}\n<!-- /FOLLOWUP_CARD_JSON -->'
  assert.equal(extractStructuredData(text).followupCard.dimension, null)
})

test('normalization decodes decimal entities without touching plain text', () => {
  assert.equal(normalizeProtocolText('&#65;&#x42;'), 'AB')
  assert.equal(normalizeProtocolText('plain \\_text'), 'plain _text')
})
