import test from 'node:test'
import assert from 'node:assert/strict'

test('visual generation validates payloads, authorizes before Gemini, saves evidence, and safely replays', async (t) => {
  let handle
  const settings = { SUPABASE_URL: 'https://db.example', SUPABASE_ANON_KEY: 'public', GEMINI_API_KEY: 'secret', GEMINI_MODEL: 'model' }
  globalThis.Deno = { serve: fn => { handle = fn }, env: { get: key => settings[key] } }
  t.after(() => { delete globalThis.Deno })
  await import('../supabase/functions/generate-cards/index.ts')
  let denied = false, saved, digest, replay = false, daily = false, googleCalls = 0, claims = 0, releases = 0
  let evidenceBasis = 'visual'
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    const body = JSON.parse(init.body)
    if (url.endsWith('/claim_generation_v2')) {
      claims++
      if (denied) return new Response(null, { status: 403 })
      assert.equal(init.headers.Authorization, 'Bearer test')
      assert.equal(body.input_version_arg, 2)
      assert.equal(body.fingerprint_arg, 'a'.repeat(64))
      if (digest) assert.equal(body.input_digest, digest)
      digest = body.input_digest
      return Response.json(replay ? { saved: 1 } : { lease: 'lease' })
    }
    if (url.endsWith('/reserve_gemini_request')) return Response.json({ wait_seconds: daily ? 100 : 0, daily_limit: daily })
    if (url.endsWith('/record_gemini_usage')) return Response.json(null)
    if (url.endsWith('/finish_generation')) {
      if (body.generated === null) releases++
      else saved = body.generated
      return Response.json(body.generated?.length ?? 0)
    }
    assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\//)
    googleCalls++
    assert.equal(body.contents[0].parts[1].inlineData.mimeType, 'image/jpeg')
    return Response.json({ candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify([{
      fact: 'Anhydrous sodium carbonate is soda ash.', prompt: 'What is anhydrous sodium carbonate called?',
      answer: 'Soda ash', wrong: ['Baking soda', 'Washing soda', 'Caustic soda'], page: 4,
      evidence: { basis: evidenceBasis, quote: 'Anhydrous → soda ash', location: 'Carbonate heading, first bullet' },
    }]) }] } }] })
  })
  // Larger than the old 48k text limit, while still within the image request limit.
  const input = { deckId: 'deck', index: 0, page: 4, text: '', inputVersion: 2,
    fingerprint: 'a'.repeat(64), image: { mimeType: 'image/jpeg', data: '/9j/' + 'A'.repeat(100000) } }
  const request = (body, auth = 'Bearer test') => handle(new Request('https://app.example/generate-cards', {
    method: 'POST', headers: { Authorization: auth }, body: JSON.stringify(body),
  }))
  assert.equal((await request(input, '')).status, 401)
  assert.equal((await request({ ...input, image: undefined })).status, 400)
  assert.equal((await request({ ...input, fingerprint: 'invalid' })).status, 400)
  assert.equal((await request({ ...input, image: { ...input.image, data: 'a'.repeat(3000000) } })).status, 413)
  assert.equal(claims, 0)
  denied = true
  assert.equal((await request(input)).status, 403)
  assert.equal(googleCalls, 0)
  denied = false
  const response = await request(input)
  assert.equal(response.status, 200)
  assert.equal((await response.json()).saved, 1)
  assert.equal(saved[0].needs_review, true)
  assert.equal(saved[0].source_evidence.basis, 'visual')
  replay = true
  assert.equal((await request({ ...input, image: { ...input.image, data: '/9j/2Q==' } })).status, 200)
  assert.equal(googleCalls, 1)
  replay = false; evidenceBasis = 'text'
  const recovered = await request({ ...input, index: 1 })
  assert.equal(recovered.status, 200)
  assert.equal((await recovered.json()).saved, 1)
  assert.equal(saved[0].needs_review, true)
  assert.equal(saved[0].source_evidence.basis, 'text')
  assert.equal(saved[0].source_evidence.quote, 'Anhydrous → soda ash')
  assert.equal(googleCalls, 2)
  assert.equal(releases, 0)
  daily = true
  const limited = await request(input)
  assert.equal(limited.status, 429)
  assert.equal((await limited.json()).dailyLimit, true)
  assert.equal(googleCalls, 2)
  assert.equal(releases, 1)
})
