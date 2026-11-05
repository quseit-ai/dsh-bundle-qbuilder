import type { IncomingMessage, ServerResponse } from 'node:http'

/** A request-stage failure carrying an HTTP status and wire code. */
export class HttpError extends Error {
  readonly status: number
  readonly code: string

  constructor(status: number, code: string, message: string) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

/** Read and parse one bounded JSON object request body. */
export async function readJson(
  req: IncomingMessage,
  maxBytes: number,
): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = []
  let size = 0
  for await (const chunk of req) {
    const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk as string)
    size += buffer.byteLength
    if (size > maxBytes) throw new HttpError(413, 'body_too_large', 'Request body is too large.')
    chunks.push(buffer)
  }
  if (chunks.length === 0) throw new HttpError(400, 'bad_request', 'A JSON body is required.')
  let parsed: unknown
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    throw new HttpError(400, 'bad_request', 'Request body is not valid JSON.')
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new HttpError(400, 'bad_request', 'Request body must be a JSON object.')
  }
  return parsed as Record<string, unknown>
}

/** Open one SSE response. */
export function sseStart(res: ServerResponse): void {
  res.writeHead(200, {
    'content-type': 'text/event-stream; charset=utf-8',
    'cache-control': 'no-store',
    connection: 'keep-alive',
  })
}

/** Write one unnamed SSE data frame. */
export function sseData(res: ServerResponse, payload: unknown): void {
  res.write(`data: ${JSON.stringify(payload)}\n\n`)
}

/** Write one named SSE event frame. */
export function sseEvent(res: ServerResponse, event: string, payload: unknown): void {
  res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`)
}

/** Write the terminal `data: [DONE]` sentinel the client expects. */
export function sseDone(res: ServerResponse): void {
  res.write('data: [DONE]\n\n')
}

/**
 * Answer an error. Before the SSE stream opens this is a JSON response; after
 * it opens, an SSE error frame (the client already parses both).
 */
export function failResponse(res: ServerResponse, error: unknown): void {
  const code = typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string'
    ? (error as { code: string }).code
    : 'internal_error'
  const message = error instanceof Error && error.message !== '' ? error.message : 'The studio request failed.'
  if (res.headersSent) {
    sseEvent(res, 'error', { code, message })
    res.end()
    return
  }
  const status = error instanceof HttpError ? error.status : 500
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' })
  res.end(JSON.stringify({ error: code, message }))
}
