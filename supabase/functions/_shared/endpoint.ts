import { GenerationError } from './gemini.ts'

type Rpc = (name: string, args: object) => Promise<unknown>
type Reply = (status: number, data: object) => Response

export async function handleRequest(
  req: Request,
  handle: (input: Record<string, unknown>, rpc: Rpc, reply: Reply) => Promise<Response>,
  maxBodyBytes = 48000,
) {
  const origin = req.headers.get('origin')
  const allowed = (Deno.env.get('ALLOWED_ORIGINS') ?? 'http://localhost:5173').split(',').map((s) => s.trim())
  const headers = {
    'content-type': 'application/json',
    'vary': 'Origin',
    'access-control-allow-origin': origin && allowed.includes(origin) ? origin : '',
    'access-control-allow-headers': 'authorization, apikey, content-type, x-client-info',
    'access-control-allow-methods': 'POST, OPTIONS',
  }
  const requestId = crypto.randomUUID()
  const reply = (status: number, data: object) =>
    new Response(JSON.stringify({ ...data, requestId }), { status, headers })
  if (origin && !allowed.includes(origin)) return reply(403, { error: 'Origin is not configured.' })
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers })
  if (req.method !== 'POST') return reply(405, { error: 'POST required.' })
  const authorization = req.headers.get('Authorization')
  if (!authorization?.startsWith('Bearer ')) return reply(401, { error: 'Sign in with the owner account.' })
  async function rpc(name: string, args: object) {
    const res = await fetch(Deno.env.get('SUPABASE_URL') + '/rest/v1/rpc/' + name, {
      method: 'POST',
      headers: {
        apikey: Deno.env.get('SUPABASE_ANON_KEY')!,
        Authorization: authorization!,
        'content-type': 'application/json',
      },
      body: JSON.stringify(args),
    })
    if (!res.ok) {
      if ([401, 403, 404].includes(res.status)) {
        throw new GenerationError(res.status, 'Owner access or function setup could not be verified.')
      }
      const err = await res.json()
      if (err.code === 'P0001') throw new GenerationError(409, err.message)
      throw new GenerationError(409, 'The database request failed. Refresh before retrying.')
    }
    return res.json()
  }
  try {
    if (Number(req.headers.get('content-length')) > maxBodyBytes) {
      throw new GenerationError(413, 'Request too large.')
    }
    const reader = req.body?.getReader()
    if (!reader) throw new GenerationError(400, 'Missing request body.')
    const decoder = new TextDecoder()
    let body = '', bytes = 0
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > maxBodyBytes) {
        await reader.cancel()
        throw new GenerationError(413, 'Batch too large.')
      }
      body += decoder.decode(value, { stream: true })
    }
    body += decoder.decode()
    let input
    try {
      input = JSON.parse(body)
    } catch {
      throw new GenerationError(400, 'Invalid request.')
    }
    if (!input || typeof input !== 'object' || Array.isArray(input)) {
      throw new GenerationError(400, 'Invalid request.')
    }
    return await handle(input, rpc, reply)
  } catch (err) {
    if (err instanceof GenerationError) return reply(err.status, {
      error: err.message, retryAfterSeconds: err.retryAfterSeconds, dailyLimit: err.dailyLimit,
      upstreamStatus: err.upstreamStatus, upstreamCode: err.upstreamCode,
    })
    if (err instanceof Error && ['TimeoutError', 'AbortError'].includes(err.name)) {
      return reply(504, { error: 'The request timed out. Please retry.' })
    }
    return reply(502, { error: 'The request was interrupted. Check your connection and retry.' })
  }
}
