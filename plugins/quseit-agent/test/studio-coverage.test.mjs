import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  COVERAGE_KEYS, applyCoverageUpdates, createCoverage, fallbackCoverageUpdate,
} from '../src/shared/coverage.ts'

test('a fresh coverage starts with five unmentioned dimensions', () => {
  const coverage = createCoverage()
  assert.deepEqual(Object.keys(coverage), [...COVERAGE_KEYS])
  assert.ok(Object.values(coverage).every(dim => dim.status === 'unmentioned' && dim.summary === ''))
})

test('valid updates replace status and summary, invalid ones are ignored', () => {
  const updated = applyCoverageUpdates(createCoverage(), {
    problem: { status: 'confirmed', summary: '编译技能' },
    workflow: { status: 'not-a-status', summary: 'ignored' },
    extra: { status: 'confirmed' },
  })
  assert.equal(updated.problem.status, 'confirmed')
  assert.equal(updated.problem.summary, '编译技能')
  assert.equal(updated.workflow.status, 'unmentioned')
  assert.equal('extra' in updated, false)
})

test('updates never mutate the previous snapshot', () => {
  const before = createCoverage()
  applyCoverageUpdates(before, { problem: { status: 'confirmed', summary: 'x' } })
  assert.equal(before.problem.status, 'unmentioned')
})

test('the keyword fallback only upgrades unmentioned dimensions', () => {
  const coverage = createCoverage()
  coverage.triggers = { status: 'confirmed', summary: 'keep' }
  const updated = fallbackCoverageUpdate(coverage, '这个技能要解决的问题是编译技能，触发词是“编译技能”，用户会说帮我创建一个技能')
  assert.equal(updated.triggers.status, 'confirmed')
  assert.equal(updated.triggers.summary, 'keep')
  assert.equal(updated.problem.status, 'partial')
})

test('the fallback leaves dimensions with no keyword untouched', () => {
  const updated = fallbackCoverageUpdate(createCoverage(), '你好')
  assert.ok(Object.values(updated).every(dim => dim.status === 'unmentioned'))
})
