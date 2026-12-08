import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import { prepareBackup, restoreBackup } from '../src/cloudBackup.ts'
import { exportBackup } from '../src/backup.ts'
import { beginQuiz, uid } from '../src/model.ts'
import { workspaceSnapshot } from '../src/librarySync.ts'
import { seed } from './fixtures/workspace.ts'
import { acknowledge, addEvent, listEvents, openOutbox } from '../src/studyProgress.ts'
import { acknowledgeAttempts, listAttempts, queueAttempt } from '../src/quizHistory.ts'

test('export waits for both device queues and uses only the fresh server snapshot', async () => {
  const db = await openOutbox(uid())
  try {
    const data = seed(), deck = data.decks[0], card = deck.cards[0]
    const quiz = beginQuiz(deck.id, deck.cards, 2, 'exam')
    const attempt = {...quiz, completed: quiz.started}
    await queueAttempt(db, attempt)
    await addEvent(db, {id:uid(), kind:'flag', card:card.id, difficult:true})
    let reads = 0
    const read = async () => {
      reads++
      const snapshot = workspaceSnapshot(data, 4)
      snapshot.cards[0].difficult = true
      snapshot.folders[0].name = 'Renamed on another device'
      return {...snapshot, attempts:[attempt], quizzes:[quiz], processingLease:'private'}
    }
    await assert.rejects(prepareBackup(db, async () => {}, read), /pending/)
    assert.equal(reads, 0)
    const file = JSON.parse(await prepareBackup(db, async () => {
      await acknowledge(db, await listEvents(db))
      await acknowledgeAttempts(db, await listAttempts(db))
    },read))
    assert.equal(reads,1)
    assert.deepEqual(Object.keys(file).sort(),['attempts','decks','folders','format','version'])
    assert.equal(file.folders[0].name, 'Renamed on another device')
    assert.equal(file.decks[0].cards[0].difficult,true)
    assert.deepEqual(file.attempts,[attempt])
    await assert.rejects(prepareBackup(db, async () => {}, async () => {throw Error('offline')}),/offline/)
  } finally { db.close() }
})

test('restore validates before writing and reuses the unconfirmed operation across a reload', async () => {
  const owner = uid(), data = seed(), file = exportBackup(data)
  let db = await openOutbox(owner)
  try {
    await assert.rejects(restoreBackup(db, '{"version":27}', () => assert.fail('unexpected write')), /version 1/)
    let originalId, originalDigest
    await assert.rejects(restoreBackup(db,file,async (copy,id,digest) => {
      assert.notEqual(copy.decks[0].id,data.decks[0].id)
      originalId=id; originalDigest=digest
      throw Error('lost response')
    }),/lost response/)
    db.close()
    db=await openOutbox(owner)
    const counts=await restoreBackup(db,file,async (copy,id,digest) => {
      assert.equal(id,originalId); assert.equal(digest,originalDigest)
      assert.equal(copy.decks[0].folder,copy.folders[0].id)
    })
    assert.deepEqual(counts,{folders:data.folders.length,decks:data.decks.length,attempts:0})
    await restoreBackup(db,file,async (_copy,id) => assert.notEqual(id,originalId))
  } finally { db.close() }
})
