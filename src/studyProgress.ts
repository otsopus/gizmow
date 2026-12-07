import { type Card, uid, type Workspace } from './model.ts'

export type StudyEvent = {
  id: string
  card: string
  kind: 'review' | 'flag' | 'seed'
  first?: string | null
  last?: string | null
  difficult?: boolean
}
export function seedProgress(card: Card): StudyEvent[] {
  if (!card.firstReview && !card.difficult) return []
  return [{
    id: uid(),
    card: card.id,
    kind: 'seed',
    first: card.firstReview,
    last: card.lastReview,
    ...(card.difficult ? { difficult: true } : {}),
  }]
}
export function overlayEvents(data: Workspace, events: StudyEvent[]): Workspace {
  if (!events.length) return data
  const copy = structuredClone(data)
  const cards = new Map(copy.decks.flatMap((d) => d.cards.map((c) => [c.id, c] as const)))
  for (const event of events) {
    const card = cards.get(event.card)
    if (!card) continue
    if (event.first && (!card.firstReview || card.firstReview > event.first)) card.firstReview = event.first
    if (event.last && (!card.lastReview || card.lastReview < event.last)) card.lastReview = event.last
    if (event.difficult !== undefined) card.difficult = event.difficult
  }
  return copy
}

export function openOutbox(account: string): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('recall-study-' + account, 2)
    let blocked = false
    request.onblocked = () => {
      blocked = true
      reject(Error('Close other Recall Club tabs and retry the storage upgrade.'))
    }
    request.onupgradeneeded = event => {
      if (event.oldVersion < 1) {
        request.result.createObjectStore('events', { keyPath: 'sequence', autoIncrement: true })
        request.result.createObjectStore('metadata')
      }
      request.result.createObjectStore('attempts', { keyPath: 'id' })
    }
    request.onsuccess = () => {
      if (blocked) { request.result.close(); return }
      request.result.onversionchange = () => request.result.close()
      resolve(request.result)
    }
    request.onerror = () => reject(request.error)
  })
}
export type Entry = StudyEvent & { sequence: number }
export function listEvents(db: IDBDatabase): Promise<Entry[]> {
  return new Promise((resolve, reject) => {
    const req = db.transaction('events').objectStore('events').getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}
export function committed(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve()
    tx.onabort = () => reject(tx.error ?? Error('Study storage unavailable.'))
  })
}
export function addEvent(db: IDBDatabase, event: StudyEvent) {
  const tx = db.transaction('events', 'readwrite')
  tx.objectStore('events').add(event)
  return committed(tx)
}
export function acknowledge(db: IDBDatabase, batch: Entry[]) {
  const tx = db.transaction('events', 'readwrite')
  for (const event of batch) tx.objectStore('events').delete(event.sequence)
  return committed(tx)
}
export function migrateDeviceProgress(db: IDBDatabase, data: Workspace) {
  const tx = db.transaction(['metadata', 'events'], 'readwrite')
  const metadata = tx.objectStore('metadata')
  const check = metadata.get('imported')
  check.onsuccess = () => {
    if (check.result) return
    for (const deck of data.decks) {
      for (const card of deck.cards) {
        for (const event of seedProgress(card)) tx.objectStore('events').add(event)
      }
    }
    metadata.put(true, 'imported')
  }
  return committed(tx)
}
