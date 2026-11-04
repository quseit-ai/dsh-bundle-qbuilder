/**
 * Store error copy shared by the model-facing tools and the human commands.
 * Results never carry paths or response headers, only outcomes.
 */

import { SaasError } from '../skill-pack/index.ts'

/** The paid-skill refusal: the user buys it in the panel; no surface spends balance. */
export function purchaseMessage(name: string, price: string): string {
  const priced = price === '' ? '' : ` (售价 ${price} PTS / ${price} PTS)`
  return `This is a paid skill${priced} the user must buy in the Skill Store settings section before it can be `
    + `installed; this tool never spends the user's balance.${name === '' ? '' : ` Skill: ${name}.`}`
}

/** Turn any store failure into a user/model-facing error string. */
export function describeError(error: unknown): string {
  if (error instanceof SaasError) {
    if (error.code === 'saas_account_unlinked') {
      return 'No skills-store account is linked. Ask the user to sign in to the skill store in settings, '
        + 'then retry.'
    }
    if (error.code === 'skill_not_purchased') return purchaseMessage('', '')
    return `${error.code}: ${error.message}`
  }
  return error instanceof Error ? error.message : String(error)
}
