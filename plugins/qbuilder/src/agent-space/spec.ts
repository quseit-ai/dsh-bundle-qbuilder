import { defineDomain, domainTable } from '@deepseek-ai/dsh-storage-domain'
import { z } from 'zod'

/** One successful local-skill push to the private AgentSpace library. */
export const receiptSchema = z.object({
  slug: z.string(),
  version: z.string(),
  sha256: z.string(),
  pushedAt: z.number(),
  status: z.string(),
})

export type Receipt = z.infer<typeof receiptSchema>

export const agentSpaceDomainSpec = defineDomain({
  name: 'agent_space',
  version: 1,
  layout: 'per-record',
  global: {
    schema: z.object({ links: z.record(z.string(), z.string()) }),
    initial: { links: {} },
  },
  tables: {
    receipts: domainTable<string, Receipt>(receiptSchema),
  },
})
