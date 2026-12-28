/**
 * Stylesheet delivery for the client bundles the vendored preset builds.
 *
 * DSH 0.2.2-rc.2 (`client-module-metadata`) moved stylesheet installation from
 * the module factory to the renderer: a registration may carry `meta()`, whose
 * `stylesheets` record is keyed by each stylesheet's path within the owning
 * package and whose descriptors produce their text lazily through
 * `context.asset()`. Runtimes older than that ignore `meta`, so every
 * stylesheet also keeps a factory-time fallback tag for them.
 *
 * The fallback exists because Modules no longer removes the tags an earlier
 * preset injected: a plugin that is disabled or live-replaced keeps them until
 * the page reloads, and an earlier-preset replacement keeps the old text. A
 * fallback installer therefore updates the tag it finds instead of skipping it,
 * and sweeps the tags this build no longer owns. `meta()` drops the fallback
 * tags as soon as a renderer asks for metadata, so a renderer-owned stylesheet
 * is never duplicated and an opted-in `__unstable_enable_client_isolation:
 * style` scope is not bypassed by a global copy.
 *
 * Repository-original module: `tsdown.client.ts` stays a vendored copy that
 * only wires these generators in.
 */
import { createHash } from 'node:crypto'
import { basename, isAbsolute, relative, sep } from 'node:path'

/** Identifier of the per-registration stylesheet collector that `meta()` publishes. */
export const STYLE_SHEETS_BINDING = '__dshStylesheets_5f8e2c1a9b7d'

/** Identifier of the per-registration fallback installer for runtimes that ignore `meta`. */
export const STYLE_INSTALL_BINDING = '__dshInstallStyle_5f8e2c1a9b7d'

/** Identifier of the package id every selector of this registration is scoped to. */
export const STYLE_OWNER_BINDING = '__dshStyleOwner_5f8e2c1a9b7d'

/** Identifier of one stylesheet module's lazy text producer. */
const STYLE_TEXT_BINDING = '__dshSheetText_5f8e2c1a9b7d'

/** One compiled stylesheet a client module contributes to its registration. */
export interface StyleModuleOptions {
  /** Path of the stylesheet within the owning package; the `meta().stylesheets` key. */
  readonly path: string
  /** Compiled stylesheet text, still carrying the `url()` placeholders of its asset references. */
  readonly css: string
  /** Reference of each placeholder `css` carries, keyed by that placeholder. */
  readonly references: ReadonlyMap<string, string>
  /** CSS Modules class map of the stylesheet; absent for a global stylesheet. */
  readonly classMap?: Readonly<Record<string, string>>
}

/** One registration the bundle hands to `window.__ModuleLoader__.load`. */
export interface RegistrationOptions {
  /** Package id of the bundle, which owns every stylesheet it registers. */
  readonly id: string
  /** File name of a package-local chunk; omitted for the entry registration. */
  readonly chunkFileName?: string
}

/**
 * Key one stylesheet takes in `meta().stylesheets`: its path within the owning
 * package, in POSIX spelling. A stylesheet outside the package cannot be named
 * that way without publishing the build machine's layout, so it takes a
 * synthetic key that stays unique within the bundle.
 * @param packageDir - the package's own directory.
 * @param fileId - physical path of the stylesheet.
 * @returns the descriptor key.
 */
export function stylesheetKey(packageDir: string, fileId: string): string {
  const below = relative(packageDir, fileId)
  if (below !== '' && !isAbsolute(below) && below !== '..' && !below.startsWith(`..${sep}`)) {
    return below.split(sep).join('/')
  }
  return `external/${basename(fileId)}-${createHash('sha256').update(fileId).digest('hex').slice(0, 8)}`
}

/**
 * Compile stylesheet text into a JavaScript expression that passes every
 * package-asset reference through a resolver the caller supplies.
 * @param css - stylesheet text after the `url()` rewrite.
 * @param references - reference of each placeholder the rewrite inserted into this stylesheet.
 * @returns a string literal, or a concatenation of literals and `asset(...)` calls.
 */
