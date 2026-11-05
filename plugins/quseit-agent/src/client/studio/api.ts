import { readSse, type SseEvent } from './sse.ts'

async function post(path: string, body: unknown, onEvent: (event: SseEvent) => void): Promise<void> {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!response.ok) {
    const text = await response.text().catch(() => '')
    let code = 'request_failed'
    let message = text
    try {
      const parsed = JSON.parse(text) as { error?: unknown, message?: unknown }
      if (typeof parsed.error === 'string') code = parsed.error
      if (typeof parsed.message === 'string') message = parsed.message
    } catch { /* keep raw text */ }
    throw Object.assign(new Error(message === '' ? `HTTP ${String(response.status)}` : message), { code })
  }
  await readSse(response, onEvent)
}

/** Send one compiler turn to the host. */
export async function postChat(
  messages: Array<{ role: 'user' | 'assistant', content: string }>,
  onEvent: (event: SseEvent) => void,
): Promise<void> {
  await post('/api/skill-studio/chat', { messages }, onEvent)
}

export interface CompileRequest {
  transcript?: string
  slug?: string
  content?: string
  overwrite?: boolean
}

/** Run one compile pass on the host. */
export async function postCompile(
  body: CompileRequest,
  onEvent: (event: SseEvent) => void,
): Promise<void> {
  await post('/api/skill-studio/compile', body, onEvent)
}
