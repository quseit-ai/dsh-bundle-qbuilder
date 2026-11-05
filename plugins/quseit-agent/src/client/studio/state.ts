import {
  COVERAGE_KEYS, COVERAGE_LABELS,
  applyCoverageUpdates, createCoverage, fallbackCoverageUpdate,
  type Coverage, type CoverageKey,
} from '../../shared/coverage.ts'
import { buildCompilerSystemPrompt } from '../../shared/prompts.ts'
import { extractStructuredData, stripProtocol } from './protocol.ts'

export const MAX_FOLLOWUPS_PER_DIMENSION = 2

export const WELCOME_MESSAGE = '你好，我是认知编译器。告诉我你想让 Agent 学会做什么，我会通过几个问题把这项知识整理成技能。'

export interface FollowupAsk {
  cardId: string
  question: string
  dimension: CoverageKey | null
  answer: string | null
  skipped: boolean
}

export interface ChatMessage {
  id: string
  role: 'assistant' | 'user'
  content: string
  streaming: boolean
  /** Set on the assistant bubble that asked a followup. */
  asks?: FollowupAsk
  /** Set on a user bubble that answers a followup. */
  answerTo?: string
}

export interface FollowupRequest {
  cardId: string
  question: string
  dimension: CoverageKey | null
  draft: string
}

export interface StudioState {
  messages: ChatMessage[]
  active: FollowupRequest | null
  coverage: Coverage
  followupCounts: Partial<Record<CoverageKey, number>>
  sending: boolean
}

let sequence = 0

function nextId(prefix: string): string {
  sequence += 1
  return `${prefix}-${String(Date.now())}-${String(sequence)}`
}

/** A fresh conversation with the compiler's opening bubble. */
export function createStudioState(welcome = WELCOME_MESSAGE): StudioState {
  return {
    messages: [{ id: 'welcome', role: 'assistant', content: welcome, streaming: false }],
    active: null,
    coverage: createCoverage(),
    followupCounts: {},
    sending: false,
  }
}

function replaceMessage(
  state: StudioState,
  id: string,
  update: (message: ChatMessage) => ChatMessage,
): StudioState {
  return {
    ...state,
    messages: state.messages.map(message => (message.id === id ? update(message) : message)),
  }
}

/** Append one settled user turn and mark the conversation busy. */
export function appendUser(state: StudioState, text: string): StudioState {
  return {
    ...state,
    sending: true,
    messages: [...state.messages, { id: nextId('user'), role: 'user', content: text, streaming: false }],
  }
}

/** Append the empty assistant bubble that will receive streamed tokens. */
export function appendAssistantPlaceholder(state: StudioState): StudioState {
  return {
    ...state,
    messages: [...state.messages, { id: nextId('assistant'), role: 'assistant', content: '', streaming: true }],
  }
}

/** Append one streamed token to the target bubble. */
export function appendToken(state: StudioState, id: string, delta: string): StudioState {
  return replaceMessage(state, id, message => ({ ...message, content: message.content + delta }))
}

/** Settle a streaming bubble with its raw (still protocol-bearing) text. */
export function finishAssistant(state: StudioState, id: string, rawText: string): StudioState {
  return {
    ...replaceMessage(state, id, message => ({ ...message, content: rawText, streaming: false })),
    sending: false,
  }
}

/**
 * Parse a finished reply, update coverage, and activate one followup card when
 * the model asked one and the dimension still has quota.
 */
export function acceptReply(state: StudioState, id: string, rawText: string): StudioState {
  const { coverageUpdates, followupCard, cleanContent } = extractStructuredData(rawText)
  const allText = state.messages
    .filter(message => message.id !== 'welcome' && message.id !== id)
    .map(message => message.content)
    .join(' ') + ' ' + rawText
  const coverage = Object.keys(coverageUpdates).length === 0
    ? fallbackCoverageUpdate(state.coverage, allText)
    : applyCoverageUpdates(state.coverage, coverageUpdates)

  let next: StudioState = {
    ...state,
    coverage,
    sending: false,
  }
  // A reply made only of protocol blocks parses to empty prose; keep the raw
  // text visible instead of blanking the bubble.
  const visible = cleanContent === '' ? rawText : cleanContent
  next = replaceMessage(next, id, message => ({ ...message, content: visible, streaming: false }))

  if (followupCard === null) return next
  const count = followupCard.dimension === null
    ? 0
    : next.followupCounts[followupCard.dimension] ?? 0
  if (followupCard.dimension !== null && count >= MAX_FOLLOWUPS_PER_DIMENSION) return next

  const asks: FollowupAsk = {
    cardId: followupCard.cardId,
    question: followupCard.question,
    dimension: followupCard.dimension,
    answer: null,
    skipped: false,
  }
  next = replaceMessage(next, id, message => ({ ...message, asks }))
  return {
    ...next,
    followupCounts: followupCard.dimension === null
      ? next.followupCounts
      : { ...next.followupCounts, [followupCard.dimension]: count + 1 },
    active: {
      cardId: followupCard.cardId,
      question: followupCard.question,
      dimension: followupCard.dimension,
      draft: '',
    },
  }
}