export function stylesheetTextSource(css: string, references: ReadonlyMap<string, string>): string {
  if (references.size === 0) return JSON.stringify(css)
  const parts: string[] = []
  let last = 0
  for (const match of css.matchAll(new RegExp([...references.keys()].join('|'), 'gu'))) {
    parts.push(JSON.stringify(css.slice(last, match.index)), `asset(${JSON.stringify(references.get(match[0]) as string)})`)
    last = match.index + match[0].length
  }
  parts.push(JSON.stringify(css.slice(last)))
  return parts.join(' + ')
}

/**
 * Source of the virtual module one compiled stylesheet becomes. The module
 * registers its descriptor for `meta().stylesheets` and installs the fallback
 * tag a runtime without metadata support needs.
 * @param options - the stylesheet's key, text, asset references, and class map.
 * @returns module source, with the class map as its default export.
 */
export function styleModuleSource(options: StyleModuleOptions): string {
  const source = [
    `const ${STYLE_TEXT_BINDING} = (asset) => ${stylesheetTextSource(options.css, options.references)};`,
    `${STYLE_SHEETS_BINDING}[${JSON.stringify(options.path)}] = { text: (context) => ${STYLE_TEXT_BINDING}(context.asset) };`,
    `${STYLE_INSTALL_BINDING}(${JSON.stringify(options.path)}, ${STYLE_TEXT_BINDING}(require.asset));`,
    options.classMap === undefined ? 'export {};' : `export default ${JSON.stringify(options.classMap)};`,
  ]
  return source.join('\n')
}

/**
 * Opening half of one registration: the collector and fallback installer of
 * this bundle's own scope, then the registration object up to its factory body.
 * The registration is built inside an immediately invoked arrow so that several
 * bundles concatenated into one script declare no shared top-level binding.
 * @param options - package id and chunk file name of the registration.
 * @returns the bundle banner, ending inside the factory body.
 */
export function registrationBanner(options: RegistrationOptions): string {
  const owner = JSON.stringify(options.id)
  const chunk = options.chunkFileName === undefined ? '' : `chunk: ${JSON.stringify(options.chunkFileName)}, `
  return [
    'window.__ModuleLoader__.load((() => {',
    `const ${STYLE_OWNER_BINDING} = ${owner};`,
    `const ${STYLE_SHEETS_BINDING} = {};`,
    `const ${STYLE_INSTALL_BINDING} = (path, text) => {`,
    '  if (typeof document === "undefined" || document.head === null) return;',
    `  const prefix = ${STYLE_OWNER_BINDING} + "/";`,
    '  const tagId = prefix + path;',
    `  for (const stale of document.querySelectorAll('style[data-plugin="' + ${STYLE_OWNER_BINDING} + '"][data-plugin-css]')) {`,
    '    const value = stale.dataset.pluginCss ?? "";',
    '    const key = value.startsWith(prefix) ? value.slice(prefix.length) : "";',
    `    if (value !== tagId && !Object.prototype.hasOwnProperty.call(${STYLE_SHEETS_BINDING}, key)) stale.remove();`,
    '  }',
    '  let tag = document.querySelector(\'style[data-plugin-css="\' + tagId + \'"]\');',
    '  if (tag === null) {',
    '    tag = document.createElement("style");',
    `    tag.dataset.plugin = ${STYLE_OWNER_BINDING};`,
    '    tag.dataset.pluginCss = tagId;',
    '    document.head.appendChild(tag);',
    '  }',
    '  if (tag.textContent !== text) tag.textContent = text;',
    '};',
    `return { id: ${owner}, ${chunk}factory: (require) => {`,
  ].join('\n')
}

/**
 * Closing half of one registration: the factory's return, the `meta()` that
 * publishes the collector and retires the fallback tags, and the invocation
 * that hands the registration to the module loader.
 * @returns the bundle footer.
 */
export function registrationFooter(): string {
  return [
    'return module.exports; }, meta: () => {',
    '  try {',
    '    if (typeof document !== "undefined") {',
    `      for (const tag of document.querySelectorAll('style[data-plugin="' + ${STYLE_OWNER_BINDING} + '"][data-plugin-css]')) tag.remove();`,
    '    }',
    '  } catch {}',
    `  return { stylesheets: ${STYLE_SHEETS_BINDING} };`,
    '} }; })());',
  ].join('\n')
}
