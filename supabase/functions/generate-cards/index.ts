import { generate, GenerationError } from './gemini.ts'

Deno.serve(async (req) => {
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
  if (!authorization?.startsWith('Bearer ')) return reply(401, { error: 'Sign in to generate cards.' })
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
        throw new GenerationError(res.status, 'Owner access or generation setup could not be verified.')
      }
      const err = await res.json()
      if (err.code === 'P0001') throw new GenerationError(409, err.message)
      throw new GenerationError(409, 'Deck or batch unavailable. Refresh the library before retrying.')
    }
    return res.json()
  }
  try {
    if (Number(req.headers.get('content-length')) > 48000) throw new GenerationError(413, 'Batch too large.')
    const reader = req.body?.getReader()
    if (!reader) throw new GenerationError(400, 'Missing batch.')
    const decoder = new TextDecoder()
    let body = '', bytes = 0
    while (true) {
      const { value, done } = await reader.read()
      if (done) break
      bytes += value.byteLength
      if (bytes > 48000) {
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
    const { deckId, index, page, text, split } = input ?? {}
    if (
      typeof deckId !== 'string' || deckId.length > 128 || !Number.isSafeInteger(index) || index < 0 ||
      !Number.isSafeInteger(page) || page < 1 ||
      typeof text !== 'string' || !text.trim() || text.length > 6000
    ) throw new GenerationError(400, 'Invalid deck, batch or source page.')
    const model = Deno.env.get('GEMINI_MODEL'), key = Deno.env.get('GEMINI_API_KEY')
    if (!model || !key) throw new GenerationError(503, 'Configure GEMINI_API_KEY and GEMINI_MODEL.')
    const hash = await crypto.subtle.digest(
      'SHA-256',
      new TextEncoder().encode(JSON.stringify([1, model, page, text])),
    )
    const args = { deck_key: deckId, batch_no_arg: index, source_page: page }
    const claim = await rpc('claim_generation', {
      ...args,
      input_digest: Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, '0')).join(''),
    })
    if (claim.saved !== undefined) return reply(200, { saved: claim.saved })
    const finish = (generated: unknown) =>
      rpc('finish_generation', { ...args, lease_token: claim.lease, generated })
    try {
      const signal = AbortSignal.timeout(90000)
      let cut = text.lastIndexOf(' ', Math.ceil(text.length / 2))
      if (cut <= 0) cut = Math.ceil(text.length / 2)
      const parts = split === true ? [text.slice(0, cut), text.slice(cut)].filter((s) => s.trim()) : [text]
      const cards = []
      for (const part of parts) cards.push(...await generate(part, page, key, model, signal))
      return reply(200, { saved: await finish(cards) })
    } catch (err) {
      await finish(null).catch(() => {})
      throw err
    }
  } catch (err) {
    if (err instanceof GenerationError) return reply(err.status, { error: err.message })
    if (err instanceof Error && ['TimeoutError', 'AbortError'].includes(err.name)) {
      return reply(504, { error: 'Gemini timed out. Retry this batch.' })
    }
    return reply(502, { error: 'Generation interrupted. Check your connection and retry.' })
  }
})
