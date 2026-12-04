import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { dirname, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const SOURCE = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src', 'store', 'store', 'index.ts')

/**
 * The web server refuses two routes sharing a (kind, path), so a GET-only and
 * a POST-only pair on one path is a boot failure. Multi-method paths must be
 * registered once with an array. This guards the store's route table.
 */
test('each store exact path is registered exactly once', async () => {
  const text = await readFile(SOURCE, 'utf8')
  const paths = [...text.matchAll(/\broute\((?:'[^']*'|\[[^\]]*\]),\s*'([^']+)'/gu)].map(match => match[1])
  assert.ok(paths.length > 0, 'no route registrations found')
  const seen = new Set()
  for (const path of paths) {
    assert.ok(!seen.has(path), `duplicate exact route: ${path}`)
    seen.add(path)
  }
})
