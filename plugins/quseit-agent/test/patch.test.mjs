import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { load } from 'js-yaml'

const patch = load(readFileSync(new URL('../cordis.patch.yml', import.meta.url), 'utf8'))
const inserted = patch.flatMap(item => item.insert ?? [])

test('the patch inserts exactly the three site rows in order', () => {
  assert.deepEqual(inserted.map(row => row.id), ['quseit-skill-store', 'quseit-skill-studio', 'quseit-agent'])
})

test('component rows name subpaths, the carrier names the package exactly', () => {
  const byId = Object.fromEntries(inserted.map(row => [row.id, row]))
  assert.equal(byId['quseit-skill-store'].name, 'dsh-quseit-agent/store')
  assert.equal(byId['quseit-skill-studio'].name, 'dsh-quseit-agent/studio')
  assert.equal(byId['quseit-agent'].name, 'dsh-quseit-agent')
})

test('the stock account-settings override carries over verbatim', () => {
  assert.deepEqual(
    patch.find(item => item.id === 'ui-settings-account'),
    { id: 'ui-settings-account', disabled: false },
  )
})
