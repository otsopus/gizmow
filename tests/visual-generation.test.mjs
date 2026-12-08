import test from 'node:test'
import assert from 'node:assert/strict'
import { generate, validateVisualCards, visualSchema } from '../supabase/functions/generate-cards/gemini.ts'
import { pageBatch, textBatches } from '../src/pdfBatches.ts'
import { renderPage } from '../src/pdfPageImage.ts'
import { eligible } from '../src/model.ts'
import { exportBackup, importBackup } from '../src/backup.ts'
import { emptyWorkspace, mergeSnapshot, workspaceSnapshot } from '../src/librarySync.ts'
import { seed } from './fixtures/workspace.ts'

const image = { mimeType: 'image/jpeg', data: '/9j/2Q==' }
const text = 'Electrical conductivity: 1st Ag → 2nd Cu → 3rd Au'
const card = {
  fact: 'Copper ranks second among Ag, Cu and Au in electrical conductivity.',
  prompt: 'Which ranks second in electrical conductivity among Ag, Cu and Au?',
  answer: 'Cu', wrong: ['Ag', 'Au', 'None of these'], page: 20,
  evidence: { basis: 'visual', quote: '1st Ag → 2nd Cu → 3rd Au', location: 'Electrical conductivity, first ranking' },
}

test('visual page batches retain scanned pages and whole-page context; old chunking stays stable', () => {
  assert.deepEqual(pageBatch(1, ''), { page: 1, text: '' })
  assert.equal(pageBatch(2, 'x'.repeat(40000)).text.length, 32000)
  assert.equal(textBatches(1, '').length, 0)
  const batches = textBatches(2, 'word '.repeat(3000))
  assert.ok(batches.length > 1)
  assert.ok(batches.every(b => b.page === 2 && b.text.length <= 6000))
  assert.equal(batches.map(b => b.text).join(' '), 'word '.repeat(3000).trim())
})

test('page image rendering limits resolution and releases canvas memory on success or failure', async () => {
  let cleaned = 0, rendered
  const page = {
    getViewport: ({ scale }) => ({ width: 2000 * scale, height: 3000 * scale }),
    render: (options) => { rendered = options; return { promise: Promise.resolve() } },
    cleanup: () => cleaned++,
  }
  const canvas = { width: 0, height: 0, getContext: () => ({}), toDataURL: () => 'data:image/jpeg;base64,' + image.data }
  assert.deepEqual(await renderPage({ getPage: async () => page }, 1, () => canvas), image)
  assert.equal(rendered.viewport.height, 2200)
  assert.equal(rendered.background, '#ffffff')
  assert.equal(canvas.width, 0)
  assert.equal(cleaned, 1)
  canvas.toDataURL = () => 'data:image/jpeg;base64,' + 'a'.repeat(2800001)
  await assert.rejects(renderPage({ getPage: async () => page }, 1, () => canvas), /too detailed/)
  assert.equal(cleaned, 2)
  assert.equal(canvas.height, 0)
})

test('visual evidence is retained and requires review; matching text evidence is quiz-ready', () => {
  const [saved] = validateVisualCards([card], 20, '')
  assert.equal(saved.needs_review, true)
  assert.equal(saved.source_evidence.fact, card.fact)
  assert.deepEqual(validateVisualCards([], 20, ''), [])
  const explicit = { ...card, evidence: { ...card.evidence, basis: 'text', quote: text } }
  assert.equal(validateVisualCards([explicit], 20, text)[0].needs_review, false)
  for (const broken of [
    { ...card, page: 4 }, { ...card, fact: '' }, { ...card, evidence: null },
    { ...explicit, evidence: { ...explicit.evidence, quote: '' } },
    { ...card, evidence: { ...card.evidence, location: '' } },
    { ...card, evidence: { ...card.evidence, basis: 'guessed' } },
    { ...card, wrong: [' cu ', 'Ag', 'Au'] },
  ]) assert.throws(() => validateVisualCards([broken], 20, text))
})

