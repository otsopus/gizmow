import { generate } from './gemini.ts'
import { GenerationError } from '../_shared/gemini.ts'
import { handleRequest } from '../_shared/endpoint.ts'

Deno.serve((req) =>
  handleRequest(req, async (input, rpc, reply) => {
    const { deckId, index, page, text, split } = input ?? {}
    if (
      typeof deckId !== 'string' || deckId.length > 128 || typeof index !== 'number' ||
      !Number.isSafeInteger(index) || index < 0 ||
      typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1 ||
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
    if (!claim || typeof claim !== 'object') throw new GenerationError(502, 'Invalid batch status.')
    if ('saved' in claim && typeof claim.saved === 'number') return reply(200, { saved: claim.saved })
    if (!('lease' in claim) || typeof claim.lease !== 'string') {
      throw new GenerationError(502, 'Invalid batch lease.')
    }
    const finish = (generated: unknown) =>
      rpc('finish_generation', { ...args, lease_token: claim.lease, generated })
    try {
      const signal = AbortSignal.timeout(90000)
      let cut = text.lastIndexOf(' ', Math.ceil(text.length / 2))
      if (cut <= 0) {
        cut = Math.ceil(text.length / 2)
      }
      const parts = split === true ? [text.slice(0, cut), text.slice(cut)].filter((s) => s.trim()) : [text]
      const cards = []
      for (const part of parts) cards.push(...await generate(part, page, key, model, signal))
      return reply(200, { saved: await finish(cards) })
    } catch (err) {
      await finish(null).catch(() => {})
      throw err
    }
  })
)
