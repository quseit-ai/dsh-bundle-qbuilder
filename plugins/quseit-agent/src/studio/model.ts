import type { Context } from '@deepseek-ai/cordis'
import type { GenerateOptions, StreamChunk } from '@deepseek-ai/dsh-llm'

export interface ModelRoute {
  provider: string
  model: string
  reasoningEffort?: string
}

export interface PreparedCall {
  config: ModelRoute
  stream(options: GenerateOptions): AsyncIterable<StreamChunk>
}

/**
 * The seam every studio model call goes through: preparation returns the exact
 * resolved config and the registration-bound stream. Tests fake this instead
 * of a whole LLM runtime.
 */
export interface LlmPort {
  prepare(route: ModelRoute, signal?: AbortSignal): Promise<PreparedCall>
}

/** No default model is configured for this DSH installation. */
export class ModelUnavailableError extends Error {
  readonly code = 'model_not_configured'

  constructor(message = 'No default model is configured. Choose one in Settings first.') {
    super(message)
    this.name = 'ModelUnavailableError'
  }
}

interface DefaultModelService {
  currentSelection(): ModelRoute
}

interface LlmService {
  prepareCall(config: ModelRoute, signal?: AbortSignal): Promise<PreparedCall>
}

/**
 * Read the installation's default model selection. The service is optional,
 * so it is read with `ctx.get` rather than injected.
 * @throws {ModelUnavailableError} when the service is absent or empty.
 */
export function resolveDefaultRoute(ctx: Context): ModelRoute {
  const service = ctx.get('agentDefaultModel') as DefaultModelService | undefined
  const selection = service?.currentSelection()
  if (selection === undefined || selection.provider === '' || selection.model === '') {
    throw new ModelUnavailableError()
  }
  return selection
}

/** Wrap the live LLM runtime as the studio's port. */
export function ctxLlmPort(ctx: Context): LlmPort {
  const llm = ctx.llm as LlmService
  return {
    prepare: (route, signal) => llm.prepareCall(route, signal),
  }
}
