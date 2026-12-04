import assert from 'node:assert/strict'
import { test } from 'node:test'

import { InvalidApiBaseUrlError, normalizeApiBaseUrl } from '../src/store/store/network.ts'

test('an http(s) origin passes through without its trailing slash', () => {
  assert.equal(normalizeApiBaseUrl('https://api.quseit.cn'), 'https://api.quseit.cn')
  assert.equal(normalizeApiBaseUrl('https://api.quseit.cn/'), 'https://api.quseit.cn')
  assert.equal(normalizeApiBaseUrl('  http://localhost:8000//  '), 'http://localhost:8000')
})

test('a path prefix is kept so a reverse-proxied deployment still works', () => {
  assert.equal(normalizeApiBaseUrl('https://example.com/platform/'), 'https://example.com/platform')
})

test('an empty or blank address means "restore the default"', () => {
  assert.equal(normalizeApiBaseUrl(''), '')
  assert.equal(normalizeApiBaseUrl('   '), '')
  assert.equal(normalizeApiBaseUrl(' / '), '')
})

test('a non-URL value is rejected', () => {
  for (const value of ['api.quseit.cn', 'not a url', '://missing-scheme']) {
    assert.throws(() => normalizeApiBaseUrl(value), InvalidApiBaseUrlError, value)
  }
})

test('a non-http scheme is rejected', () => {
  for (const value of ['ftp://api.quseit.cn', 'javascript:alert(1)', 'file:///etc/passwd']) {
    assert.throws(() => normalizeApiBaseUrl(value), InvalidApiBaseUrlError, value)
  }
})
