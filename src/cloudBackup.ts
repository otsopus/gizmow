import { exportBackup, importBackup } from './backup.ts'
import { emptyWorkspace, mergeSnapshot, type Snapshot } from './librarySync.ts'
import { uid, type Library } from './model.ts'
import { listAttempts } from './quizHistory.ts'
import { committed, listEvents } from './studyProgress.ts'

export async function prepareBackup(db: IDBDatabase, flush: () => Promise<void>, read: () => Promise<Snapshot>) {
  async function hasPending() {
    const [reviews, quizzes] = await Promise.all([listEvents(db), listAttempts(db)])
    return reviews.length > 0 || quizzes.length > 0
  }
  if (await hasPending()) {
    await flush()
    if (await hasPending()) throw Error('Study changes or quizzes are still pending. Reconnect and export again.')
  }
  const snapshot = await read()
  if (!Array.isArray(snapshot.attempts)) throw Error('The cloud snapshot is missing quiz history.')
  return exportBackup(mergeSnapshot(snapshot, emptyWorkspace()))
}

// Keep one operation ID per unconfirmed file and account, including across reloads.
// Once confirmed, selecting the file again intentionally creates another copy.
async function restoreOperation(db: IDBDatabase, key: string, confirmed?: string) {
  const tx = db.transaction('metadata', 'readwrite')
  const store = tx.objectStore('metadata')
  const read = store.get(key)
  let id: string
  read.onsuccess = () => {
    id = read.result ?? uid()
    if (!confirmed && !read.result) store.put(id, key)
    if (confirmed === id) store.delete(key)
  }
  await committed(tx)
  return id!
}

export async function restoreBackup(db: IDBDatabase, text: string,
  write: (copy: Library, operationId: string, digest: string) => Promise<void>) {
  const copy = importBackup(text)
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text))
  const digest = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,'0')).join('')
  const key = 'restore:' + digest
  const id = await restoreOperation(db, key)
  await write(copy, id, digest)
  try { await restoreOperation(db, key, id) }
  catch { throw Error('Supabase confirmed the restore. This browser could not clear its retry record. Refresh your library to view the copies.') }
  return { folders: copy.folders.length, decks: copy.decks.length, attempts: copy.attempts.length }
}