/** Record the answer, echo it as a user turn, and clear the card. */
export function answerFollowup(state: StudioState, answer: string): StudioState {
  const active = state.active
  if (active === null || answer.trim() === '') return state
  const text = answer.trim()
  return {
    ...state,
    active: null,
    sending: true,
    messages: [
      ...state.messages.map(message => message.asks?.cardId === active.cardId
        ? { ...message, asks: { ...message.asks!, answer: text } }
        : message),
      { id: nextId('user'), role: 'user', content: text, streaming: false, answerTo: active.cardId },
    ],
  }
}

/** Mark the active card skipped; no user turn is added. */
export function skipFollowup(state: StudioState): StudioState {
  const active = state.active
  if (active === null) return state
  return {
    ...state,
    active: null,
    messages: state.messages.map(message => message.asks?.cardId === active.cardId
      ? { ...message, asks: { ...message.asks!, skipped: true } }
      : message),
  }
}

/** Update the unsubmitted answer so a remount can restore it. */
export function draftFollowup(state: StudioState, draft: string): StudioState {
  return state.active === null ? state : { ...state, active: { ...state.active, draft } }
}

/**
 * Build the wire messages sent to the host chat route. The system prompt rides
 * inside the first user turn wrapped in `<instructions>`, matching the
 * reference implementation; the welcome bubble is display-only.
 */
export function buildMessages(
  state: StudioState,
  currentText?: string,
): Array<{ role: 'user' | 'assistant'; content: string }> {
  const systemPrompt = buildCompilerSystemPrompt(state.coverage, state.followupCounts)
  const messages: Array<{ role: 'user' | 'assistant'; content: string }> = []
  let systemInjected = false
  let lastUserContent: string | null = null

  const pushUser = (content: string): void => {
    if (!systemInjected) {
      messages.push({
        role: 'user',
        content: `<instructions>\n${systemPrompt}\n</instructions>\n\n<user_input>\n${content}\n</user_input>`,
      })
      systemInjected = true
    } else {
      messages.push({ role: 'user', content })
    }
    lastUserContent = content
  }

  for (const message of state.messages) {
    if (message.id === 'welcome' || message.streaming) continue
    if (message.role === 'assistant') {
      if (message.content !== '') messages.push({ role: 'assistant', content: message.content })
      continue
    }
    if (message.content !== '') pushUser(message.content)
  }

  if (currentText !== undefined && currentText !== '' && currentText !== lastUserContent) {
    pushUser(currentText)
  }
  return messages
}

const STATUS_LABELS = {
  unmentioned: '未提及',
  partial: '部分明确',
  ai_inferred: 'AI推断',
  confirmed: '已明确',
} as const

/** The compile transcript: coverage summary plus the ordered conversation. */
export function buildTranscript(state: StudioState, exportedAt = new Date()): string {
  const lines: string[] = []
  lines.push('# 技能创建对话记录（认知编译器）', '')
  lines.push(`- 导出时间: ${exportedAt.toISOString()}`, '')

  const covered = COVERAGE_KEYS.filter(key => state.coverage[key].status !== 'unmentioned').length
  lines.push(`## 覆盖率摘要（${String(covered)}/5 维度已覆盖）`, '')
  for (const key of COVERAGE_KEYS) {
    const dimension = state.coverage[key]
    const summary = dimension.summary === '' ? '' : ` — ${dimension.summary}`
    lines.push(`- ${COVERAGE_LABELS[key]}: ${STATUS_LABELS[dimension.status]}${summary}`)
  }
  lines.push('', '## 对话记录', '')

  const pushAssistant = (header: string, text: string): void => {
    const clean = stripProtocol(text)
    if (clean === '') return
    lines.push(`### ${header}`, '', clean, '')
  }

  for (const message of state.messages) {
    if (message.id === 'welcome' || message.streaming || message.content === '') continue
    if (message.answerTo !== undefined) continue // emitted under its ask instead
    if (message.role === 'user') {
      lines.push('### 构造者', '', message.content, '')
      continue
    }
    pushAssistant('认知编译器', message.content)
    if (message.asks !== undefined) {
      const ask = message.asks
      const label = ask.dimension === null ? '认知编译器（追问）' : `认知编译器（追问 · ${ask.dimension}）`
      pushAssistant(label, ask.question)
      if (ask.skipped) lines.push('> （构造者跳过了此问题）', '')
      else if (ask.answer !== null) {
        lines.push('### 构造者（追问回答）', '', ask.answer, '')
      }
    }
  }
  return `${lines.join('\n').trim()}\n`
}
