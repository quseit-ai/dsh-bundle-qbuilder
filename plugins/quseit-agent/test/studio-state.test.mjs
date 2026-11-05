import assert from 'node:assert/strict'
import { test } from 'node:test'
import { SseDecoder } from '../src/client/studio/sse.ts'
import {
  acceptReply, answerFollowup, appendAssistantPlaceholder, appendToken, appendUser,
  buildMessages, buildTranscript, createStudioState, finishAssistant, skipFollowup,
} from '../src/client/studio/state.ts'

const COVERAGE = '<!-- COVERAGE_JSON -->\n{"coverage":{"problem":{"status":"confirmed","summary":"编译技能"},'
  + '"triggers":{"status":"partial","summary":"触发词"},'
  + '"workflow":{"status":"unmentioned","summary":""},'
  + '"environment":{"status":"unmentioned","summary":""},'
  + '"quality":{"status":"unmentioned","summary":""}}}\n<!-- /COVERAGE_JSON -->'

function conversation() {
  let state = createStudioState()
  state = appendUser(state, '我想做一个编译技能的技能')
  state = appendAssistantPlaceholder(state)
  const id = state.messages.at(-1).id
  state = finishAssistant(state, id, `好的，先确认问题定位。\n\n${COVERAGE}`)
  return acceptReply(state, id, `好的，先确认问题定位。\n\n${COVERAGE}`)
}

test('messages inject the system prompt exactly once', () => {
  const messages = buildMessages(conversation(), '再加一个触发词')
  assert.equal(messages[0].role, 'user')
  assert.ok(messages[0].content.includes('<instructions>'))
  assert.ok(messages[0].content.includes('<user_input>'))
  assert.equal(messages.filter(message => message.content.includes('<instructions>')).length, 1)
  assert.equal(messages.at(-1).content, '再加一个触发词')
})

test('the current text is not duplicated when it is already the last user turn', () => {
  const state = conversation()
  const messages = buildMessages(state, '我想做一个编译技能的技能')
  assert.equal(messages.length, 2)
  assert.equal(messages.filter(message => message.content.includes('我想做一个编译技能的技能')).length, 1)
})

test('coverage updates and the followup quota follow the protocol', () => {
  let state = createStudioState()
  state = appendUser(state, '做一个技能')
  state = appendAssistantPlaceholder(state)
  const id = state.messages.at(-1).id
  const reply = '请教：用户会怎么说？\n\n<!-- FOLLOWUP_CARD_JSON -->\n'
    + '{"followup_card":{"id":"fc-1","question":"用户会怎么说？","dimension":"triggers"}}\n'
    + '<!-- /FOLLOWUP_CARD_JSON -->\n\n' + COVERAGE
  state = finishAssistant(state, id, reply)
  state = acceptReply(state, id, reply)
  assert.equal(state.coverage.problem.status, 'confirmed')
  assert.equal(state.active.cardId, 'fc-1')
  assert.equal(state.followupCounts.triggers, 1)
})

test('a third followup for one dimension is refused', () => {
  let state = conversation()
  for (let attempt = 0; attempt < 3; attempt += 1) {
    state = appendUser(state, '继续')
    state = appendAssistantPlaceholder(state)
    const id = state.messages.at(-1).id
    const reply = '继续确认。\n\n<!-- FOLLOWUP_CARD_JSON -->\n'
      + `{"followup_card":{"id":"fc-${String(attempt)}","question":"继续确认？","dimension":"triggers"}}\n`
      + '<!-- /FOLLOWUP_CARD_JSON -->\n\n' + COVERAGE
    state = finishAssistant(state, id, reply)
    state = acceptReply(state, id, reply)
    if (state.active !== null) state = answerFollowup(state, '回答')
  }
  assert.equal(state.followupCounts.triggers, 2)
})

test('accepting a reply strips protocol from the visible content', () => {
  const state = conversation()
  const assistant = state.messages.find(message => message.role === 'assistant' && message.id !== 'welcome')
  assert.equal(assistant.content, '好的，先确认问题定位。')
  assert.equal(assistant.streaming, false)
})

