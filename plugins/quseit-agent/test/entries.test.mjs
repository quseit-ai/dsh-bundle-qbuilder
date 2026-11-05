import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { test } from 'node:test'

const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))

test('exports map every runtime entry to a built artifact', () => {
  for (const [specifier, target] of [
    ['.', pkg.exports['.']],
    ['./store', pkg.exports['./store']],
    ['./studio', pkg.exports['./studio']],
    ['./client', pkg.exports['./client']],
  ]) {
    assert.equal(typeof target, 'string', `${specifier} must be a string export`)
    assert.ok(existsSync(new URL(`../${target}`, import.meta.url)), `${target} missing — run: pnpm --filter dsh-quseit-agent run bundle`)
  }
})

test('component locales are exported for the plugin manager display names', () => {
  for (const specifier of [
    './locale/en.json', './store/locale/en.json', './studio/locale/en.json',
    './locale/zh.json', './store/locale/zh.json', './studio/locale/zh.json',
  ]) {
    assert.ok(existsSync(new URL(`../${pkg.exports[specifier]}`, import.meta.url)), `${specifier} target missing`)
  }
})
