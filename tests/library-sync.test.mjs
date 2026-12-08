import test from 'node:test'
import assert from 'node:assert/strict'
import { seed } from './fixtures/workspace.ts'
import { emptyWorkspace, libraryChanges, mergeSnapshot, workspaceSnapshot } from '../src/librarySync.ts'

test('cloud round trip preserves deck content, order and sources, and keeps reviews on their device', () => {
  const device = seed()
  device.decks[0].cards[1].difficult = true
  const snapshot = workspaceSnapshot(device, 4)
  assert.deepEqual(mergeSnapshot(snapshot, device), device)
  assert.equal(mergeSnapshot(snapshot, emptyWorkspace()).decks[0].cards[1].difficult, false)
})

test('editing one answer and reviewing a different card writes only the edited content row', () => {
  const before = seed()
  const after = structuredClone(before)
  after.decks[0].cards[0].answer = 'edited'
  after.decks[0].cards[1].difficult = true
  const changes = libraryChanges(before, after)
  assert.deepEqual(changes.cards.put.map(c => c.id), [before.decks[0].cards[0].id])
  assert.deepEqual(changes.decks, { put: [], remove: [] })
  assert.deepEqual(changes.folders, { put: [], remove: [] })
})
