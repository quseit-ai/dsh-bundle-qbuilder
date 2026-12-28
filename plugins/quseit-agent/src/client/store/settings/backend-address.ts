/** Validation for the private deployment address a store operator enters. */

/** Why a typed private deployment address cannot be saved. */
export type PrivateAddressProblem = 'required' | 'invalid'

/** An address that starts with `http://` or `https://` and carries no whitespace. */
const HTTP_URL = /^https?:\/\/\S+$/iu

/**
 * Classify one entered private deployment address.
 * @param value - the address as typed.
 * @returns `'required'` when empty, `'invalid'` unless it starts with http:// or https://, otherwise `undefined`.
 */
export function privateAddressProblem(value: string): PrivateAddressProblem | undefined {
  const trimmed = value.trim()
  if (trimmed === '') return 'required'
  if (!HTTP_URL.test(trimmed)) return 'invalid'
  return undefined
}
