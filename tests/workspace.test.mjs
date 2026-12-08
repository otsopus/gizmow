import test from 'node:test'
import assert from 'node:assert/strict'
import { beginQuiz, eligible, parsePages, retryCards, reviewed, score } from '../src/model.ts'
import { seed } from './fixtures/workspace.ts'
import { sampleCards, lectures } from '../src/samples.ts'
import { exportBackup, importBackup } from '../src/backup.ts'

test('page ranges preserve physical order, remove duplicates, and reject invalid selections', () => {
  assert.deepEqual(parsePages('4, 1-2, 2, 1', 4), [1, 2, 4])
  for (const bad of ['', '1,', '-1', '0', '3-2', '1-5', '1.5', '1--3']) assert.throws(() => parsePages(bad, 4))
  assert.deepEqual(sampleCards(lectures[0], 3), [])
  assert.ok(sampleCards(lectures[0], 4).every(c => c.pages[0] === 4 && eligible(c)))
})

test('review counts are unique and choice eligibility respects manual review', () => {
  const deck = seed().decks[0], card = deck.cards[0]
  assert.equal(reviewed(deck), 0)
  card.firstReview = card.lastReview = new Date(0).toISOString()
  card.lastReview = new Date().toISOString()
  assert.equal(reviewed(deck), 1)
  card.needsReview = true
  assert.equal(eligible(card), false)
  card.needsReview = false
  card.wrong[0] = card.answer.toUpperCase()
  assert.equal(eligible(card), false)
  card.wrong[0] = ''
  assert.equal(eligible(card), false)
})

for (const mode of ['exam', 'feedback']) {
  test(mode + ' freezes question content, scores unanswered questions and retries surviving cards', () => {
    const deck = seed().decks[0]
    const quiz = beginQuiz(deck.id, deck.cards, 4, mode)
    const [correct, deleted, changed, ineligible] = quiz.questions
    correct.selected = correct.answer
    changed.selected = changed.choices.find(c => c !== changed.answer)
    const attempt = { ...quiz, completed: new Date().toISOString() }
    const snapshot = JSON.stringify(attempt)
    deck.cards = deck.cards.filter(c => c.id !== deleted.cardId)
    deck.cards.find(c => c.id === changed.cardId).prompt = 'Revised prompt'
    deck.cards.find(c => c.id === ineligible.cardId).needsReview = true
    const retry = retryCards(deck, attempt)
    assert.equal(retry.skipped, 2)
    assert.deepEqual(retry.cards.map(c => c.prompt), ['Revised prompt'])
    assert.equal(score(attempt), 1)
    assert.equal(JSON.stringify(attempt), snapshot)
  })
}

test('backup copies remap linked folders, cards, attempts and deleted question references', () => {
  const data = seed(), deck = data.decks[0]
  deck.generation.completed = 1
  const quiz = beginQuiz(deck.id, deck.cards, deck.cards.length, 'exam')
  const parent = { ...quiz, completed: quiz.started }
  const child = { ...beginQuiz(deck.id, deck.cards, 2, 'feedback', parent.id), completed: parent.completed }
  data.attempts = [parent, child]
  deck.cards = deck.cards.filter(c => c.id !== parent.questions[0].cardId)
  const json = exportBackup(data)
  assert.equal(JSON.parse(json).quizzes, undefined)
  const copies = importBackup(json), restored = copies.decks[0]
  assert.notEqual(restored.id, deck.id)
  assert.equal(restored.folder, copies.folders[0].id)
  assert.equal(restored.generation.completed, 1)
  assert.equal(copies.attempts[0].deckId, restored.id)
  assert.equal(copies.attempts[1].parent, copies.attempts[0].id)
  const historical = copies.attempts[0].questions
  assert.ok(!restored.cards.some(c => c.id === historical[0].cardId))
  assert.ok(historical.slice(1).every(q => restored.cards.some(c => c.id === q.cardId)))
  assert.deepEqual(historical.map(q => q.choices), parent.questions.map(q => q.choices))
  assert.notEqual(importBackup(json).folders[0].id, copies.folders[0].id)
})

test('backups use the new brand and still restore files exported before the rename', () => {
  const data = seed(), raw = JSON.parse(exportBackup(data))
  assert.equal(raw.format, 'waniknow')
  raw.format = 'recall-club'
  const restored = importBackup(JSON.stringify(raw))
  assert.equal(restored.decks.length, data.decks.length)
  assert.equal(restored.decks[0].cards[0].prompt, data.decks[0].cards[0].prompt)
  assert.equal(restored.decks[0].folder, restored.folders[0].id)
  assert.notEqual(restored.decks[0].id, data.decks[0].id)
  raw.format = 'unknown-app'
  assert.throws(() => importBackup(JSON.stringify(raw)), /WaniKnow\? version 1 backup/)
})

test('malformed and incompatible backups fail before import', () => {
  const raw = JSON.parse(exportBackup(seed()))
  for (const mutate of [
    x => { x.version++ }, x => { x.decks[0].folder = 'missing' },
    x => { x.decks[0].cards[0].pages = [100] }, x => { x.folders.push(x.folders[0]) },
    x => { x.decks[0].generation.completed = 99 }
  ]) {
    const broken = structuredClone(raw)
    mutate(broken)
    assert.throws(() => importBackup(JSON.stringify(broken)))
  }
})
