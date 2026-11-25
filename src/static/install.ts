import { createStaticBackend } from './backend'

/**
 * Routes the app's own same-origin /api/ requests to the in-browser backend, so that an attempt never leaves the browser.
 * Every other request (the site's own static files) goes to the network as before; nothing outside /api/ is handled here.
 * Imported before the app (main.ts), so the app's transport finds the Study server it expects.
 */
const network = globalThis.fetch.bind(globalThis)
const contentRoot = new URL(`${import.meta.env.BASE_URL}content/`, location.href)
const backend = createStaticBackend((path, signal) => network(new URL(path, contentRoot), { signal: signal ?? undefined }), localStorage)

const refuse = (status: number, error: string) => new Response(JSON.stringify({ error }), { status, headers: { 'Content-Type': 'application/json' } })

globalThis.fetch = async (input, init) => {
  const request = input instanceof Request ? input : null
  const url = new URL(request ? request.url : String(input), location.href)
  if (url.origin !== location.origin || !url.pathname.startsWith('/api/')) return network(input, init)
  const method = init?.method ?? request?.method ?? 'GET', signal = init?.signal ?? request?.signal
  signal?.throwIfAborted()
  // The app sends JSON text; a Request object's own body is read the same way. Anything else is refused, never forwarded.
  let raw = ''
  if (typeof init?.body === 'string') raw = init.body
  else if (init?.body != null) return refuse(400, 'Invalid request.')
  else if (request && !['GET', 'HEAD'].includes(method.toUpperCase())) raw = await request.clone().text()
  let body: unknown
  try { body = raw ? JSON.parse(raw) : undefined } catch { return refuse(400, 'Invalid request.') }
  return backend(url.pathname, method, body, signal)
}
