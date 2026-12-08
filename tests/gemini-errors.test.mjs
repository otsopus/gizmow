import test from 'node:test'
import assert from 'node:assert/strict'
import { requestGemini } from '../supabase/functions/_shared/gemini.ts'
import { handleRequest } from '../supabase/functions/_shared/endpoint.ts'

test('Gemini errors expose diagnostic codes and safe guidance without provider messages or secrets', async (t) => {
  const key = 'test-private-key', source = 'Private lecture text'
  let payload, httpStatus
  const logs = []
  t.mock.method(console, 'warn', (...args) => { logs.push(args) })
  t.mock.method(globalThis, 'fetch', async () => Response.json(payload, { status: httpStatus }))
  for (const [status, code, message, reason, expected] of [
    [400, 'INVALID_ARGUMENT', 'The response schema has too many states: ' + source, null, /response schema/],
    [400, 'INVALID_ARGUMENT', 'API key not valid: ' + key, 'API_KEY_INVALID', /API key/],
    [403, 'PERMISSION_DENIED', 'Forbidden ' + key, 'API_KEY_HTTP_REFERRER_BLOCKED', /restrictions/],
    [403, 'PERMISSION_DENIED', 'Service disabled in private project', 'SERVICE_DISABLED', /disabled/],
    [404, 'NOT_FOUND', 'Unknown model ' + key, null, /model is unavailable/],
    [400, 'INVALID_ARGUMENT', 'Cannot decode image: ' + source, null, /page image/],
    [400, 'INVALID_ARGUMENT', 'maxOutputTokens is too high', null, /output-token/],
    [503, 'UNAVAILABLE', source, null, /temporarily unavailable/],
  ]) {
    httpStatus = status
    payload = { error: { status: code, message, details: reason ? [{ reason }] : [] } }
    await assert.rejects(requestGemini('instruction', { text: source }, { type: 'ARRAY' }, 100, key, 'model', new AbortController().signal), error => {
      assert.equal(error.upstreamStatus, status)
      assert.equal(error.upstreamCode, code)
      assert.match(error.message, expected)
      assert.ok(!error.message.includes(key))
      assert.ok(!error.message.includes(source))
      return true
    })
  }
  assert.ok(!JSON.stringify(logs).includes(key))
  assert.ok(!JSON.stringify(logs).includes(source))
  httpStatus = 400; payload = null
  await assert.rejects(requestGemini('', {}, {}, 1, key, 'model', new AbortController().signal), { upstreamCode: 'UNKNOWN' })
})

test('the function response carries safe upstream diagnostics for deployment troubleshooting', async (t) => {
  globalThis.Deno = { env: { get: () => undefined } }
  t.after(() => { delete globalThis.Deno })
  t.mock.method(console, 'warn', () => {})
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: {
    status: 'INVALID_ARGUMENT', message: 'Response schema is too complex.',
  } }, { status: 400 }))
  const response = await handleRequest(new Request('https://app.example', {
    method: 'POST', headers: { Authorization: 'Bearer test' }, body: '{}',
  }), async () => {
    await requestGemini('', {}, {}, 1, 'private-key', 'model', new AbortController().signal)
    throw Error('Unreachable')
  })
  assert.equal(response.status, 502)
  const body = await response.json()
  assert.equal(body.upstreamStatus, 400)
  assert.equal(body.upstreamCode, 'INVALID_ARGUMENT')
  assert.match(body.error, /simplified schema/)
  assert.ok(body.requestId)
})
