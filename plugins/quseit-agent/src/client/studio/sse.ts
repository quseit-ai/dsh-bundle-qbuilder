export interface SseEvent {
  event: string
  data: string
}

/**
 * Incremental `text/event-stream` line decoder. Feed it decoded chunks; it
 * returns complete frames. An `event:` field applies until the blank line that
 * ends its frame, matching the reference client's parser.
 */
export class SseDecoder {
  private buffer = ''
  private event = ''

  push(chunk: string): SseEvent[] {
    this.buffer += chunk
    const events: SseEvent[] = []
    let index = this.buffer.indexOf('\n')
    while (index !== -1) {
      const line = this.buffer.slice(0, index).replace(/\r$/u, '')
      this.buffer = this.buffer.slice(index + 1)
      index = this.buffer.indexOf('\n')
      if (line === '') { this.event = ''; continue }
      if (line.startsWith('event:')) { this.event = line.slice(6).trim(); continue }
      if (!line.startsWith('data:')) continue
      events.push({ event: this.event, data: line.slice(5).trim() })
    }
    return events
  }
}

/**
 * Read one SSE response to completion.
 * @param response - the fetch response holding a text/event-stream body.
 * @param onEvent - called for every complete frame.
 * @returns fulfillment when the response body closes.
 */
export async function readSse(
  response: Response,
  onEvent: (event: SseEvent) => void,
): Promise<void> {
  if (response.body === null) throw new Error(`The studio stream failed (${String(response.status)}).`)
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  const sse = new SseDecoder()
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    for (const event of sse.push(decoder.decode(value, { stream: true }))) onEvent(event)
  }
}