test('a protocol-only reply keeps its raw text visible instead of blanking', () => {
  let state = createStudioState()
  state = appendUser(state, '做一个技能')
  state = appendAssistantPlaceholder(state)
  const id = state.messages.at(-1).id
  state = finishAssistant(state, id, COVERAGE)
  state = acceptReply(state, id, COVERAGE)
  const assistant = state.messages.find(message => message.id === id)
  assert.equal(assistant.content, COVERAGE)
  assert.notEqual(assistant.content, '')
})

test('an empty reply blanks the bubble at the state layer, so the hook returns early', () => {
  let state = createStudioState()
  state = appendUser(state, '做一个技能')
  state = appendAssistantPlaceholder(state)
  const id = state.messages.at(-1).id
  state = finishAssistant(state, id, '❌ x')
  state = acceptReply(state, id, '')
  const assistant = state.messages.find(message => message.id === id)
  assert.equal(assistant.content, '')
})

test('the transcript marks skipped followups', () => {
  let state = conversation()
  state = appendAssistantPlaceholder(state)
  const id = state.messages.at(-1).id
  const reply = '请教：用户会怎么说？\n\n<!-- FOLLOWUP_CARD_JSON -->\n'
    + '{"followup_card":{"id":"fc-9","question":"用户会怎么说？","dimension":"triggers"}}\n'
    + '<!-- /FOLLOWUP_CARD_JSON -->\n\n' + COVERAGE
  state = finishAssistant(state, id, reply)
  state = acceptReply(state, id, reply)
  state = skipFollowup(state)
  const transcript = buildTranscript(state, new Date('2026-11-05T00:00:00Z'))
  assert.ok(transcript.includes('（构造者跳过了此问题）'))
  assert.ok(transcript.includes('用户会怎么说？'))
  assert.ok(transcript.includes('覆盖率摘要'))
})

test('answering a followup records the answer on the asking bubble', () => {
  let state = conversation()
  state = appendAssistantPlaceholder(state)
  const id = state.messages.at(-1).id
  const reply = '请教：用户会怎么说？\n\n<!-- FOLLOWUP_CARD_JSON -->\n'
    + '{"followup_card":{"id":"fc-3","question":"用户会怎么说？","dimension":"triggers"}}\n'
    + '<!-- /FOLLOWUP_CARD_JSON -->\n\n' + COVERAGE
  state = finishAssistant(state, id, reply)
  state = acceptReply(state, id, reply)
  state = answerFollowup(state, '用户会说“帮我编译一个技能”')
  const ask = state.messages.find(message => message.asks?.cardId === 'fc-3')
  assert.equal(ask.asks.answer, '用户会说“帮我编译一个技能”')
  assert.equal(state.messages.at(-1).answerTo, 'fc-3')
  assert.equal(state.active, null)
})

test('the fallback coverage scan ignores the welcome bubble and the reply itself', () => {
  let state = createStudioState()
  state = appendUser(state, '做一个技能')
  state = appendAssistantPlaceholder(state)
  const id = state.messages.at(-1).id
  state = finishAssistant(state, id, '好的，我来整理。')
  state = acceptReply(state, id, '好的，我来整理。')
  assert.equal(state.coverage.problem.status, 'unmentioned')

  let seeded = createStudioState()
  seeded = appendUser(seeded, '这个技能要解决问题定位')
  seeded = appendAssistantPlaceholder(seeded)
  const problemId = seeded.messages.at(-1).id
  seeded = finishAssistant(seeded, problemId, '好的，我来整理。')
  seeded = acceptReply(seeded, problemId, '好的，我来整理。')
  assert.equal(seeded.coverage.problem.status, 'partial')
})

test('the SSE decoder emits events split across chunks', () => {
  const decoder = new SseDecoder()
  assert.deepEqual(decoder.push('data: {"a"'), [])
  assert.deepEqual(decoder.push(':1}\n\n'), [{ event: '', data: '{"a":1}' }])
  assert.deepEqual(decoder.push('event: error\ndata: {"code":"x"}\n\n'), [{ event: 'error', data: '{"code":"x"}' }])
})
