import type { UserConfig } from 'tsdown'

/** Node-only probe: one entry, no client preset, no asset handling. */
export default (): UserConfig => ({
  entry: ['src/index.ts'],
  outDir: 'lib',
  format: 'esm',
  // `main`/`exports` name lib/index.js; tsdown's default ESM suffix is .mjs.
  outExtensions: () => ({ js: '.js' }),
})
