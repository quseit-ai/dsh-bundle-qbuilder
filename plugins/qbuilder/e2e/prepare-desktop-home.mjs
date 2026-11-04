/**
 * Prepare an isolated `$DSH_HOME` for a Desktop smoke run.
 *
 * Clones the installed `desktop` profile's manifest and links its
 * `node_modules`, then adds the site-local bundle and its packages so the
 * Desktop host boots the same brand and skill store as the web profile. The
 * installed profile itself is never modified.
 *
 * Usage: `node e2e/prepare-desktop-home.mjs <home-dir>`
 */

import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

// One package now carries the bundle row, the Host halves, and the browser
// halves; the isolated home links only it.
const PACKAGES = ['dsh-bundle-qbuilder']

const home = resolve(process.argv[2] ?? join(process.env.LOCALAPPDATA ?? homedir(), 'Temp', 'dshx-desktop-home'))
const pluginRoot = resolve(import.meta.dirname, '..')
const source = join(process.env.USERPROFILE ?? homedir(), '.dsh', 'profiles', 'desktop')
const profile = join(home, 'profiles', 'desktop')

if (!existsSync(join(source, 'node_modules'))) {
  throw new Error(`No installed desktop profile at ${source}; start Desktop once first.`)
}

rmSync(home, { recursive: true, force: true })
mkdirSync(profile, { recursive: true })

const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
manifest.dependencies ??= {}
for (const name of PACKAGES) {
  manifest.dependencies[name] = `link:${pluginRoot.replaceAll('\\', '/')}`
}
manifest.dsh ??= {}
manifest.dsh.profile ??= {}
manifest.dsh.profile.bundles ??= []
if (!manifest.dsh.profile.bundles.includes('dsh-bundle-qbuilder')) {
  manifest.dsh.profile.bundles.push('dsh-bundle-qbuilder')
}
writeFileSync(join(profile, 'package.json'), `${JSON.stringify(manifest, undefined, 2)}\n`)
copyFileSync(join(source, 'cordis.yml'), join(profile, 'cordis.yml'))
symlinkSync(join(source, 'node_modules'), join(profile, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir')
for (const name of PACKAGES) {
  const destination = join(profile, 'node_modules', name)
  // An installed profile may already link the bundle closure; the shared
  // junction is then sufficient and re-linking would collide.
  if (existsSync(destination)) continue
  symlinkSync(pluginRoot, destination, process.platform === 'win32' ? 'junction' : 'dir')
}
writeFileSync(join(home, 'brand.yml'), [
  'auth:',
  '  enabled: true',
  '  api_base_url: https://api.quseit.cn',
  '  org_code: QUSEIT66',
  '  aas_platform: true',
  '',
].join('\n'))

console.log(home)
