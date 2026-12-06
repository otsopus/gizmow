import test from 'node:test'
import assert from 'node:assert/strict'
import { generate, validateCards } from '../supabase/functions/generate-cards/gemini.ts'

const text = 'The iris controls pupil size.'
const card = {
  prompt: 'What controls pupil size?',
  answer: 'Iris',
  wrong: ['Lens', 'Cornea', 'Retina'],
  page: 3,
  quote: text,
}
test('generation validates source and choices and discards temporary evidence', () => {
  assert.deepEqual(validateCards([card], 3, text), [{
    prompt: card.prompt,
    answer: card.answer,
    wrong: card.wrong,
  }])
  for (
    const change of [
      { page: 4 },
      { quote: 'Invented quote' },
      { quote: '' },
      { wrong: ['Lens', 'Lens', 'Cornea'] },
      { wrong: [' iris ', 'Lens', 'Retina'] },
      { prompt: '' },
    ]
  ) {
    assert.throws(() => validateCards([{ ...card, ...change }], 3, text))
  }
})
test('truncated Gemini responses and quota errors fail the batch', async (t) => {
  const mock = t.mock.method(
    globalThis,
    'fetch',
    async () => Response.json({ candidates: [{ finishReason: 'MAX_TOKENS' }] }),
  )
  await assert.rejects(generate(text, 3, 'test', 'model', new AbortController().signal), { status: 422 })
  mock.mock.mockImplementation(async () =>
    new Response(null, { status: 429, headers: { 'retry-after': '60' } })
  )
  await assert.rejects(generate(text, 3, 'test', 'model', new AbortController().signal), { status: 429 })
})
