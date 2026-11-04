import assert from 'node:assert/strict'
import { test } from 'node:test'

import { stripBuildRoot } from '../src/build/regions.ts'

const ROOT = 'C:\\build\\root'

test('Windows module ids become relative inside region comments', () => {
  const code = [
    '//#region \\0dsh-css:C:\\build\\root\\src\\site.css.mjs',
    'var css = 1;',
    '//#endregion',
  ].join('\n')
  const stripped = stripBuildRoot(code, ROOT)
  assert.match(stripped, /^\/\/#region \\0dsh-css:src\\site\.css\.mjs/u)
  assert.doesNotMatch(stripped, /C:\\build\\root/u)
  assert.match(stripped, /var css = 1;/u)
})

test('single-statement virtual modules keep the root out of their line comment', () => {
  const code = [
    '// \\0dsh-css:C:\\build\\root\\src\\a.css.mjs',
    'const css = 1;',
  ].join('\n')
  assert.equal(stripBuildRoot(code, ROOT), '// \\0dsh-css:src\\a.css.mjs\nconst css = 1;')
})

test('POSIX spellings of the same root become relative', () => {
  const code = '//#region \\0qbuilder-inline-png:C:/build/root/src/logo.png'
  const stripped = stripBuildRoot(code, ROOT)
  assert.equal(stripped, '//#region \\0qbuilder-inline-png:src/logo.png')
})

test('a root with other separators and a trailing slash still matches', () => {
  const code = '//#region \\0dsh-css:C:/build/root/src/a.css.mjs'
  const stripped = stripBuildRoot(code, `${ROOT.replaceAll('\\', '/')}/`)
  assert.equal(stripped, '//#region \\0dsh-css:src/a.css.mjs')
})

test('code outside region comments keeps any mention of the root', () => {
  const code = `const home = '${ROOT}';\n//#region ${ROOT}\\src\\a.ts\nconst a = 1;`
  const stripped = stripBuildRoot(code, ROOT)
  assert.equal(stripped, `const home = '${ROOT}';\n//#region src\\a.ts\nconst a = 1;`)
})

test('code that never mentions the root is returned unchanged', () => {
  const code = '//#region src/a.ts\nexport const a = 1;'
  assert.equal(stripBuildRoot(code, '/build/root'), code)
  assert.equal(stripBuildRoot(code, ''), code)
})
