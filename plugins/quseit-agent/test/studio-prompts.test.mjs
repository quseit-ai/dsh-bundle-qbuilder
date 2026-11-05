import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createCoverage } from '../src/shared/coverage.ts'
import {
  COMPILER_SYSTEM_PROMPT_BASE, GENERATION_SYSTEM_PROMPT,
  buildCompilerSystemPrompt, buildGenerationPrompt,
} from '../src/shared/prompts.ts'

test('the compiler prompt keeps the two protocol blocks verbatim', () => {
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('<!-- FOLLOWUP_CARD_JSON -->'))
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('<!-- COVERAGE_JSON -->'))
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('每次回复最多提出一个追问'))
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('每个维度最多追问 2 次'))
})

test('the environment dimension maps to DSH frontmatter, not the reference fields', () => {
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('whenToUse'))
  assert.ok(COMPILER_SYSTEM_PROMPT_BASE.includes('metadata'))
  assert.equal(COMPILER_SYSTEM_PROMPT_BASE.includes('prerequisites/platforms'), false)
})

test('the dynamic prompt injects live coverage and quota state', () => {
  const coverage = createCoverage()
  coverage.problem = { status: 'confirmed', summary: '编译技能' }
  const prompt = buildCompilerSystemPrompt(coverage, { triggers: 2, workflow: 1 })
  assert.ok(prompt.includes('problem (问题定位): confirmed — 编译技能'))
  assert.ok(prompt.includes('triggers: 已追问 2 次，不要再追问此维度'))
  assert.equal(prompt.includes('workflow: 已追问'), false)
})

test('the generation prompt carries the transcript and frontmatter contract', () => {
  const prompt = buildGenerationPrompt('# 对话记录\n\n构造者：帮我做个技能')
  assert.ok(prompt.includes('帮我做个技能'))
  assert.ok(prompt.includes('<transcript>'))
  assert.ok(GENERATION_SYSTEM_PROMPT.includes('name'))
  assert.ok(GENERATION_SYSTEM_PROMPT.includes('description'))
  assert.ok(GENERATION_SYSTEM_PROMPT.includes('whenToUse'))
})
