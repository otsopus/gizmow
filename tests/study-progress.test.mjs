import test from 'node:test'
import assert from 'node:assert/strict'
import 'fake-indexeddb/auto'
import { seed } from './fixtures/workspace.ts'
import { uid } from '../src/model.ts'
import { mergeSnapshot, workspaceSnapshot } from '../src/librarySync.ts'
import {
  acknowledge,
  addEvent,
  listEvents,
  migrateDeviceProgress,
  openOutbox,
  overlayEvents,
} from '../src/studyProgress.ts'

test('the account outbox survives reopening and acknowledges only delivered events', async () => {
  const owner = uid()
  let db = await openOutbox(owner)
  const secondTab = await openOutbox(owner)
  const other = await openOutbox(uid())
  const card = uid()
  const first = { id: uid(), card, kind: 'flag', difficult: true }
  const second = { id: uid(), card, kind: 'flag', difficult: false }
  await addEvent(db, first)
  const delivered = await listEvents(db)
  await addEvent(secondTab, second)
  db.close()
  db = await openOutbox(owner)
  assert.deepEqual((await listEvents(db)).map((e) => e.id), [first.id, second.id])
  assert.deepEqual(await listEvents(other), [])
  await acknowledge(db, delivered)
  await acknowledge(secondTab, delivered)
  assert.deepEqual((await listEvents(db)).map((e) => e.id), [second.id])
  db.close()
  secondTab.close()
  other.close()
})

test('two tabs migrate previous device progress once', async () => {
  const owner = uid(), db = await openOutbox(owner), tab = await openOutbox(owner)
  const local = seed(), card = local.decks[0].cards[0]
  card.difficult = true
  card.firstReview = '2026-01-01T10:00:00.000Z'
  card.lastReview = '2026-01-04T10:00:00.000Z'
  await Promise.all([migrateDeviceProgress(db, local), migrateDeviceProgress(tab, local)])
  const events = await listEvents(db)
  assert.equal(events.length, 1)
  assert.deepEqual([events[0].card, events[0].first, events[0].last, events[0].difficult], [
    card.id,
    card.firstReview,
    card.lastReview,
    true,
  ])
  await acknowledge(db, events)
  await migrateDeviceProgress(tab, local)
  assert.deepEqual(await listEvents(tab), [])
  db.close()
  tab.close()
})

test('cloud progress supersedes stale local data and offline events project in order', () => {
  const local = seed(), card = local.decks[0].cards[0]
  card.difficult = true
  const snapshot = workspaceSnapshot(local, 2)
  const last = '2026-01-04T00:00:00.000Z', earlier = '2026-01-01T00:00:00.000Z'
  Object.assign(snapshot.cards[0], { first_review: last, last_review: last, difficult: false })
  const base = mergeSnapshot(snapshot, local)
  assert.equal(base.decks[0].cards[0].difficult, false)
  const pending = [{ id: uid(), card: card.id, kind: 'review', first: earlier, last: earlier }, {
    id: uid(),
    card: card.id,
    kind: 'flag',
    difficult: true,
  }]
  const result = overlayEvents(base, pending).decks[0].cards[0]
  assert.deepEqual([result.firstReview, result.lastReview, result.difficult], [earlier, last, true])
  assert.equal(base.decks[0].cards[0].firstReview, last)
})
