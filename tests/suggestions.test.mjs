import test from 'node:test'
import assert from 'node:assert/strict'

test('suggestions require the owner and return validated candidates without saving a card', async (t) => {
  let handle
  const settings = {
    SUPABASE_URL: 'https://db.example',
    SUPABASE_ANON_KEY: 'public',
    GEMINI_API_KEY: 'test',
    GEMINI_MODEL: 'test-model',
  }
  globalThis.Deno = {
    serve(fn) {
      handle = fn
    },
    env: { get: (key) => settings[key] },
  }
  t.after(() => {
    delete globalThis.Deno
  })
  await import('../supabase/functions/suggest-distractors/index.ts')
  let owner = false, choices = [' Lens ', 'Retina', 'Cornea'], calls = 0, quota = false
  t.mock.method(globalThis, 'fetch', async (url, init) => {
    if (url === settings.SUPABASE_URL + '/rest/v1/rpc/is_recall_owner') {
      assert.equal(init.headers.Authorization, 'Bearer test')
      return Response.json(owner)
    }
    if (url === settings.SUPABASE_URL + '/rest/v1/rpc/reserve_gemini_request') return Response.json({ wait_seconds: 0 })
    if (url === settings.SUPABASE_URL + '/rest/v1/rpc/record_gemini_usage' ||
      url === settings.SUPABASE_URL + '/rest/v1/rpc/cooldown_gemini_requests') return Response.json(null)
    assert.match(url, /^https:\/\/generativelanguage\.googleapis\.com\//)
    calls++
    assert.equal(init.headers['x-goog-api-key'], 'test')
    if (quota) return new Response(null, { status: 429, headers: { 'retry-after': '30' } })
    return Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(choices) }] } }],
    })
  })
  const request = (body, authorization = 'Bearer test') =>
    handle(
      new Request('https://db.example/functions/v1/suggest-distractors', {
        method: 'POST',
        headers: { Authorization: authorization },
        body: JSON.stringify(body),
      }),
    )
  const card = { prompt: 'What controls pupil size?', answer: 'Iris' }
  assert.equal((await request(card, '')).status, 401)
  assert.equal((await request(card)).status, 403)
  owner = true
  assert.equal((await request({ ...card, answer: ' ' })).status, 400)
  assert.equal(calls, 0)
  const ok = await request(card)
  assert.equal(ok.status, 200)
  assert.deepEqual((await ok.json()).choices, ['Lens', 'Retina', 'Cornea'])
  for (choices of [['a', 'b'], ['a', ' A ', 'b'], [' IRIS ', 'b', 'c'], [0, 'b', 'c']]) {
    assert.equal((await request(card)).status, 422)
  }
  quota = true
  const limited = await request(card)
  assert.equal(limited.status, 429)
  assert.match((await limited.json()).error, /30/)
})
