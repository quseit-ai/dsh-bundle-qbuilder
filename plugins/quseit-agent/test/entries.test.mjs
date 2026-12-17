import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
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

test('the carrier manifest and all three rows resolve the same bounded site icon', () => {
  assert.equal(pkg.icon, 'assets/icon.png')
  const manifestIcon = new URL(`../${pkg.icon}`, import.meta.url)
  assert.ok(existsSync(manifestIcon), 'manifest icon missing')
  assert.ok(statSync(manifestIcon).size <= 256 * 1024, 'manifest icon exceeds the host 256 KiB limit')
  for (const specifier of ['./icon', './store/icon', './studio/icon']) {
    const target = pkg.exports[specifier]
    assert.equal(typeof target, 'string', `${specifier} must map to the shipped icon file`)
    const file = new URL(`../${target}`, import.meta.url)
    assert.ok(existsSync(file), `${specifier} target missing`)
    assert.equal(statSync(file).size, statSync(manifestIcon).size, `${specifier} should resolve the same icon`)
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

test('each locale directory holds only language-id files with meta display fields', () => {
  // The Host scans the directory of the resolved English locale and rejects
  // any other filename (app-boot package-meta.ts:124-145), reading
  // `meta.title`/`meta.description` — flat fields are ignored.
  for (const dir of ['locale', 'store/locale', 'studio/locale']) {
    const names = readdirSync(new URL(`../${dir}`, import.meta.url)).filter(name => name.endsWith('.json'))
    assert.ok(names.length > 0, `${dir} must ship locale files`)
    for (const name of names) {
      assert.match(name.slice(0, -5), /^[A-Za-z]{2,8}(?:-[A-Za-z0-9]{1,8})*$/u, `${dir}/${name} is not a language id`)
      const parsed = JSON.parse(readFileSync(new URL(`../${dir}/${name}`, import.meta.url), 'utf8'))
      assert.equal(typeof parsed.meta?.title, 'string', `${dir}/${name} needs meta.title`)
      assert.equal(typeof parsed.meta?.description, 'string', `${dir}/${name} needs meta.description`)
    }
  }
})
