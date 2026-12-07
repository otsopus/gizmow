import { createContext, type ReactNode, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { decodeLibrary, decodeQuiz } from './backup'
import { deletionKey, pendingDeletionKey, prepareDeviceLibrary } from './accountData'
import { prepareBackup, restoreBackup } from './cloudBackup'
import { type Attempt, type Deck, uid, type Workspace } from './model'
import { acknowledgeAttempts, listAttempts, migrateQuizHistory, nextAttempts, queueAttempt, withQueuedAttempts } from './quizHistory'
import {
  emptyWorkspace,
  libraryChanges,
  mergeSnapshot,
  type Snapshot,
  workspaceSnapshot,
} from './librarySync'
import { supabase } from './utils/supabase'

import {
  acknowledge,
  addEvent,
  type Entry,
  listEvents,
  migrateDeviceProgress,
  openOutbox,
  overlayEvents,
  seedProgress,
  type StudyEvent,
} from './studyProgress'

const key = 'recall-workspace-v2'
type Edit = (draft: Workspace) => void
const Context = createContext<
  {
    data: Workspace
    deleteAccount: () => Promise<'reauthenticate' | 'deleted'>
    recordStudy: (event: Omit<StudyEvent, 'id'>) => Promise<boolean>
    flushStudy: () => Promise<void>
    downloadBackup: () => Promise<string>
    restoreFile: (text: string) => ReturnType<typeof restoreBackup>
    finishQuiz: (id: string) => Promise<boolean>
    save: (edit: Edit) => Promise<boolean>
    saveDevice: (edit: Edit) => boolean
    refresh: () => void
  } | null
>(null)
export function useWorkspace() {
  return useContext(Context)!
}
export function editDeck(data: Workspace, id: string) {
  const deck = data.decks.find((d) => d.id === id)
  if (!deck) throw new Error('This deck has been removed.')
  return deck
}
export function useDeckSave(id: string) {
  const { save } = useWorkspace()
  return (change: (deck: Deck) => void) => save((s) => change(editDeck(s, id)))
}
export function readDevice(storageKey = key): Workspace {
  const raw = localStorage.getItem(storageKey)
  if (!raw) return emptyWorkspace()
  const parsed = JSON.parse(raw)
  return { ...decodeLibrary(parsed), quizzes: parsed.quizzes.map(decodeQuiz) }
}

export function WorkspaceProvider({ children, ownerId }: { children: ReactNode; ownerId: string }) {
  const [data, setData] = useState<Workspace | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState<boolean | 'deleting'>(false)
  const snapshot = useRef<Snapshot | null>(null)
  const writing = useRef(false)
  const request = useRef(0)
  const db = useRef<IDBDatabase | null>(null)
  const [storageAttempt, retryStorage] = useState(0)
  const [pending, setPending] = useState<Entry[]>([])
  const [queuedQuizzes, setQueuedQuizzes] = useState<Attempt[]>([])
  const [notice, setNotice] = useState('')
  const [syncing, setSyncing] = useState(false)
  const inFlight = useRef<Promise<void> | null>(null)
  const again = useRef(false)
  const refresh = useCallback((): Promise<void> => {
    const store = db.current
    if (!store || writing.current) return Promise.resolve()
    if (inFlight.current) {
      again.current = true
      return inFlight.current
    }
    const work = async () => {
      do {
        again.current = false
        const token = ++request.current
        try {
          const batch = (await listEvents(store)).slice(0, 200)
          if (store !== db.current) break
          if (batch.length) {
            setSyncing(true)
            const result = await supabase!.rpc('apply_study_events', { account: ownerId, events: batch })
              .abortSignal(AbortSignal.timeout(20000))
            if (result.error) throw Error(result.error.message)
            if (result.data.length) {
              setNotice('A queued study change targeted a deleted card and could not be applied.')
            }
          }
          const submissions = nextAttempts(await listAttempts(store))
          if (submissions.length) {
            setSyncing(true)
            const response = await supabase!.rpc('submit_quiz_attempts', {account: ownerId, attempts: submissions})
              .abortSignal(AbortSignal.timeout(20000))
            if (response.error) throw Error(response.error.message)
            if (response.data.length) setNotice('A queued quiz belonged to a deleted deck and could not be saved.')
          }
          const result = await supabase!.rpc('read_library_with_history').abortSignal(AbortSignal.timeout(20000))
          if (result.error) throw Error(result.error.message)
          if (token !== request.current || store !== db.current || writing.current) break
          const next = mergeSnapshot(result.data, readDevice())
          if (batch.length) await acknowledge(store, batch)
          if (submissions.length) await acknowledgeAttempts(store, submissions)
          const remaining = await listEvents(store)
          const remainingQuizzes = await listAttempts(store)
          if (token !== request.current || store !== db.current || writing.current) break
          snapshot.current = result.data
          setData(next)
          setPending(remaining)
          setQueuedQuizzes(remainingQuizzes)
          setError('')
          if (remaining.length || remainingQuizzes.length) again.current = true
        } catch (e) {
          if (store === db.current && token === request.current) {
            setError(
              'Could not sync the library. Pending changes stay on this device. ' +
                (e instanceof Error ? e.message : 'Check your connection.'),
            )
          }
          break
        }
      } while (again.current && store === db.current && !writing.current)
    }
    inFlight.current = work().finally(() => {
      inFlight.current = null
      setSyncing(false)
    })
    return inFlight.current
  }, [ownerId])
  useEffect(() => {
    let active = true
    async function start() {
      await prepareDeviceLibrary(ownerId)
      if (!active) return
      const store = await openOutbox(ownerId)
      if (!active) {
        store.close()
        return
      }
      db.current = store
      const device = readDevice()
      await migrateDeviceProgress(store, device)
      await migrateQuizHistory(store, device.attempts)
      if (!active) return
      setPending(await listEvents(store))
      setQueuedQuizzes(await listAttempts(store))
      await refresh()
    }
    void start().catch(e => {
      if (active) setError('Could not open study storage. ' + (e instanceof Error ? e.message : 'Allow browser storage and reload.'))
    })
    const wake = () => {
      void refresh()
    }
    const changed = (e: StorageEvent) => {
      if (!e.key || e.key === key) wake()
    }
    const visible = () => {
      if (!document.hidden) wake()
    }
    window.addEventListener('online', wake)
    window.addEventListener('storage', changed)
    window.addEventListener('focus', wake)
    document.addEventListener('visibilitychange', visible)
    return () => {
      active = false
      ++request.current
      db.current?.close()
      db.current = null
      window.removeEventListener('online', wake)
      window.removeEventListener('storage', changed)
      window.removeEventListener('focus', wake)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [ownerId, refresh, storageAttempt])
  useEffect(() => {
    if (!pending.length && !queuedQuizzes.length) return
    const timer = window.setInterval(() => {
      if (navigator.onLine) void refresh()
    }, 15000)
    return () => clearInterval(timer)
  }, [pending.length, queuedQuizzes.length, refresh])
  async function downloadBackup() {
    const store = db.current
    if (!store || writing.current) throw Error('Wait for the current library save and try again.')
    return prepareBackup(store, refresh, async () => {
      const {data, error} = await supabase!.rpc('export_library_snapshot', {account: ownerId})
        .abortSignal(AbortSignal.timeout(60000))
      if (error) throw Error('Could not download the cloud backup. ' + error.message)
      if (db.current !== store) throw Error('Sign in again to export this library.')
      return data
    })
  }
  async function deleteAccount(): Promise<'reauthenticate' | 'deleted'> {
    if (writing.current) throw Error('Wait for the current library save and try again.')
    writing.current = true
    setSaving('deleting')
    ++request.current
    try {
      // Record the owner before sending so a reload can check a lost response.
      localStorage.setItem(pendingDeletionKey, ownerId)
      const {data, error, response} = await supabase!.functions.invoke('delete-account', {
        body: {confirmed: true, expectedOwner: ownerId},
        timeout: 40000,
      })
      if (error) {
        const detail = await response?.json().catch(() => null)
        if (detail?.code === 'reauthenticate' || response?.status === 401) {
          localStorage.removeItem(pendingDeletionKey)
          return 'reauthenticate'
        }
        throw Error(detail?.error || 'Could not confirm account deletion. Check your connection and retry.')
      }
      if (data?.deleted !== true) throw Error('Could not confirm account deletion. Try again.')
      localStorage.setItem(deletionKey, ownerId)
      location.replace('/account-deleted')
      return 'deleted'
    } finally {
      writing.current = false
      setSaving(false)
    }
  }
  async function restoreFile(text: string) {
    const store = db.current
    if (!store || writing.current) throw Error('Wait for the current library save and try again.')
    writing.current = true
    setSaving(true)
    ++request.current
    try {
      return await restoreBackup(store, text, async (library, operation_id, file_digest) => {
        const {error} = await supabase!.rpc('restore_library_backup', {account: ownerId, operation_id, file_digest, library})
          .abortSignal(AbortSignal.timeout(60000))
        if (error) throw Error('Could not confirm the restore. You can retry the same file. ' + error.message)
      })
    } finally {
      writing.current = false
      setSaving(false)
      void refresh()
    }
  }
  async function finishQuiz(id: string) {
    const store = db.current
    if (!store || !snapshot.current) return false
    try {
      const device = readDevice()
      const quiz = device.quizzes.find(q => q.id === id)
      if (quiz) await queueAttempt(store, { ...quiz, completed: new Date().toISOString() })
      const queued = await listAttempts(store)
      const completed = queued.find(a => a.id === id) ?? snapshot.current.attempts?.find(a => a.id === id)
      if (!completed) { await refresh(); return !!snapshot.current?.attempts?.some(a => a.id === id) }
      setQueuedQuizzes(queued)
      // The durable submission also suppresses this active quiz after a crash between writes.
      const latest = readDevice()
      latest.quizzes = latest.quizzes.filter(q => q.id !== id)
      setData(mergeSnapshot(snapshot.current,latest))
      try { localStorage.setItem(key, JSON.stringify(latest)) }
      catch { setNotice('Quiz submitted. The browser could not clear its unfinished copy.') }
      void refresh()
      return true
    } catch (e) {
      setError('Could not finish saving this quiz on your device. ' + (e instanceof Error ? e.message : 'Try again.'))
      return false
    }
  }
  async function recordStudy(change: Omit<StudyEvent, 'id'>) {
    const store = db.current
    if (!store) return false
    try {
      await addEvent(store, { ...change, id: uid() })
      setPending(await listEvents(store))
      void refresh()
      return true
    } catch {
      setError('Could not queue your study change. Check browser storage and try again.')
      return false
    }
  }
  function saveDevice(edit: Edit) {
    if (!snapshot.current || writing.current) return false
    try {
      const next = withQueuedAttempts(overlayEvents(mergeSnapshot(snapshot.current, readDevice()), pending), queuedQuizzes)
      edit(next)
      localStorage.setItem(key, JSON.stringify(next))
      setData(next)
      setError('')
      return true
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not save on this device.')
      return false
    }
  }
  async function save(edit: Edit) {
    if (!snapshot.current || writing.current) return false
    writing.current = true
    setSaving(true)
    ++request.current
    let committed = false
    try {
      const device = readDevice()
      const before = withQueuedAttempts(mergeSnapshot(snapshot.current, device),queuedQuizzes)
      const next = structuredClone(before)
      edit(next)
      decodeLibrary(next)
      const changes = libraryChanges(before, next)
      const existing = new Set(before.decks.flatMap((d) => d.cards.map((c) => c.id)))
      const initialProgress = next.decks.flatMap((d) =>
        d.cards.filter((c) => !existing.has(c.id)).flatMap(seedProgress)
      )
      const previousAttempts = new Set(before.attempts.map(a => a.id))
      const newAttempts = next.attempts.filter(a => !previousAttempts.has(a.id))
      const result = await supabase!.rpc('save_library_with_history', {
        expected: snapshot.current.revision,
        changes: { ...changes, initialProgress, newAttempts },
      })
      if (result.error) throw Error(result.error.message)
      committed = true
      const previousCards = new Map(snapshot.current.cards.map((card) => [card.id, card]))
      const updated = workspaceSnapshot(next, result.data)
      const keptDecks = new Set(next.decks.map(d => d.id))
      updated.attempts = [...(snapshot.current.attempts ?? []), ...newAttempts].filter(a => keptDecks.has(a.deckId))
      for (const row of updated.cards) {
        const prior = previousCards.get(row.id)
        if (prior && 'first_review' in prior) {
          Object.assign(row, {
            first_review: prior.first_review,
            last_review: prior.last_review,
            difficult: prior.difficult,
          })
        }
      }
      snapshot.current = updated
      // Another tab may have recorded a review or finished a quiz during the request.
      const latest = readDevice()
      const previousQuizzes = new Set(before.quizzes.map((q) => q.id))
      const merged = mergeSnapshot(snapshot.current, {
        decks: [...next.decks, ...latest.decks],
        folders: next.folders,
        attempts: updated.attempts,
        quizzes: [
          ...latest.quizzes,
          ...next.quizzes.filter((q) =>
            !previousQuizzes.has(q.id) && !latest.quizzes.some((other) => other.deckId === q.deckId)
          ),
        ],
      })
      localStorage.setItem(key, JSON.stringify(merged))
      setData(merged)
      setError('')
      return true
    } catch (e) {
      writing.current = false
      await refresh()
      setError(
        (committed
          ? 'Cloud save succeeded, but device storage failed. '
          : 'Could not confirm the cloud save. ') +
          (e instanceof Error ? e.message : 'Refresh before retrying.'),
      )
      return false
    } finally {
      writing.current = false
      setSaving(false)
      if (committed) void refresh()
    }
  }
  if (!data) {
    return (
      <main className='work-main'>
        <h1>My library</h1>
        {error
          ? (
            <>
              <p role='alert'>{error}</p>
              <button
                className='button'
                onClick={() => retryStorage((n) => n + 1)}
              >
                Retry
              </button>
            </>
          )
          : <p role='status'>Loading your library...</p>}
      </main>
    )
  }
  return (
    <Context.Provider
      value={{
        deleteAccount,
        data: withQueuedAttempts(overlayEvents(data, pending),queuedQuizzes),
        finishQuiz,
        recordStudy,
        flushStudy: refresh,
        downloadBackup,
        restoreFile,
        save,
        saveDevice,
        refresh: () => {
          if (!writing.current) void refresh()
        },
      }}
    >
      {error && <p role='alert' className='save-error'>{error}</p>}
      {notice && <p role='status'>{notice}</p>}
      {queuedQuizzes.length > 0 && <p role="status">{queuedQuizzes.length} completed quiz submission(s) {syncing ? 'syncing' : 'pending sync'} <button onClick={refresh}>Retry sync</button></p>}
      {pending.length > 0 && (
        <p role='status'>
          {pending.length} study change(s) {syncing ? 'syncing' : 'pending sync'}{' '}
          <button type='button' onClick={refresh}>Retry sync</button>
        </p>
      )}
      {saving && <p role='status'>{saving === 'deleting' ? 'Verifying account deletion…' : 'Saving library...'}</p>}
      <div inert={!!saving}>{children}</div>
    </Context.Provider>
  )
}
