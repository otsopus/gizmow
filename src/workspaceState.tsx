import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { decodeLibrary, decodeQuiz } from './backup'
import type { Deck, Workspace } from './model'
import { seed } from './samples'

const key = 'recall-workspace-v1'
type Save = (edit: (draft: Workspace) => void) => boolean
const Context = createContext<{ data: Workspace, save: Save } | null>(null)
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
function read(): Workspace {
  const raw = localStorage.getItem(key)
  if (raw === null) {
    const data = seed()
    localStorage.setItem(key, JSON.stringify(data))
    return data
  }
  const data = JSON.parse(raw)
  if (!Array.isArray(data.quizzes) || typeof data.signedIn !== 'boolean') throw new Error('Invalid workspace')
  return { ...decodeLibrary(data), quizzes: data.quizzes.map(decodeQuiz), signedIn: data.signedIn }
}
export function WorkspaceProvider({ children }: { children: ReactNode }) {
  const [data, setData] = useState<Workspace | null>(() => { try { return read() } catch { return null } })
  const [error, setError] = useState('')
  function refresh() {
    try { setData(read()); setError('') } catch { setError('Could not read this browser’s saved library.') }
  }
  useEffect(() => {
    const storage = (e: StorageEvent) => { if (e.key === key || e.key === null) refresh() }
    window.addEventListener('focus', refresh)
    window.addEventListener('storage', storage)
    return () => { window.removeEventListener('focus', refresh); window.removeEventListener('storage', storage) }
  }, [])
  function save(edit: (draft: Workspace) => void) {
    try {
      const next = read()
      edit(next)
      localStorage.setItem(key, JSON.stringify(next))
      setData(next)
      setError('')
      return true
    } catch (e) {
      setError(e instanceof Error && !(e instanceof DOMException) ? e.message : 'Your change could not be saved. Check available browser storage and try again.')
      return false
    }
  }
  if (!data) return <main className="work-main"><h1>Library unavailable</h1><p>Check that this browser allows local storage, then try again.</p><button className="button" onClick={refresh}>Try again</button> <a href="/">Home</a></main>
  return <Context.Provider value={{ data, save }}>{error && <p role="alert" className="save-error">{error}</p>}{children}</Context.Provider>
}
