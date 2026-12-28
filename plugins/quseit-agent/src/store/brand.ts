import { existsSync } from 'node:fs'
import { readFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import type { Context } from '@deepseek-ai/cordis'
import { dshHomePath } from '@deepseek-ai/dsh-home-paths'
import z from '@deepseek-ai/schemastery'
import { load as loadYaml } from 'js-yaml'

/**
 * Cordis service key of the brand snapshot. Host plugins read the same file:
 * `auth.api_base_url` and `auth.org_code` are the platform the skill store
 * signs in against, and `auth.aas_platform` decides the AgentSpace entry.
 * The plugin no longer injects the snapshot into the page or occupies the DSH
 * sidebar brand slots, so the DSH logo and title stay untouched; `product.*`
 * keys are still accepted for `brand.yml` compatibility.
 */
export const BRAND_SERVICE = 'dshxBrand'

/**
 * Walk up from a module file to its nearest package root and return the brand
 * file there. A fixed `../../` works from `src/store/brand.ts` but resolves to
 * the package's parent from the built `lib/store.js`, which made installed
 * builds silently fall back to the code defaults (and thus replace the logo
 * despite the bundled file saying not to).
 * @param moduleUrl - the importing module's URL (`import.meta.url`).
 * @returns the absolute path to the packaged `brand.yml`.
 */
export function resolveBuiltinBrandFile(moduleUrl: string): string {
  let directory = dirname(fileURLToPath(moduleUrl))
  for (let depth = 0; depth < 6; depth += 1) {
    if (existsSync(join(directory, 'package.json'))) return join(directory, 'brand.yml')
    const parent = dirname(directory)
    if (parent === directory) break
    directory = parent
  }
  return join(dirname(fileURLToPath(moduleUrl)), '..', '..', 'brand.yml')
}

/**
 * Package-owned brand file. It ships with the bundle so an install carries the
 * site's brand without a `$DSH_HOME` file; the deployed `brandFile` overrides
 * it key by key. A package without the file keeps the code defaults.
 */
export const BUILTIN_BRAND_FILE = resolveBuiltinBrandFile(import.meta.url)

/**
 * Brand snapshot published to host plugins. Field names follow the
 * qagent-compatible `brand.yml` semantics; `productName` and `replaceLogo`
 * stay for compatibility only — the plugin no longer replaces the DSH sidebar
 * logo or title. SaaS endpoints are empty and features report disabled when no
 * `brand.yml` is deployed.
 */
export interface BrandSnapshot {
  productName: string
  /** Kept for `brand.yml` compatibility; the DSH sidebar mark is not replaced. */
  replaceLogo: boolean
  auth: {
    enabled: boolean
    apiBaseUrl: string
    orgCode: string
    aasPlatform: boolean
  }
  /** Site page the sign-in dialog links to as its sign-up entry; empty hides it. */
  skillsStoreHomeUrl: string
}

export interface Config {
  brandFile: string
}

export const Config: z<Config> = z.object({
  brandFile: z.string().default(dshHomePath('brand.yml')),
})

export const name = 'dshx-brand'

/**
 * Whether this Host runs the Desktop shell's own profile. The boot
 * `cordis.yml` anchors `ctx.baseUrl` at the profile directory, and the shell
 * always owns `<DSH_HOME>/profiles/desktop` (`apps/desktop/src/paths.ts`); a
 * Web profile resolves from `<DSH_HOME>/profiles/<name>` instead.
 * @param baseUrl - the loader context's profile root URL.
 * @returns true for the Desktop profile.
 */
export function isDesktopProfile(baseUrl: string | undefined): boolean {
  return (baseUrl ?? '').endsWith('/profiles/desktop/')
}

/**
 * Shipped brand for this deployment. `brand.yml` is an optional override for
 * operators that rebrand a build; a packaged install needs no file at all.
 * A Desktop install defaults to this site's platform account — the same values
 * the harness's `custom/start-desktop.mjs` writes to an isolated home. The Web profile keeps
 * the empty account identity, but both surfaces advertise AgentSpace for the
 * account entitlement probe: the skill store asks for the platform sign-in
 * itself. Explicit keys in a deployed `brand.yml` still win over these
 * defaults. `dshx-client-ui-brand` carries the same name as its pre-injection
 * fallback.
 * @param desktop - whether the running profile belongs to the Desktop shell.
 * @returns the default snapshot for that surface.
 */
export function defaultBrandSnapshot(desktop: boolean): BrandSnapshot {
  return {
    productName: 'DeepSeek Harness',
    // The site logo is the default; an operator that wants the shipped mark
    // sets `product.replace_logo: false` in the bundled or deployed file.
    replaceLogo: true,
    // The site account is only needed by the skill store, which asks for it
    // on its own; AgentSpace stays an account-entitlement decision on both
    // surfaces, so the Web default advertises the offer to be checked.
    auth: desktop
      ? { enabled: true, apiBaseUrl: 'https://api.quseit.cn', orgCode: 'QUSEIT66', aasPlatform: true }
      : { enabled: false, apiBaseUrl: '', orgCode: '', aasPlatform: true },
    // The sign-in dialog offers this page as the registration entry on both
    // surfaces; a deployed `skills_store_home_url` overrides it key by key.
    skillsStoreHomeUrl: 'https://www.quseit.com/dsh-qbuilder/',
  }
}

function requireString(record: Record<string, unknown>, key: string, label = key): string {
  const value = record[key]
  if (typeof value !== 'string' || value.trim() === '') {
    throw new Error(`brand: ${label} must be a non-empty string`)
  }
  return value
}

function requireBoolean(record: Record<string, unknown>, key: string, label = key): boolean {
  const value = record[key]
  if (typeof value !== 'boolean') {
    throw new Error(`brand: ${label} must be a boolean`)
  }
  return value
}

/**
 * Read and validate one deployed `brand.yml`.
 * @param path - brand file location; a missing file yields the defaults.
 * @param defaults - the shipped snapshot for the running surface.
 * @returns the validated brand snapshot.
 * @throws {Error} when the file is unreadable, not a mapping, carries unknown
 * top-level keys, or a known key has the wrong type.
 */
async function loadBrand(path: string, defaults: BrandSnapshot): Promise<BrandSnapshot> {
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return defaults
    throw new Error(`brand: cannot read ${path}: ${(error as Error).message}`)
  }
  const document: unknown = loadYaml(text)
  if (document === null || document === undefined) return defaults
  if (typeof document !== 'object' || Array.isArray(document)) {
    throw new Error(`brand: ${path} must be a YAML mapping`)
  }
  const root = document as Record<string, unknown>
  const known = new Set(['product', 'auth', 'skills_store_home_url'])
  for (const key of Object.keys(root)) {
    if (!known.has(key)) throw new Error(`brand: unknown top-level key "${key}" in ${path}`)
  }
  const snapshot: BrandSnapshot = { ...defaults, auth: { ...defaults.auth } }
  if (root.product !== undefined) {
    const product = root.product as Record<string, unknown>
    snapshot.productName = requireString(product, 'name', 'product.name')
    if (product.replace_logo !== undefined) {
      snapshot.replaceLogo = requireBoolean(product, 'replace_logo', 'product.replace_logo')
    }
  }
  if (root.auth !== undefined) {
    const auth = root.auth as Record<string, unknown>
    snapshot.auth.enabled = requireBoolean(auth, 'enabled')
    snapshot.auth.aasPlatform = requireBoolean(auth, 'aas_platform')
    if (snapshot.auth.enabled) {
      snapshot.auth.apiBaseUrl = requireString(auth, 'api_base_url')
      snapshot.auth.orgCode = requireString(auth, 'org_code')
    }
  }
  if (root.skills_store_home_url !== undefined) {
    const url = requireString(root, 'skills_store_home_url')
    if (!/^https?:\/\//.test(url)) throw new Error('brand: skills_store_home_url must be an http(s) URL')
    snapshot.skillsStoreHomeUrl = url
  }
  return snapshot
}

/**
 * Resolve the effective brand: the code snapshot for the running surface,
 * then the package's bundled `brand.yml`, then the deployed `brandFile`.
 * @param baseUrl - the loader context's profile root, which identifies Desktop.
 * @param brandFile - the deployed `$DSH_HOME/brand.yml` path.
 * @returns the merged, validated snapshot.
 * @throws {Error} when either file is malformed or unreadable.
 */
export async function resolveBrand(baseUrl: string | undefined, brandFile: string): Promise<BrandSnapshot> {
  const bundled = await loadBrand(BUILTIN_BRAND_FILE, defaultBrandSnapshot(isDesktopProfile(baseUrl)))
  return loadBrand(brandFile, bundled)
}

/**
 * Load the site brand once at startup and publish it to host plugins through
 * the `dshxBrand` service. The DSH sidebar logo and title are not replaced.
 * @param ctx - plugin context.
 * @param config - plugin configuration.
 * @throws {Error} rethrows `loadBrand` validation failures so a malformed
 * deployment fails startup loudly.
 */
export async function apply(ctx: Context, config: Config): Promise<void> {
  const brand = await resolveBrand(ctx.baseUrl, config.brandFile)
  ctx.provide(BRAND_SERVICE, brand)
}
