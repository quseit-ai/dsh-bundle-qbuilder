import type { IncomingMessage, ServerResponse } from 'node:http'
import { createAssistantMessage, createUserMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, RequestMessage } from '@deepseek-ai/dsh-llm'
import type {} from '@deepseek-ai/dsh-llm/types'
import { HttpError, failResponse, readJson, sseData, sseDone, sseEvent, sseStart } from './http.ts'
import { ModelUnavailableError, type LlmPort, type ModelRoute } from './model.ts'

declare module '@deepseek-ai/dsh-llm/types' {
  interface MessageSourceMap {
    'dsh-skill-studio': { readonly kind: 'dsh-skill-studio' }
  }
}

export interface ChatDeps {
  port: LlmPort
  route(): ModelRoute
  maxBodyBytes: number
  timeoutMs: number
  logger: { warn(message: string, error?: unknown): void }
}

interface WireMessage {
  role: 'user' | 'assistant'
  content: string
}

function readMessages(body: Record<string, unknown>): WireMessage[] {
  const list = body.messages
  if (!Array.isArray(list) || list.length === 0) {
    throw new HttpError(400, 'bad_request', 'messages must be a non-empty array.')
  }
  const messages: WireMessage[] = []
  for (const entry of list) {
    if (typeof entry !== 'object' || entry === null) {
      throw new HttpError(400, 'bad_request', 'Every message must be an object.')
    }
    const record = entry as Record<string, unknown>
    if ((record.role !== 'user' && record.role !== 'assistant') || typeof record.content !== 'string') {
      throw new HttpError(400, 'bad_request', 'Every message needs role user|assistant and string content.')
    }
    messages.push({ role: record.role, content: record.content })
  }
  return messages
}

function toRequestMessages(
  messages: readonly WireMessage[],
  route: ModelRoute,
): RequestMessage[] {
  return messages.map(message => message.role === 'user'
    ? createUserMessage({
      content: [{ type: 'text', text: message.content }],
      source: { kind: 'dsh-skill-studio' },
    })
    : createAssistantMessage({
      content: [{ type: 'text', text: message.content }],
      source: { provider: route.provider, model: route.model },
    }))
}

/**
 * Wrap an unexpected model failure so the wire reports `provider_error`.
 * Shared with the compile route so both routes report the same wire codes.
 */
export function providerFailure(error: unknown): unknown {
  if (error instanceof HttpError || error instanceof ModelUnavailableError) return error
  const message = error instanceof Error && error.message !== ''
    ? error.message
    : 'The model provider call failed.'
  return new HttpError(502, 'provider_error', message)
}

/**
 * Stream one compiler turn: validate, resolve the default model, relay
 * `text-delta` chunks as OpenAI-style frames, and end with `[DONE]`. All
 * failures after the body is accepted arrive as SSE error frames.
 */
export async function handleChat(
  req: IncomingMessage,
  res: ServerResponse,
  deps: ChatDeps,
): Promise<void> {
  let messages: WireMessage[]
  try {
    messages = readMessages(await readJson(req, deps.maxBodyBytes))
  } catch (error) {
    failResponse(res, error)
    return
  }

  sseStart(res)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), deps.timeoutMs)
  let finished = false
  const finish = (): void => {
    if (finished) return
    finished = true
    clearTimeout(timer)
  }
  res.on('close', () => { controller.abort() })

  try {
    const route = deps.route()
    const call = await deps.port.prepare(route, controller.signal)
    const options: GenerateOptions = {
      ...call.config,
      // `ModelRoute` stores the selected effort as a plain string; the runtime
      // only ever hands back an id from its own registry.
      reasoningEffort: call.config.reasoningEffort as GenerateOptions['reasoningEffort'],
      messages: toRequestMessages(messages, route),
      signal: controller.signal,
    }
    let accumulated = ''
    for await (const chunk of call.stream(options)) {
      if (chunk.type === 'text-delta') {
        accumulated += chunk.text
        sseData(res, { choices: [{ delta: { content: chunk.text } }] })
      }
    }
    if (accumulated === '') {
      sseEvent(res, 'error', { code: 'empty_response', message: 'The model returned an empty reply.' })
    } else {
      sseDone(res)
    }
  } catch (error) {
    if (controller.signal.aborted && !(error instanceof ModelUnavailableError)) {
      deps.logger.warn('quseit-skill-studio: chat stream aborted', error)
    }
    failResponse(res, providerFailure(error))
  } finally {
    finish()
    res.end()
  }
}
