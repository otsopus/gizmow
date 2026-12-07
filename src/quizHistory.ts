import type { Attempt, Workspace } from './model'
import { committed } from './studyProgress.ts'

// The first completed snapshot wins, including concurrent submissions from two tabs.
function addIfMissing(store: IDBObjectStore, attempt: Attempt) {
  const read = store.getKey(attempt.id)
  read.onsuccess = () => { if (read.result === undefined) store.add(attempt) }
}

export function queueAttempt(db: IDBDatabase, attempt: Attempt) {
  const tx = db.transaction('attempts','readwrite')
  addIfMissing(tx.objectStore('attempts'), attempt)
  return committed(tx)
}

export function migrateQuizHistory(db: IDBDatabase, attempts: Attempt[]) {
  const tx = db.transaction(['metadata','attempts'],'readwrite')
  const metadata = tx.objectStore('metadata')
  const check = metadata.get('quiz-history-imported')
  check.onsuccess = () => {
    if (check.result) return
    for (const attempt of attempts) addIfMissing(tx.objectStore('attempts'),attempt)
    metadata.put(true,'quiz-history-imported')
  }
  return committed(tx)
}

export function listAttempts(db: IDBDatabase): Promise<Attempt[]> {
  return new Promise((resolve,reject) => {
    const req = db.transaction('attempts').objectStore('attempts').getAll()
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

export function acknowledgeAttempts(db: IDBDatabase, attempts: Attempt[]) {
  const tx = db.transaction('attempts','readwrite')
  for (const attempt of attempts) tx.objectStore('attempts').delete(attempt.id)
  return committed(tx)
}

// Parents must be available in Postgres by the time a submission batch commits.
export function nextAttempts(queue: Attempt[], limit = 20): Attempt[] {
  const ids = new Set(queue.map(a => a.id))
  const ready: Attempt[] = []
  const children = new Map<string, Attempt[]>()
  for (const attempt of queue) {
    if (attempt.parent && ids.has(attempt.parent)) {
      const siblings = children.get(attempt.parent) ?? []
      siblings.push(attempt)
      children.set(attempt.parent, siblings)
    } else ready.push(attempt)
  }
  for (let index = 0; index < Math.min(limit, ready.length); index++) {
    for (const child of children.get(ready[index].id) ?? []) ready.push(child)
  }
  // Older backups can contain cycles. The deferred parent constraint accepts
  // these only when the remaining linked attempts commit together.
  return ready.length ? ready.slice(0, limit) : queue
}

export function withQueuedAttempts(data: Workspace, pending: Attempt[]): Workspace {
  const ids = new Set(data.attempts.map(a => a.id))
  const decks = new Set(data.decks.map(d => d.id))
  const extra = pending.filter(a => !ids.has(a.id) && decks.has(a.deckId))
  for (const a of extra) ids.add(a.id)
  return { ...data, attempts: [...data.attempts,...extra], quizzes: data.quizzes.filter(q => !ids.has(q.id)) }
}
