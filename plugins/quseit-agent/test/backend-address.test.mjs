import assert from 'node:assert/strict'
import { test } from 'node:test'

import { privateAddressProblem } from '../src/client/store/settings/backend-address.ts'

test('an empty private deployment address must be filled in', () => {
  assert.equal(privateAddressProblem(''), 'required')
  assert.equal(privateAddressProblem('   '), 'required')
})

test('http and https addresses are accepted', () => {
  for (const value of [
    'http://127.0.0.1:8000',
    'https://hub.example.com',
    '  https://hub.example.com/base/  ',
    'HTTP://localhost:9000',
  ]) {
    assert.equal(privateAddressProblem(value), undefined, value)
  }
})

test('an address that does not start with http:// or https:// is rejected', () => {
  for (const value of [
    'hub.example.com',
    'http://',
    'https://',
    'ftp://hub.example.com',
    'ws://hub.example.com',
    'javascript:alert(1)',
    'http://hub example.com',
  ]) {
    assert.equal(privateAddressProblem(value), 'invalid', value)
  }
})
