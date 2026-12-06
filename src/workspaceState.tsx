import { createContext, useContext, useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { decodeLibrary, decodeQuiz } from './backup'
import type { Deck, Workspace } from './model'
import { emptyWorkspace, libraryChanges, mergeSnapshot, workspaceSnapshot, type Snapshot } from './librarySync'
import { supabase } from './utils/supabase'

const key = 'recall-workspace-v2'
type Edit = (draft: Workspace) => void
const Context = createContext<{ data: Workspace, save: (edit: Edit) => Promise<boolean>, saveDevice: (edit: Edit) => boolean, refresh: () => void } | null>(null)
export function useWorkspace() { return useContext(Context)! }
export function editDeck(data: Workspace, id: string) {
  const deck = data.decks.find(d => d.id === id)
  if (!deck) throw new Error('This deck has been removed.')
  return deck
}
export function useDeckSave(id: string) {
  const { save } = useWorkspace()
  return (change: (deck: Deck) => void) => save(s => change(editDeck(s, id)))
}
export function readDevice(storageKey = key): Workspace {
  const raw = localStorage.getItem(storageKey)
  if (!raw) return emptyWorkspace()
  const parsed = JSON.parse(raw)
  return { ...decodeLibrary(parsed), quizzes: parsed.quizzes.map(decodeQuiz) }
}

export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Workspace | null>(null)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)
  const snapshot = useRef<Snapshot | null>(null)
  const writing = useRef(false)
  const request = useRef(0)
  const refresh = useCallback(async () => {
    const token = ++request.current
    try {
      const result = await supabase!.rpc('read_library')
      if (token !== request.current) return
      if (result.error) throw Error(result.error.message)
      const next = mergeSnapshot(result.data, readDevice())
      snapshot.current = result.data
      setData(next)
      setError('')
    } catch (e) {
      if (token === request.current) setError('Could not load your Supabase library. ' + (e instanceof Error ? e.message : 'Check your connection.'))
    }
  }, [])
  useEffect(() => {
    const refreshWhenIdle = () => { if (!writing.current) void refresh() }
    refreshWhenIdle()
    const changed = (e: StorageEvent) => { if (!e.key || e.key === key) refreshWhenIdle() }
    const visible = () => { if (!document.hidden) refreshWhenIdle() }
    window.addEventListener('storage', changed)
    window.addEventListener('focus', refreshWhenIdle)
    document.addEventListener('visibilitychange', visible)
    return () => {
      ++request.current
      window.removeEventListener('storage', changed)
      window.removeEventListener('focus', refreshWhenIdle)
      document.removeEventListener('visibilitychange', visible)
    }
  }, [refresh])
  function saveDevice(edit: Edit) {
    if (!snapshot.current || writing.current) return false
    try {
      const next = mergeSnapshot(snapshot.current,readDevice())
      edit(next)
      localStorage.setItem(key,JSON.stringify(next))
      setData(next)
      setError('')
      return true
    } catch (e) { setError(e instanceof Error ? e.message : 'Could not save on this device.'); return false }
  }
  async function save(edit: Edit) {
    if (!snapshot.current || writing.current) return false
    writing.current = true
    setSaving(true)
    ++request.current
    let committed = false
    try {
      const device = readDevice()
      const before = mergeSnapshot(snapshot.current, device)
      const next = structuredClone(before)
      edit(next)
      decodeLibrary(next)
      const changes = libraryChanges(before,next)
      const result = await supabase!.rpc('save_library', { expected: snapshot.current.revision, changes })
      if (result.error) throw Error(result.error.message)
      committed = true
      snapshot.current = workspaceSnapshot(next, result.data)
      // Another tab may have recorded a review or finished a quiz during the request.
      const latest = readDevice()
      const previousAttempts = new Set(before.attempts.map(a => a.id))
      const previousQuizzes = new Set(before.quizzes.map(q => q.id))
      const merged = mergeSnapshot(snapshot.current, {
        decks: [...next.decks, ...latest.decks], folders: next.folders,
        attempts: [...latest.attempts, ...next.attempts.filter(a => !previousAttempts.has(a.id) && !latest.attempts.some(other => other.id === a.id))],
        quizzes: [...latest.quizzes, ...next.quizzes.filter(q => !previousQuizzes.has(q.id) && !latest.quizzes.some(other => other.deckId === q.deckId))],
      })
      localStorage.setItem(key, JSON.stringify(merged))
      setData(merged)
      setError('')
      return true
    } catch (e) {
      await refresh()
      setError((committed ? 'Cloud save succeeded, but device storage failed. ' : 'Could not confirm the cloud save. ') + (e instanceof Error ? e.message : 'Refresh before retrying.'))
      return false
    } finally { writing.current = false; setSaving(false) }
  }
  if (!data) return <main className="work-main"><h1>My library</h1>{error ? <><p role="alert">{error}</p><button className="button" onClick={refresh}>Retry</button></> : <p role="status">Loading your library...</p>}</main>
  return <Context.Provider value={{ data, save, saveDevice, refresh: () => { if (!writing.current) void refresh() } }}>{error && <p role="alert" className="save-error">{error}</p>}{saving && <p role="status">Saving library...</p>}<div inert={saving}>{children}</div></Context.Provider>
}
