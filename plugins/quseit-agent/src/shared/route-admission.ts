import type { IncomingMessage, ServerResponse } from 'node:http'

/** Structural slice of the host Connection service used by exact routes. */
export interface RouteAdmissionContext {
  readonly connection: {
    admit(req: IncomingMessage): { readonly rejection: number } | { readonly peer?: unknown }
  }
}

/**
 * Authorize one exact webServer route across DSH runtime generations.
 *
 * DSH 0.2.x webServer handlers receive `(req, res)` only, so plugins call
 * `ctx.connection.admit(req)` themselves and write 401/403 on rejection.
 *
 * DSH 0.3.x webServer already authorizes the route (default policy required)
 * and passes the admitted Peer as the third handler argument. Calling the old
 * `connection.admit(req)` again inside that handler throws
 * `cannot get property "connection.authentication" without inject`; the
 * webServer catches it and answers an empty HTTP 400. When the host supplies
 * that third argument the route is already admitted, so leave Connection
 * untouched and proceed.
 *
 * @param ctx - owning plugin context (only its connection service is read on 0.2.x).
 * @param req - Node request passed to the route handler.
 * @param res - Node response used to report a 0.2.x admission rejection.
 * @param peer - third handler argument supplied by DSH 0.3.x after admission.
 * @returns true when the caller may handle the request.
 */
export function admitRoute(
  ctx: RouteAdmissionContext,
  req: IncomingMessage,
  res: ServerResponse,
  peer?: unknown,
): boolean {
  if (peer !== undefined && peer !== null) return true
  const admission = ctx.connection.admit(req)
  if ('rejection' in admission) {
    res.writeHead(admission.rejection, { 'cache-control': 'no-store' })
    res.end(admission.rejection === 401 ? 'unauthorized' : 'forbidden')
    return false
  }
  return true
}
