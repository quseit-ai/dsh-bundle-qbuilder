/**
 * Account-level AgentSpace entitlement.
 *
 * qagent-webui exposes its entry from one boolean, `status.aas_enabled`, which
 * the platform derives from a non-empty `aas_org_code` on the *active*
 * organization. `GET /api/v1/auth/me` carries the same fact per membership, so
 * the entry here follows the account's active tenant rather than the local
 * deployment switch alone.
 */

/** The subset of the `dshxBrand` service snapshot that decides the entry. */
export interface DeploymentBrand {
  readonly auth?: { readonly aasPlatform?: unknown }
}

/**
 * Whether this deployment offers AgentSpace at all.
 *
 * `brand.yml`'s `auth.aas_platform` is the switch operators document; the
 * plugin config flag stays as an explicit override for a profile that mounts
 * AgentSpace without the brand row. This is only the deployment gate — the
 * signed-in account's entitlement is applied separately.
 * @param configured - the plugin's own `enabled` config.
 * @param brand - the `dshxBrand` snapshot, unvalidated.
 * @returns whether the deployment switch is on.
 */
export function deploymentOffersAgentSpace(configured: unknown, brand: unknown): boolean {
  if (configured === true) return true
  if (typeof brand !== 'object' || brand === null) return false
  const auth = (brand as DeploymentBrand).auth
  return typeof auth === 'object' && auth !== null && auth.aasPlatform === true
}

/** The subset of `GET /api/v1/auth/me` that decides the entry. */
export interface PlatformIdentity {
  readonly active_tenant_id?: unknown
  readonly memberships?: unknown
}

function memberOf(memberships: unknown, tenantId: string): Record<string, unknown> | undefined {
  if (!Array.isArray(memberships)) return undefined
  for (const member of memberships) {
    if (typeof member !== 'object' || member === null) continue
    const record = member as Record<string, unknown>
    if (record.tenant_id === tenantId) return record
  }
  return undefined
}

/**
 * Whether the signed-in account's active organization has AgentSpace enabled.
 *
 * A platform too old to send `aas_enabled` — or a session without a resolvable
 * active tenant — reads as not enabled, which is also qagent-webui's fallback.
 * @param identity - parsed `/api/v1/auth/me` response, unvalidated.
 * @returns whether the active membership advertises the AgentSpace entry.
 */
export function orgHasAgentSpace(identity: unknown): boolean {
  if (typeof identity !== 'object' || identity === null) return false
  const me = identity as PlatformIdentity
  if (typeof me.active_tenant_id !== 'string' || me.active_tenant_id === '') return false
  const member = memberOf(me.memberships, me.active_tenant_id)
  return member?.aas_enabled === true
}
