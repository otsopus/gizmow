import assert from 'node:assert/strict'
import test from 'node:test'
import 'fake-indexeddb/auto'
import { beginQuiz, uid } from '../src/model.ts'
import { seed } from './fixtures/workspace.ts'
import { emptyWorkspace, mergeSnapshot, workspaceSnapshot } from '../src/librarySync.ts'
import { openOutbox } from '../src/studyProgress.ts'
import { acknowledgeAttempts, listAttempts, migrateQuizHistory, nextAttempts, queueAttempt, withQueuedAttempts } from '../src/quizHistory.ts'

function completed(deck, mode, parent = null) {
  const quiz = beginQuiz(deck.id, deck.cards, 2, mode, parent)
  quiz.questions[0].selected = quiz.questions[0].answer
  return { ...quiz, completed: quiz.started }
}

test('offline quiz submission survives reopening and preserves the first submitted answers', async () => {
  const owner = uid(), data = seed(), quiz = completed(data.decks[0], 'exam')
  data.quizzes.push(quiz)
  let db = await openOutbox(owner)
  const tab = await openOutbox(owner), other = await openOutbox(uid())
  await queueAttempt(db, quiz)
  const changed = structuredClone(quiz)
  changed.questions[0].selected = null
  await queueAttempt(tab, changed)
  db.close()
  db = await openOutbox(owner)
  const queued = await listAttempts(db)
  assert.deepEqual(queued, [quiz])
  assert.deepEqual(await listAttempts(other), [])
  const shown = withQueuedAttempts(data, queued)
  assert.deepEqual(shown.attempts, [quiz])
  assert.equal(shown.quizzes.length, 0)
  const retry = completed(data.decks[0], 'feedback', quiz.id)
  await queueAttempt(tab, retry)
  await acknowledgeAttempts(db, queued)
  await acknowledgeAttempts(db, queued)
  assert.deepEqual(await listAttempts(db), [retry])
  db.close(); tab.close(); other.close()
})

test('a version 1 queue upgrades in place and migrates old quiz history once', async () => {
  const owner = uid()
  const original = await new Promise((resolve, reject) => {
    const req = indexedDB.open('recall-study-' + owner, 1)
    req.onupgradeneeded = () => {
      req.result.createObjectStore('events', {keyPath:'sequence',autoIncrement:true}).add({card:'keep'})
      req.result.createObjectStore('metadata')
    }
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
  original.close()
  const db = await openOutbox(owner)
  const {listEvents} = await import('../src/studyProgress.ts')
  assert.equal((await listEvents(db))[0].card, 'keep')
  const deck = seed().decks[0], parent = completed(deck, 'exam'), child = completed(deck, 'feedback', parent.id)
  await migrateQuizHistory(db,[child,parent])
  assert.deepEqual(nextAttempts([child,parent],1),[parent])
  await acknowledgeAttempts(db,[parent])
  await migrateQuizHistory(db,[child,parent])
  assert.deepEqual(await listAttempts(db),[child])
  db.close()
})

test('another device reads the frozen score, choices and unanswered questions after card deletion', () => {
  const data = seed(), deck = data.decks[0], attempt = completed(deck,'feedback')
  deck.cards = []
  const snapshot = {...workspaceSnapshot(data,1), attempts:[{...attempt,score:1}]}
  const remote = mergeSnapshot(snapshot, emptyWorkspace())
  assert.deepEqual(remote.attempts, snapshot.attempts)
  assert.equal(remote.quizzes.length,0)
  assert.throws(() => mergeSnapshot({...snapshot,attempts:[{...attempt,score:2}]}, emptyWorkspace()))
})
