import assert from 'node:assert/strict'
import { test } from 'node:test'

import { deploymentOffersAgentSpace, orgHasAgentSpace } from '../src/store/agent-space/status.ts'

/** One `/api/v1/auth/me` body with the active tenant and its membership. */
function identity(activeTenant, memberships) {
  return { email: 'qa@quseit.cn', active_tenant_id: activeTenant, memberships }
}

/** One membership row as the platform sends it. */
function membership(tenantId, aasEnabled) {
  return { tenant_id: tenantId, tenant_name: 'Quseit QA', role: 'ORG_ADMIN', status: 'ACTIVE', aas_enabled: aasEnabled }
}

test('the active organization having AgentSpace opens the entry', () => {
  assert.equal(orgHasAgentSpace(identity('tenant-a', [membership('tenant-a', true)])), true)
})

test('the active organization without AgentSpace hides the entry', () => {
  assert.equal(orgHasAgentSpace(identity('tenant-a', [membership('tenant-a', false)])), false)
})

test('another organization being enabled does not leak the entry', () => {
  assert.equal(orgHasAgentSpace(identity('tenant-a', [
    membership('tenant-a', false),
    membership('tenant-b', true),
  ])), false)
})

test('the active tenant must be in the membership list', () => {
  assert.equal(orgHasAgentSpace(identity('tenant-c', [membership('tenant-a', true)])), false)
})

test('a platform without aas_enabled reads as not enabled', () => {
  assert.equal(orgHasAgentSpace(identity('tenant-a', [{ tenant_id: 'tenant-a' }])), false)
})

test('only a boolean true counts as enabled', () => {
  assert.equal(orgHasAgentSpace(identity('tenant-a', [{ tenant_id: 'tenant-a', aas_enabled: 'true' }])), false)
})

test('a response without an active tenant hides the entry', () => {
  assert.equal(orgHasAgentSpace(identity(undefined, [membership('tenant-a', true)])), false)
  assert.equal(orgHasAgentSpace(identity('', [membership('tenant-a', true)])), false)
})

test('malformed responses hide the entry instead of throwing', () => {
  assert.equal(orgHasAgentSpace(undefined), false)
  assert.equal(orgHasAgentSpace(null), false)
  assert.equal(orgHasAgentSpace('nope'), false)
  assert.equal(orgHasAgentSpace(identity('tenant-a', undefined)), false)
  assert.equal(orgHasAgentSpace(identity('tenant-a', [null, 'x', membership('tenant-a', true)])), true)
})

test('the brand deployment switch enables AgentSpace', () => {
  assert.equal(deploymentOffersAgentSpace(false, { auth: { aasPlatform: true } }), true)
})

test('an explicit config switch enables AgentSpace without a brand', () => {
  assert.equal(deploymentOffersAgentSpace(true, undefined), true)
})

test('a brand without aas_platform leaves AgentSpace off', () => {
  assert.equal(deploymentOffersAgentSpace(false, { auth: { aasPlatform: false } }), false)
  assert.equal(deploymentOffersAgentSpace(false, { auth: {} }), false)
  assert.equal(deploymentOffersAgentSpace(false, undefined), false)
})

test('a malformed brand reads as not enabled', () => {
  assert.equal(deploymentOffersAgentSpace(false, 'brand'), false)
  assert.equal(deploymentOffersAgentSpace(false, { auth: { aasPlatform: 'true' } }), false)
})
