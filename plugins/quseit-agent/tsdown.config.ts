import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import type { TsdownPlugin, UserConfig } from 'tsdown'
import { clientBundle } from '../../tools/client-bundle/tsdown.client.ts'
import { stripBuildRoot } from './src/build/regions.ts'

/**
 * Carry image imports inline instead of emitting package assets.
 *
 * The packaged Desktop runtime this bundle is installed into (0.2.1-rc.3)
 * predates the package-asset route: neither its browser module table provides
 * `require.asset` nor its Host serves `/plugins/<package>/assets/`, so the
 * preset's default asset emission throws at factory execution and fails the
 * whole boot with "require.asset is not a function". A data URI needs neither,
 * and renders the same on newer runtimes.
 */
const INLINE_PNG_PREFIX = '\0qbuilder-inline-png:'

const inlinePng: TsdownPlugin = {
  name: 'qbuilder-inline-png',
  resolveId(source, importer) {
    if (!source.endsWith('.png') || importer === undefined) return null
    return `${INLINE_PNG_PREFIX}${resolve(dirname(importer), source)}`
  },
  load(id) {
    if (!id.startsWith(INLINE_PNG_PREFIX)) return null
    const file = id.slice(INLINE_PNG_PREFIX.length)
    this.addWatchFile(file)
    const base64 = readFileSync(file).toString('base64')
    return `export default ${JSON.stringify(`data:image/png;base64,${base64}`)}`
  },
}

/**
 * Keep the build machine's directory layout out of the delivered bundle.
 *
 * The shared client preset names virtual CSS modules after their absolute
 * stylesheet path, and `inlinePng` does the same for images; Rolldown copies
 * those ids into `//#region` comments. That is harmless at runtime, but this
 * package is handed to other machines, and the artifact should not reveal (or
 * make people debug against) the builder's paths.
 */
const relativeRegions: TsdownPlugin = {
  name: 'qbuilder-relative-regions',
  renderChunk(code) {
    // `map: null` keeps the mappings produced for the untouched code: only
    // unmapped region comments are rewritten, so no mapping moves.
    return { code: stripBuildRoot(code, resolve(import.meta.dirname, '../..')), map: null }
  },
}

const build = clientBundle(import.meta.dirname, ['src/index.ts', 'src/store.ts', 'src/studio.ts'])

// One package carries both halves: three host entries build the Node plugins
// that the component and carrier rows mount (lib/index.js, lib/store.js,
// lib/studio.js), and the preset also builds src/client/index.ts into the
// browser bundle that exports["./client"] declares.
export default (inlineConfig: Pick<UserConfig, 'env'>): UserConfig[] =>
  build(inlineConfig).map(config => ({
    ...config,
    plugins: [inlinePng, relativeRegions, ...(config.plugins ?? [])],
  }))
