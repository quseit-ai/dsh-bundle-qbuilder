import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'

/** One installed store skill; the directory follows the store layout. */
export const installationSchema = z.object({
  skillId: z.string(),
  slug: z.string(),
  version: z.string(),
  zipHash: z.string(),
  installedAt: z.number(),
})

export type Installation = z.infer<typeof installationSchema>

/** Last known publish state for one owned skill. */
export const publishSchema = z.object({
  skillId: z.string(),
  version: z.string(),
  status: z.string(),
  updatedAt: z.number(),
})

export type PublishRecord = z.infer<typeof publishSchema>

/** Platform sign-in held for this installation; tokens never reach the browser. */
export const accountSchema = z.object({
  email: z.string(),
  accessToken: z.string(),
  /** `qagent_console_rt` cookie value; empty when the platform issued none. */
  refreshToken: z.string(),
  /** Epoch milliseconds the access token expires at; 0 when unknown. */
  expiresAt: z.number(),
})

export type StoreAccount = z.infer<typeof accountSchema>

/** Runtime platform-origin override written by the store's network dialog. */
export const networkSchema = z.object({
  apiBaseUrl: z.string(),
})

export type NetworkSetting = z.infer<typeof networkSchema>

export const backendSchema = z.enum(['quseit', 'skillhub'])

export type BackendSetting = z.infer<typeof backendSchema>

/** SkillHub keeps only the opaque session cookie host-side. */
export const skillHubSessionSchema = z.object({
  email: z.string(),
  cookie: z.string(),
  expiresAt: z.number().optional(),
})

export type SkillHubSessionRecord = z.infer<typeof skillHubSessionSchema>

export const pluginInstallationSchema = z.object({
  backend: z.enum(['quseit', 'skillhub']).default('quseit'),
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  version: z.string(),
  pluginType: z.enum(['DSH', 'QBUILDER']),
  packageName: z.string().optional(),
  extensionId: z.string().optional(),
  sha256: z.string(),
  cachePath: z.string(),
  installedAt: z.number(),
})

export type PluginInstallation = z.infer<typeof pluginInstallationSchema>

export const skillStoreGlobalSchema = z.object({
  settings: z.record(z.string(), z.unknown()),
  account: accountSchema.optional(),
  /** Absent while the store calls the configured default origin. */
  network: networkSchema.optional(),
  /** Last email saved by "remember account and password"; absent when not remembered. */
  rememberedEmail: z.string().optional(),
  /** Active store backend; absent on records written before dual-backend support. */
  backend: backendSchema.optional(),
  skillhubSession: skillHubSessionSchema.optional(),
  skillhubNetwork: networkSchema.optional(),
})

/** Global value shape; the account record is optional until the first sign-in. */
export type StoreGlobal = z.infer<typeof skillStoreGlobalSchema>

/** Failed store sign-ins per remote address, pruned to the rate-limit window. */
export const loginAttemptSchema = z.object({
  recent: z.array(z.number()),
})

export type LoginAttempt = z.infer<typeof loginAttemptSchema>

export const skillStoreDomainSpec = defineDomain({
  name: 'skill_store',
  version: 2,
  compatibleVersions: [1],
  layout: 'per-record',
  global: {
    schema: skillStoreGlobalSchema,
    initial: { settings: {} } as StoreGlobal,
  },
  tables: {
    installations: domainTable<string, Installation>(installationSchema),
    publishes: domainTable<string, PublishRecord>(publishSchema),
    login_attempts: domainTable<string, LoginAttempt>(loginAttemptSchema),
    plugins: domainTable<string, PluginInstallation>(pluginInstallationSchema),
  },
})
