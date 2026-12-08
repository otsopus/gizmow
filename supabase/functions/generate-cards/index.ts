import { generate } from './gemini.ts'
import { GenerationError, type PageImage, type Usage } from '../_shared/gemini.ts'
import { handleRequest } from '../_shared/endpoint.ts'
import { usageRecorder, withGeminiSlot } from '../_shared/throttle.ts'

Deno.serve((req) =>
  handleRequest(req, async (input, rpc, reply) => {
    const { deckId, index, page, text, split, image, fingerprint } = input ?? {}
    const inputVersion = input.inputVersion ?? 1
    const visual = inputVersion === 2
    if (
      typeof deckId !== 'string' || deckId.length > 128 || typeof index !== 'number' ||
      !Number.isSafeInteger(index) || index < 0 ||
      typeof page !== 'number' || !Number.isSafeInteger(page) || page < 1 ||
      ![1, 2].includes(inputVersion as number) ||
      typeof text !== 'string' || (!visual && !text.trim()) || text.length > (visual ? 32000 : 6000)
    ) throw new GenerationError(400, 'Invalid deck, batch or source page.')
    let pageImage: PageImage | undefined
    if (visual) {
      if (!image || typeof image !== 'object' || !('data' in image) || !('mimeType' in image) ||
        image.mimeType !== 'image/jpeg' || typeof image.data !== 'string' ||
        image.data.length > 2800000 || !/^\/9j\/[A-Za-z0-9+/]*={0,2}$/.test(image.data) ||
        image.data.length % 4 !== 0 || typeof fingerprint !== 'string' || !/^[a-f0-9]{64}$/.test(fingerprint)) {
        throw new GenerationError(400, 'A valid page image and original PDF fingerprint are required.')
      }
      pageImage = { mimeType: 'image/jpeg', data: image.data }
    } else if (image !== undefined) throw new GenerationError(400, 'Images require a visual import.')
    const model = Deno.env.get('GEMINI_MODEL'), key = Deno.env.get('GEMINI_API_KEY')
    if (!model || !key) throw new GenerationError(503, 'Configure GEMINI_API_KEY and GEMINI_MODEL.')
    const hash = await crypto.subtle.digest(
      'SHA-256',
      // Do not hash JPEG bytes: browsers can encode the same source page differently on resume.
      new TextEncoder().encode(JSON.stringify(visual ? [2, model, page, text, fingerprint] : [1, model, page, text])),
    )
    const args = { deck_key: deckId, batch_no_arg: index, source_page: page }
    const claim = await rpc('claim_generation_v2', {
      ...args,
      input_version_arg: inputVersion,
      fingerprint_arg: visual ? fingerprint : null,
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
      const parts = !visual && split === true ? [text.slice(0, cut), text.slice(cut)].filter((s) => s.trim()) : [text]
      const cards = []
      let usage: Usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0 }
      const onUsage = usageRecorder(rpc, (used) => {
        usage = { inputTokens: usage.inputTokens + used.inputTokens, outputTokens: usage.outputTokens + used.outputTokens, totalTokens: usage.totalTokens + used.totalTokens }
      })
      for (const part of parts) cards.push(...await withGeminiSlot(rpc, signal,
        () => generate(part, page, key, model, signal, { image: pageImage, onUsage })))
      return reply(200, { saved: await finish(cards), usage })
    } catch (err) {
      await finish(null).catch(() => {})
      throw err
    }
  }, 3000000)
)
