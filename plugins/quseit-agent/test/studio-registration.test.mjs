import assert from 'node:assert/strict'
import { test } from 'node:test'
import { apply } from '../src/studio/index.ts'

test('the component registers both exact routes through webServer', () => {
  const registered = []
  const ctx = {
    get: () => undefined,
    effect: (factory) => factory(),
    webServer: { register: options => { registered.push(options); return () => {} } },
    connection: { admit: () => ({}) },
    logger: { warn() {} },
    llm: {},
  }
  apply(ctx, {
    skillsDir: 'C:/tmp/skills',
    maxBodyBytes: 1024,
    timeoutMs: 1000,
    maxSkillFileBytes: 1024,
  })
  assert.deepEqual(registered.map(entry => entry.path).sort(), [
    '/api/skill-studio/chat',
    '/api/skill-studio/compile',
  ])
  assert.ok(registered.every(entry => entry.kind === 'exact'))
})
