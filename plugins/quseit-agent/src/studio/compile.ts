import type { IncomingMessage, ServerResponse } from 'node:http'
import { createUserMessage } from '@deepseek-ai/dsh-llm'
import type { GenerateOptions, RequestMessage } from '@deepseek-ai/dsh-llm'
import { GENERATION_SYSTEM_PROMPT, buildGenerationPrompt } from '../shared/prompts.ts'
import { providerFailure } from './chat.ts'
import { HttpError, failResponse, readJson, sseData, sseDone, sseEvent, sseStart } from './http.ts'
import type { LlmPort, ModelRoute } from './model.ts'
import {
  SkillFileError, skillExists, validateSkillFile, writeSkillFile,
} from './skill-file.ts'

export interface CompileDeps {
  port: LlmPort
  route(): ModelRoute
  skillsDir: string
  maxBodyBytes: number
  maxSkillFileBytes: number
  timeoutMs: number
  /** Generation system prompt; the plain contract when the meta skill is absent. */
  systemPrompt?: string
  announce(reason: 'compile'): void
  logger: { warn(message: string, error?: unknown): void }
}

interface CompileBody {
  transcript: string
  slug: string | undefined
  content: string | undefined
  overwrite: boolean
}

function readBody(body: Record<string, unknown>): CompileBody {
  const content = typeof body.content === 'string' && body.content.trim() !== ''
    ? body.content
    : undefined
  const transcript = typeof body.transcript === 'string' && body.transcript.trim() !== ''
    ? body.transcript
    : undefined
  if (content === undefined && transcript === undefined) {
    throw new HttpError(400, 'bad_request', 'Provide either transcript or content.')
  }
  return {
    transcript: transcript ?? '',
    slug: typeof body.slug === 'string' && body.slug !== '' ? body.slug : undefined,
    content,
    overwrite: body.overwrite === true,
  }
}

function userMessage(text: string): RequestMessage {
  return createUserMessage({
    content: [{ type: 'text', text }],
    source: { kind: 'dsh-skill-studio' },
  })
}

function phase(
  res: ServerResponse,
  step: 'generate' | 'validate' | 'write',
  status: 'done' | 'error' | 'skipped',
  extra: Record<string, unknown> = {},
): void {
  sseEvent(res, 'phase', { step, status, ...extra })
}

/** One model call, relaying text deltas while collecting the full reply. */
async function generate(
  res: ServerResponse,
  deps: CompileDeps,
  messages: RequestMessage[],
  signal: AbortSignal,
): Promise<string> {
  const route = deps.route()
  const call = await deps.port.prepare(route, signal)
  const options: GenerateOptions = {
    ...call.config,
    // `ModelRoute` stores the selected effort as a plain string; the runtime
    // only ever hands back an id from its own registry.
    reasoningEffort: call.config.reasoningEffort as GenerateOptions['reasoningEffort'],
    messages,
    system: deps.systemPrompt ?? GENERATION_SYSTEM_PROMPT,
    signal,
  }
  let text = ''
  for await (const chunk of call.stream(options)) {
    if (chunk.type === 'text-delta') {
      text += chunk.text
      sseData(res, { choices: [{ delta: { content: chunk.text } }] })
    }
  }
  return text
}

/**
 * Compile the transcript into `<skillsDir>/<slug>/SKILL.md`. Phase frames make
 * the execution visible; a frontmatter failure gets exactly one repair retry,
 * and `content` skips generation entirely so a hand-edited product can be
 * retried without a model call.
 */
export async function handleCompile(
  req: IncomingMessage,
  res: ServerResponse,
  deps: CompileDeps,
): Promise<void> {
  let body: CompileBody
  try {
    body = readBody(await readJson(req, deps.maxBodyBytes))
  } catch (error) {
    failResponse(res, error)
    return
  }

  sseStart(res)
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(new Error('timeout')), deps.timeoutMs)
  res.on('close', () => { controller.abort() })

  try {
    let raw = body.content ?? ''
    if (body.content === undefined) {
      raw = await generate(
        res,
        deps,
        [userMessage(buildGenerationPrompt(body.transcript))],
        controller.signal,
      )
      if (raw.trim() === '') {
        phase(res, 'generate', 'error', { code: 'empty_response', message: 'The model returned an empty SKILL.md.' })
        return
      }
      phase(res, 'generate', 'done')
    } else {
      phase(res, 'generate', 'skipped')
    }

    let parsed
    try {
      parsed = validateSkillFile(raw, body.slug, deps.maxSkillFileBytes)
    } catch (error) {
      if (!(error instanceof SkillFileError)) throw error
      if (body.content !== undefined) {
        phase(res, 'validate', 'error', { code: error.code, message: error.message, raw: error.raw ?? raw })
        return
      }
      // One repair retry, carrying the rejected product and the failure back
      // to the model.
      const repair: RequestMessage[] = [
        userMessage(buildGenerationPrompt(body.transcript)),
        userMessage(`上一次生成的 SKILL.md 未通过校验：${error.code} — ${error.message}\n\n<invalid>\n${error.raw ?? raw}\n</invalid>\n\n请修正后重新输出完整 SKILL.md。`),
      ]
      raw = await generate(res, deps, repair, controller.signal)
      try {
        parsed = validateSkillFile(raw, body.slug, deps.maxSkillFileBytes)
      } catch (retryError) {
        if (!(retryError instanceof SkillFileError)) throw retryError
        phase(res, 'validate', 'error', {
          code: retryError.code,
          message: retryError.message,
          raw: retryError.raw ?? raw,
        })
        return
      }
    }

    const slug = parsed.slug
    if (!body.overwrite && await skillExists(deps.skillsDir, slug)) {
      phase(res, 'validate', 'error', {
        code: 'name_conflict',
        message: `The skill "${slug}" already exists.`,
        raw,
      })
      return
    }
    phase(res, 'validate', 'done', { slug })

    let path: string
    try {
      path = await writeSkillFile(deps.skillsDir, slug, parsed.content, body.overwrite)
    } catch (error) {
      if (error instanceof SkillFileError) {
        phase(res, 'write', 'error', { code: error.code, message: error.message, raw })
      } else {
        phase(res, 'write', 'error', {
          code: 'write_error',
          message: error instanceof Error ? error.message : String(error),
        })
      }
      return
    }
    phase(res, 'write', 'done', { slug, path })
    deps.announce('compile')
    sseEvent(res, 'result', { slug, path, content: parsed.content })
    sseDone(res)
  } catch (error) {
    deps.logger.warn('quseit-skill-studio: compile failed', error)
    failResponse(res, providerFailure(error))
  } finally {
    clearTimeout(timer)
    res.end()
  }
}
