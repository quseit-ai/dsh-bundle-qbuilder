import assert from 'node:assert/strict'
import { test } from 'node:test'
import { en, zh } from '../src/client/studio/locales.ts'

test('every studio string exists in both dictionaries', () => {
  assert.deepEqual(Object.keys(en).sort(), Object.keys(zh).sort())
})

test('the studio dictionary carries the visible copy', () => {
  for (const key of ['panel', 'title', 'intro', 'placeholder', 'send', 'compile', 'coverage', 'skip', 'cancel']) {
    assert.equal(typeof en[key], 'string')
    assert.equal(typeof zh[key], 'string')
  }
})
