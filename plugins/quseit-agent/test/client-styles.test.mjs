import assert from 'node:assert/strict'
import { join, resolve } from 'node:path'
import { test } from 'node:test'

import {
  registrationBanner,
  registrationFooter,
  styleModuleSource,
  stylesheetKey,
} from '../../../tools/client-bundle/client-styles.ts'

const ID = 'dsh-test-plugin'

/** Attribute name of a `data-*` key in a generated selector, in dataset spelling. */
function datasetKey(name) {
  return name.startsWith('data-')
    ? name.slice(5).replace(/-([a-z])/gu, (_match, letter) => letter.toUpperCase())
    : name
}

/** One `<style>` element of the stub document, with the dataset the generated code writes. */
function styleTag() {
  return {
    tagName: 'STYLE',
    textContent: '',
    dataset: {},
    removed: false,
    remove() { this.removed = true },
  }
}

/** Minimal document: the generated installer only needs head, createElement, and two selectors. */
function createDocument() {
  const head = {
    children: [],
    appendChild(node) { this.children.push(node); return node },
  }
  const live = () => head.children.filter(node => !node.removed)
  const document = {
    head,
    createElement(tag) {
      assert.equal(tag, 'style')
      return styleTag()
    },
    querySelectorAll(selector) {
      const attributes = [...selector.matchAll(/\[([a-z-]+)(?:="([^"]*)")?\]/gu)].map(([, name, value]) => [name, value])
      return live().filter(node => attributes.every(([name, value]) => {
        const actual = node.dataset[datasetKey(name)]
        return value === undefined ? actual !== undefined : actual === value
      }))
    },
    querySelector(selector) {
      return document.querySelectorAll(selector)[0] ?? null
    },
  }
  return document
}

/** Module source without its `export`, which a Function body cannot carry, in its own block scope. */
function evaluable(source) {
  const body = source
    .replace(/^export default (.*);$/mu, 'const __styleExports = $1;')
    .replace(/^export \{\};$/mu, '')
  return `{\n${body}\n}`
}

/** Register one bundle and materialize it, as the module system does. */
function materialize({ id = ID, modules, document = createDocument(), asset = reference => `resolved:${reference}` }) {
  const registrations = []
  const source = [
    registrationBanner({ id }),
    'var module = { exports: {} }; var exports = module.exports;',
    ...modules.map(evaluable),
    registrationFooter(),
  ].join('\n')
  new Function('window', 'document', source)(
    { __ModuleLoader__: { load: registration => registrations.push(registration) } },
    document,
  )
  assert.equal(registrations.length, 1)
  const registration = registrations[0]
  const requireStub = () => { throw new Error('unexpected require') }
  requireStub.asset = asset
  const exports = registration.factory(requireStub)
  return { registration, exports, document }
}

/** Fallback tags the stub document still holds, by their `data-plugin-css` id. */
function fallbackTags(document) {
  return document.head.children.filter(node => !node.removed && node.dataset.pluginCss !== undefined)
}

test('a stylesheet is keyed by its path within the owning package', () => {
  const packageDir = resolve('package-under-test')
  assert.equal(
    stylesheetKey(packageDir, join(packageDir, 'src', 'client', 'App.module.css')),
    'src/client/App.module.css',
  )
})

test('a stylesheet outside the package keeps the build machine layout out of its key', () => {
  const key = stylesheetKey(resolve('package-under-test'), resolve('elsewhere', 'vendor.css'))
  assert.match(key, /^external\/vendor\.css-[0-9a-f]{8}$/u)
  assert.doesNotMatch(key, /elsewhere/u)
})

test('a chunk registration names its chunk', () => {
  const banner = registrationBanner({ id: ID, chunkFileName: 'client.settings.js' })
  assert.match(banner, /return \{ id: "dsh-test-plugin", chunk: "client\.settings\.js", factory: \(require\) => \{$/u)
})

test('the registration publishes stylesheet descriptors through meta()', () => {
  const { registration } = materialize({
    modules: [styleModuleSource({
      path: 'src/client/App.module.css',
      css: '.h_a{background:url(__dshAsset0__)}',
      references: new Map([['__dshAsset0__', 'plugins/dsh-test-plugin/assets/logo.png']]),
      classMap: { a: 'h_a' },
    })],
  })

  assert.equal(registration.id, ID)
  assert.equal(typeof registration.meta, 'function')
  const { stylesheets } = registration.meta()
  assert.deepEqual(Object.keys(stylesheets), ['src/client/App.module.css'])
  assert.equal(
    stylesheets['src/client/App.module.css'].text({ asset: reference => `resolved:${reference}` }),
    '.h_a{background:url(resolved:plugins/dsh-test-plugin/assets/logo.png)}',
  )
})

test('metadata stays lazy: nothing is published before the factory runs', () => {
  const registrations = []
  const source = [
    registrationBanner({ id: ID }),
    'var module = { exports: {} }; var exports = module.exports;',
    evaluable(styleModuleSource({ path: 'src/client/App.module.css', css: '.h_a{color:red}', references: new Map() })),
    registrationFooter(),
  ].join('\n')
  new Function('window', 'document', source)(
    { __ModuleLoader__: { load: registration => registrations.push(registration) } },
    createDocument(),
  )
  assert.deepEqual(registrations[0].meta().stylesheets, {})
})

test('a runtime that ignores meta still gets a fallback style tag', () => {
  const { document } = materialize({
    modules: [styleModuleSource({
      path: 'src/client/App.module.css',
      css: '.h_a{background:url(__dshAsset0__)}',
      references: new Map([['__dshAsset0__', 'plugins/dsh-test-plugin/assets/logo.png']]),
      classMap: { a: 'h_a' },
    })],
  })

  const tags = fallbackTags(document)
  assert.equal(tags.length, 1)
  assert.equal(tags[0].dataset.plugin, ID)
  assert.equal(tags[0].dataset.pluginCss, `${ID}/src/client/App.module.css`)
  assert.equal(tags[0].textContent, '.h_a{background:url(resolved:plugins/dsh-test-plugin/assets/logo.png)}')
})

test('a fallback tag of an earlier build is updated instead of skipped', () => {
  const document = createDocument()
  const stale = styleTag()
  stale.dataset.plugin = ID
  stale.dataset.pluginCss = `${ID}/src/client/App.module.css`
  stale.textContent = '.old_build{color:red}'
  document.head.appendChild(stale)

  materialize({
    document,
    modules: [styleModuleSource({ path: 'src/client/App.module.css', css: '.new_build{color:blue}', references: new Map() })],
  })

  assert.equal(fallbackTags(document).length, 1)
  assert.equal(stale.textContent, '.new_build{color:blue}')
})

test('fallback tags this build no longer owns are swept, and other packages keep theirs', () => {
  const document = createDocument()
  const removedStylesheet = styleTag()
  removedStylesheet.dataset.plugin = ID
  removedStylesheet.dataset.pluginCss = `${ID}/src/client/Removed.module.css`
  const earlierPresetTag = styleTag()
  earlierPresetTag.dataset.plugin = ID
  earlierPresetTag.dataset.pluginCss = `${ID}/App.module.css`
  const foreign = styleTag()
  foreign.dataset.plugin = 'dsh-other-plugin'
  foreign.dataset.pluginCss = 'dsh-other-plugin/src/client/App.module.css'
  for (const tag of [removedStylesheet, earlierPresetTag, foreign]) document.head.appendChild(tag)

  materialize({
    document,
    modules: [styleModuleSource({ path: 'src/client/App.module.css', css: '.h_a{color:red}', references: new Map() })],
  })

  assert.equal(removedStylesheet.removed, true)
  assert.equal(earlierPresetTag.removed, true)
  assert.equal(foreign.removed, false)
  assert.deepEqual(
    fallbackTags(document).map(tag => tag.dataset.pluginCss).sort(),
    ['dsh-other-plugin/src/client/App.module.css', `${ID}/src/client/App.module.css`],
  )
})

test('every stylesheet of one bundle keeps its own tag and descriptor', () => {
  const { registration, document } = materialize({
    modules: [
      styleModuleSource({ path: 'src/client/A.module.css', css: '.h_a{color:red}', references: new Map(), classMap: { a: 'h_a' } }),
      styleModuleSource({ path: 'src/client/B.module.css', css: '.h_b{color:blue}', references: new Map() }),
    ],
  })

  assert.deepEqual(
    fallbackTags(document).map(tag => [tag.dataset.pluginCss, tag.textContent]),
    [
      [`${ID}/src/client/A.module.css`, '.h_a{color:red}'],
      [`${ID}/src/client/B.module.css`, '.h_b{color:blue}'],
    ],
  )
  assert.deepEqual(Object.keys(registration.meta().stylesheets).sort(), ['src/client/A.module.css', 'src/client/B.module.css'])
})

test('a renderer that asks for metadata retires the fallback tags', () => {
  const { registration, document } = materialize({
    modules: [styleModuleSource({ path: 'src/client/App.module.css', css: '.h_a{color:red}', references: new Map() })],
  })

  assert.equal(fallbackTags(document).length, 1)
  registration.meta()
  assert.deepEqual(fallbackTags(document), [])
})
