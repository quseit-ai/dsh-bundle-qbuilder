import assert from 'node:assert/strict'
import { test } from 'node:test'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import { Config } from '../src/studio/index.ts'

test('the studio component defaults to the user skill root', () => {
  assert.equal(Config({}).skillsDir, dshHomePath('skills'))
  assert.equal(Config({}).maxBodyBytes, 64 * 1024)
  assert.equal(Config({}).timeoutMs, 120_000)
  assert.equal(Config({}).maxSkillFileBytes, 256 * 1024)
})

test('the studio config accepts overrides', () => {
  assert.equal(Config({ skillsDir: 'C:/tmp/skills' }).skillsDir, 'C:/tmp/skills')
})
