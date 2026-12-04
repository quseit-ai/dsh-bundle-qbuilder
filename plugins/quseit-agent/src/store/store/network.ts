/**
 * Normalization for the platform origin the store signs in against. The
 * operator types it in the store's network dialog, so the input may carry
 * stray spaces or a trailing slash; an empty value means "use the configured
 * default" and clears the stored override.
 */

/** A rejected server address; the store route reports it as a 400. */
export class InvalidApiBaseUrlError extends Error {
  readonly value: string

  constructor(value: string) {
    super('The server address must be an http(s) URL.')
    this.name = 'InvalidApiBaseUrlError'
    this.value = value
  }
}

/**
 * Normalize one operator-entered origin.
 * @param value - the address as typed; empty or blank resets to the default.
 * @returns the scheme-qualified origin without a trailing slash, or `''` for
 * the reset value.
 * @throws {InvalidApiBaseUrlError} when the value is not an http(s) URL.
 */
export function normalizeApiBaseUrl(value: string): string {
  const trimmed = value.trim().replace(/\/+$/u, '')
  if (trimmed === '') return ''
  let parsed: URL
  try {
    parsed = new URL(trimmed)
  } catch {
    throw new InvalidApiBaseUrlError(value)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new InvalidApiBaseUrlError(value)
  }
  if (parsed.hostname === '') throw new InvalidApiBaseUrlError(value)
  return trimmed
}
