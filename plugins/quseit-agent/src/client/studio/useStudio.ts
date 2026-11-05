import { useCallback, useRef, useState } from 'react'
import { postChat, postCompile } from './api.ts'
import type { SseEvent } from './sse.ts'
import {
  acceptReply, answerFollowup, appendAssistantPlaceholder, appendToken, appendUser,
  buildMessages, buildTranscript, createStudioState, draftFollowup as draftFollowupState,
  finishAssistant, skipFollowup, type StudioState,
} from './state.ts'
import type { StudioKey } from './locales.ts'
import type { CompileStep, StepStatus } from './CompileSteps.tsx'

export interface CompiledResult {
  slug: string
  path: string
  content: string
}

interface StudioApi {
  state: StudioState
  draft: string
  setDraft(value: string): void
  send(text: string): Promise<void>
  answer(text: string): Promise<void>
  skip(): void
  draftFollowup(value: string): void
  compile(overwrite?: boolean, content?: string): Promise<void>
  steps: Record<CompileStep, StepStatus>
  compiling: boolean
  compileError: string | undefined
  conflict: boolean
  rawProduct: string | undefined
  compiled: CompiledResult | undefined
  dismissCompiled(): void
}

function errorMessage(event: SseEvent, strings: Record<StudioKey, string>): string {
  try {
    const payload = JSON.parse(event.data) as { code?: unknown, message?: unknown }
    if (payload.code === 'model_not_configured') return strings.noModel
    if (payload.code === 'empty_response') return strings.emptyReply
    if (typeof payload.message === 'string' && payload.message !== '') return payload.message
  } catch { /* fall through */ }
  return strings.requestFailed
}

const IDLE_STEPS: Record<CompileStep, StepStatus> = {
  generate: 'pending',
  validate: 'pending',
  write: 'pending',
}

/**
 * Owns the panel's conversation and compile lifecycle. All protocol parsing
 * lives in `state.ts`; this hook only sequences network events into it.
 */
export function useStudio(strings: Record<StudioKey, string>): StudioApi {
  const [state, setState] = useState<StudioState>(() => createStudioState(strings.welcome))
  const [draft, setDraft] = useState('')
  const [steps, setSteps] = useState(IDLE_STEPS)
  const [compiling, setCompiling] = useState(false)
  const [compileError, setCompileError] = useState<string | undefined>(undefined)
  const [conflict, setConflict] = useState(false)
  const [rawProduct, setRawProduct] = useState<string | undefined>(undefined)
  const [compiled, setCompiled] = useState<CompiledResult | undefined>(undefined)
  const busy = useRef(false)

  const send = useCallback(async (text: string): Promise<void> => {
    const trimmed = text.trim()
    if (trimmed === '' || busy.current) return
    busy.current = true
    setDraft('')
    let withUser = appendUser(state, trimmed)
    const messages = buildMessages(withUser, trimmed)
    const placeholderState = appendAssistantPlaceholder(withUser)
    const assistantId = placeholderState.messages.at(-1)!.id
    setState(placeholderState)
    let raw = ''
    let failed: string | undefined
    try {
      await postChat(messages, (event) => {
        if (event.event === 'error') { failed = errorMessage(event, strings); return }
        if (event.data === '[DONE]') return
        try {
          const payload = JSON.parse(event.data) as { choices?: Array<{ delta?: { content?: string } }> }
          const delta = payload.choices?.[0]?.delta?.content ?? ''
          if (delta !== '') {
            raw += delta
            setState(current => appendToken(current, assistantId, delta))
          }
        } catch { /* ignore non-JSON frames */ }
      })
    } catch (error) {
      failed = error instanceof Error ? error.message : strings.requestFailed
    }
    busy.current = false
    if (failed !== undefined) {
      setState(current => finishAssistant(current, assistantId, `❌ ${failed!}`))
      return
    }
    if (raw === '') {
      setState(current => finishAssistant(current, assistantId, `❌ ${strings.emptyReply}`))
      return
    }
    setState(current => acceptReply(
      finishAssistant(current, assistantId, raw),
      assistantId,
      raw,
    ))
  }, [state, strings])

  const answer = useCallback(async (text: string): Promise<void> => {
    const answered = answerFollowup(state, text)
    if (answered === state) return
    const messages = buildMessages(answered)
    const placeholderState = appendAssistantPlaceholder(answered)
    const assistantId = placeholderState.messages.at(-1)!.id
    setState(placeholderState)
    let raw = ''
    let failed: string | undefined
    try {
      await postChat(messages, (event) => {
        if (event.event === 'error') { failed = errorMessage(event, strings); return }
        if (event.data === '[DONE]') return
        try {
          const payload = JSON.parse(event.data) as { choices?: Array<{ delta?: { content?: string } }> }
          const delta = payload.choices?.[0]?.delta?.content ?? ''
          if (delta !== '') {
            raw += delta
            setState(current => appendToken(current, assistantId, delta))
          }
        } catch { /* ignore */ }
      })
    } catch (error) {
      failed = error instanceof Error ? error.message : strings.requestFailed
    }
    if (failed !== undefined) {
      setState(current => finishAssistant(current, assistantId, `❌ ${failed!}`))
      return
    }
    if (raw === '') {
      setState(current => finishAssistant(current, assistantId, `❌ ${strings.emptyReply}`))
      return
    }
    setState(current => acceptReply(
      finishAssistant(current, assistantId, raw),
      assistantId,
      raw,
    ))
  }, [state, strings])

  const skip = useCallback((): void => {
    setState(current => skipFollowup(current))
  }, [])

  const draftFollowup = useCallback((value: string): void => {
    setState(current => draftFollowupState(current, value))
  }, [])

  const dismissCompiled = useCallback((): void => {
    setCompiled(undefined)
    setCompileError(undefined)
    setRawProduct(undefined)
    setConflict(false)
  }, [])

  const compile = useCallback(async (overwrite = false, content?: string): Promise<void> => {
    if (busy.current) return
    busy.current = true
    setCompiling(true)
    setSteps({ ...IDLE_STEPS, generate: content === undefined ? 'running' : 'skipped' })
    setCompileError(undefined)
    setConflict(false)
    setRawProduct(undefined)
    setCompiled(undefined)
    const transcript = buildTranscript(state)
    let failure: string | undefined
    try {
      const request = content === undefined ? { transcript, overwrite } : { content, overwrite }
      await postCompile(request, (event) => {
        if (event.event === 'phase') {
          try {
            const payload = JSON.parse(event.data) as {
              step: CompileStep, status: StepStatus, code?: string, message?: string, raw?: string,
            }
            setSteps(current => ({ ...current, [payload.step]: payload.status }))
            if (payload.status === 'error') {
              failure = payload.message ?? strings.compileFailed
              setConflict(payload.code === 'name_conflict')
              if (typeof payload.raw === 'string') setRawProduct(payload.raw)
            }
          } catch { /* ignore */ }
          return
        }
        if (event.event === 'result') {
          try { setCompiled(JSON.parse(event.data) as CompiledResult) } catch { /* ignore */ }
          return
        }
        if (event.event === 'error') failure = errorMessage(event, strings)
      })
    } catch (error) {
      failure = error instanceof Error ? error.message : strings.compileFailed
    }
    busy.current = false
    setCompiling(false)
    if (failure !== undefined) setCompileError(failure)
  }, [state, strings])

  return {
    state,
    draft,
    setDraft,
    send,
    answer,
    skip,
    draftFollowup,
    compile,
    steps,
    compiling,
    compileError,
    conflict,
    rawProduct,
    compiled,
    dismissCompiled,
  }
}
