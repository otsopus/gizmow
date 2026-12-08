import test from 'node:test'
import assert from 'node:assert/strict'
import { GenerationError } from '../supabase/functions/_shared/gemini.ts'
import { usageRecorder, withGeminiSlot } from '../supabase/functions/_shared/throttle.ts'

test('shared provider cooldowns are returned as retry guidance without calling Gemini', async () => {
  await assert.rejects(withGeminiSlot(async () => ({ wait_seconds: 60 }), new AbortController().signal,
    () => assert.fail('Gemini must wait')), { status: 429, retryAfterSeconds: 60, dailyLimit: false })
  await assert.rejects(withGeminiSlot(async () => ({ wait_seconds: 3600, daily_limit: true }), new AbortController().signal,
    () => assert.fail('daily quota is exhausted')), { status: 429, dailyLimit: true })
})

test('a timed-out reservation wait never calls Gemini', async () => {
  await assert.rejects(withGeminiSlot(async () => ({ wait_seconds: 6 }), AbortSignal.timeout(10),
    () => assert.fail('timed out before a reservation was available')), { name: 'TimeoutError' })
})

test('upstream throttles establish a shared cooldown and telemetry failures preserve successful results', async () => {
  const calls = []
  const rpc = async (name, args) => {
    calls.push([name, args])
    if (name === 'reserve_gemini_request') return { wait_seconds: 0 }
    if (name === 'record_gemini_usage') throw Error('temporarily unavailable')
  }
  await assert.rejects(withGeminiSlot(rpc, new AbortController().signal,
    async () => { throw new GenerationError(429, 'Busy', 42, false) }), { status: 429 })
  assert.deepEqual(calls[1], ['cooldown_gemini_requests', { seconds_arg: 42, daily_arg: false }])
  let measured
  await usageRecorder(rpc, value => { measured = value })({ inputTokens: 1000, outputTokens: 300, totalTokens: 1300 })
  assert.equal(measured.inputTokens, 1000)
})