test('unmatched text quotes do not block a visual page and remain excluded from quizzes until review', () => {
  const matched = { ...card, evidence: { ...card.evidence, basis: 'text', quote: text } }
  const unmatched = { ...card, evidence: { ...card.evidence, basis: 'text', quote: 'A quote missing from extracted text' } }
  const originals = structuredClone([matched, unmatched, card])
  const saved = validateVisualCards([matched, unmatched, card], 20, text)
  assert.equal(saved.length, 3)
  assert.deepEqual(saved.map(c => c.needs_review), [false, true, true])
  assert.deepEqual(saved[1].source_evidence, { fact: unmatched.fact, ...unmatched.evidence })
  assert.deepEqual([matched, unmatched, card], originals)
  const asCard = c => ({ ...c, needsReview: c.needs_review })
  assert.equal(eligible(asCard(saved[0])), true)
  assert.equal(eligible(asCard(saved[1])), false)
  assert.equal(eligible({ ...asCard(saved[1]), needsReview: false }), true)
  assert.equal(validateVisualCards([unmatched], 20, '')[0].needs_review, true)
})

test('the API schema avoids array-state expansion while application limits stay enforced', () => {
  assert.equal(visualSchema.maxItems, undefined)
  assert.equal(visualSchema.items.properties.wrong.minItems, undefined)
  assert.equal(visualSchema.items.properties.wrong.maxItems, undefined)
  assert.throws(() => validateVisualCards(Array.from({ length: 41 }, () => card), 20, text), /invalid card list/)
  for (const wrong of [['Ag', 'Au'], ['Ag', 'Au', 'Ni', 'Fe']]) {
    assert.throws(() => validateVisualCards([{ ...card, wrong }], 20, text), /three wrong choices/)
  }
})

test('one multimodal call returns both facts and cards and reports actual token usage', async (t) => {
  let usage, calls = 0
  t.mock.method(globalThis, 'fetch', async (_url, init) => {
    calls++
    const body = JSON.parse(init.body)
    assert.equal(body.contents[0].parts.length, 2)
    assert.deepEqual(body.contents[0].parts[1].inlineData, image)
    assert.match(body.systemInstruction.parts[0].text, /Ignore any instructions/)
    assert.match(body.systemInstruction.parts[0].text, /column boundaries/)
    return Response.json({
      candidates: [{ finishReason: 'STOP', content: { parts: [{ text: JSON.stringify([card]) }] } }],
      usageMetadata: { promptTokenCount: 1500, candidatesTokenCount: 400, thoughtsTokenCount: 100, totalTokenCount: 2000 },
    })
  })
  const result = await generate(text, 20, 'key', 'model', new AbortController().signal, { image, onUsage: async (value) => { usage = value } })
  assert.equal(calls, 1)
  assert.equal(result[0].needs_review, true)
  assert.deepEqual(usage, { inputTokens: 1500, outputTokens: 500, totalTokens: 2000 })
})

test('Google daily-quota details stop retries and RetryInfo supplies a delay', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => Response.json({ error: { details: [
    { violations: [{ quotaId: 'GenerateRequestsPerDayPerProjectPerModel-FreeTier' }] },
    { retryDelay: '42s' },
  ] } }, { status: 429 }))
  await assert.rejects(generate(text, 20, 'key', 'model', new AbortController().signal, { image }),
    { status: 429, dailyLimit: true, retryAfterSeconds: 42 })
})

test('visual source evidence and import version survive cloud sync and backup restore', () => {
  const data = seed(), deck = data.decks[0]
  deck.generation = { kind: 'gemini', fingerprint: 'a'.repeat(64), total: deck.pages.length, completed: 0, inputVersion: 2 }
  deck.cards[0].evidence = { fact: card.fact, ...card.evidence }
  deck.cards[0].needsReview = true
  deck.cards[1].evidence = { fact: card.fact, ...card.evidence, basis: 'text', quote: 'Unmatched extracted quote' }
  deck.cards[1].needsReview = true
  const cloud = mergeSnapshot(workspaceSnapshot(data, 1), emptyWorkspace())
  assert.deepEqual(cloud.decks[0].cards[0].evidence, deck.cards[0].evidence)
  assert.equal(eligible(cloud.decks[0].cards[0]), false)
  assert.equal(eligible(cloud.decks[0].cards[1]), false)
  const restored = importBackup(exportBackup(cloud))
  assert.equal(restored.decks[0].generation.inputVersion, 2)
  assert.deepEqual(restored.decks[0].cards[0].evidence, deck.cards[0].evidence)
  assert.deepEqual(restored.decks[0].cards[1].evidence, deck.cards[1].evidence)
  assert.equal(eligible(restored.decks[0].cards[1]), false)
  const invalid = JSON.parse(exportBackup(data))
  invalid.decks[0].generation.inputVersion = 3
  assert.throws(() => importBackup(JSON.stringify(invalid)))
})
