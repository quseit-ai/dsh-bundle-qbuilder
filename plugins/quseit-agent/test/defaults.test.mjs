import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'

import {
  BUILTIN_BRAND_FILE, defaultBrandSnapshot, isDesktopProfile, resolveBrand,
  resolveBuiltinBrandFile,
} from '../src/store/brand.ts'

const PLUGIN_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

test('the bundled brand file resolves from both source and built entry layouts', () => {
  const source = resolveBuiltinBrandFile(
    pathToFileURL(join(PLUGIN_ROOT, 'src', 'store', 'brand.ts')).href,
  )
  const built = resolveBuiltinBrandFile(
    pathToFileURL(join(PLUGIN_ROOT, 'lib', 'store.js')).href,
  )
  assert.equal(source, join(PLUGIN_ROOT, 'brand.yml'))
  assert.equal(built, join(PLUGIN_ROOT, 'brand.yml'))
})

test('the Desktop profile is recognized from its profile root', () => {
  assert.equal(isDesktopProfile('file:///home/me/.dsh/profiles/desktop/'), true)
  assert.equal(isDesktopProfile('file:///C:/Users/me/AppData/Local/dshx-desktop/profiles/desktop/'), true)
  assert.equal(isDesktopProfile('file:///home/me/.dsh/profiles/web/'), false)
  assert.equal(isDesktopProfile(undefined), false)
})

test('a Desktop install defaults to the site platform account', () => {
  assert.deepEqual(defaultBrandSnapshot(true), {
    productName: 'DeepSeek Harness',
    replaceLogo: true,
    auth: { enabled: true, apiBaseUrl: 'https://api.quseit.cn', orgCode: 'QUSEIT66', aasPlatform: true },
    skillsStoreHomeUrl: 'https://www.quseit.com/dsh-qbuilder/',
  })
})

test('a Web install leaves the site account to the skill store', () => {
  assert.deepEqual(defaultBrandSnapshot(false).auth, {
    enabled: false, apiBaseUrl: '', orgCode: '', aasPlatform: true,
  })
})

test('both surfaces link sign-up visitors to the product page', () => {
  assert.equal(defaultBrandSnapshot(true).skillsStoreHomeUrl, 'https://www.quseit.com/dsh-qbuilder/')
  assert.equal(defaultBrandSnapshot(false).skillsStoreHomeUrl, 'https://www.quseit.com/dsh-qbuilder/')
})

test('the bundle ships the default brand file', async () => {
  const text = await readFile(BUILTIN_BRAND_FILE, 'utf8')
  assert.match(text, /^product:\r?\n {2}name: DeepSeek Harness\r?$/mu)
  assert.match(text, /^ {2}replace_logo: false\r?$/mu)
})

test('the bundled brand file supplies defaults when no deployment file exists', async () => {
  const brand = await resolveBrand(undefined, join(tmpdir(), `dshx-missing-brand-${String(process.pid)}.yml`))
  assert.equal(brand.productName, 'DeepSeek Harness')
  assert.deepEqual(brand.auth, defaultBrandSnapshot(false).auth)
})

test('a deployed brand.yml overrides the bundled default and keeps the surface defaults', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dshx-brand-'))
  const file = join(home, 'brand.yml')
  await writeFile(file, 'product:\n  name: QBuilder\n')
  try {
    const web = await resolveBrand(undefined, file)
    assert.equal(web.productName, 'QBuilder')
    // The bundled brand.yml opts out, and a deployed file that omits the key
    // inherits that default key by key.
    assert.equal(web.replaceLogo, false)
    assert.deepEqual(web.auth, defaultBrandSnapshot(false).auth)
    const desktop = await resolveBrand('file:///home/me/.dsh/profiles/desktop/', file)
    assert.equal(desktop.productName, 'QBuilder')
    assert.deepEqual(desktop.auth, defaultBrandSnapshot(true).auth)
  } finally {
    await rm(home, { recursive: true })
  }
})

test('a deployed brand.yml can keep the official logo', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dshx-brand-'))
  const file = join(home, 'brand.yml')
  await writeFile(file, 'product:\n  name: DeepSeek Harness\n  replace_logo: false\n')
  try {
    assert.equal((await resolveBrand(undefined, file)).replaceLogo, false)
  } finally {
    await rm(home, { recursive: true })
  }
})

test('brand.yml rejects a non-boolean replace_logo', async () => {
  const home = await mkdtemp(join(tmpdir(), 'dshx-brand-'))
  const file = join(home, 'brand.yml')
  await writeFile(file, 'product:\n  name: DeepSeek Harness\n  replace_logo: "true"\n')
  try {
    await assert.rejects(resolveBrand(undefined, file), /product\.replace_logo must be a boolean/)
  } finally {
    await rm(home, { recursive: true })
  }
})
