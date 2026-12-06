import { useState } from 'react'
import { exportBackup, importBackup } from './backup'
import { navigate } from './navigation'
import { useWorkspace } from './workspaceState'
import { supabase } from './utils/supabase'

export type Theme = 'system' | 'dark' | 'light'
export type ThemeProps = { theme: Theme, changeTheme: (theme: Theme) => void }

export function Settings({ theme, changeTheme }: ThemeProps) {
  const { data, save } = useWorkspace()
  const [message, setMessage] = useState('')
  const [importing, setImporting] = useState(false)
  const [checking, setChecking] = useState(false)
  const [connection, setConnection] = useState('')
  async function checkConnection() {
    if (!supabase) {
      setConnection('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY and restart Vite.')
      return
    }
    setChecking(true)
    try {
      const { error } = await supabase.storage.listBuckets()
      setConnection(error ? `Connection check failed. ${error.message}` : 'Connected to Supabase Storage.')
    } catch {
      setConnection('Could not reach Supabase. Check your network and project URL.')
    } finally {
      setChecking(false)
    }
  }
  function download() {
    const url = URL.createObjectURL(new Blob([exportBackup(data)], { type: 'application/json' }))
    const a = document.createElement('a')
    a.href = url; a.download = 'recall-club-' + new Date().toISOString().slice(0, 10) + '.json'
    a.click()
    setTimeout(() => URL.revokeObjectURL(url), 10000)
  }
  async function restore(file?: File) {
    if (!file) return
    setImporting(true); setMessage('')
    try {
      if (file.size > 20 * 1024 * 1024) throw new Error('Choose a backup smaller than 20 MiB.')
      const copy = importBackup(await file.text())
      if (save(s => {
        if (!s.signedIn) throw new Error('Sign in to import your backup.')
        s.folders.push(...copy.folders); s.decks.push(...copy.decks); s.attempts.push(...copy.attempts)
      })) setMessage(`Imported ${copy.folders.length} folders, ${copy.decks.length} decks, and ${copy.attempts.length} completed quizzes as copies.`)
    } catch (e) { setMessage((e as Error).message) }
    finally { setImporting(false) }
  }
  return <><a className="back" href="/library">← Library</a><h1>Settings<span>.</span></h1>
    <div className="stack"><section className="panel stack"><h2>Appearance</h2><label>Theme<select value={theme} onChange={e => changeTheme(e.target.value as Theme)}><option value="system">Device theme</option><option value="light">Light</option><option value="dark">Dark</option></select></label></section>
      <section className="panel stack"><h2>Supabase connection</h2>
        <div><button className="button" disabled={checking} onClick={checkConnection}>Check connection</button></div>
        <p role="status">{checking ? 'Checking connection…' : connection}</p></section>
      <section className="panel stack"><h2>Library backup</h2><p>Export folders, decks, study progress, and completed quizzes. Importing adds separate copies to this browser.</p><div><button className="button" onClick={download}>Export JSON backup</button></div>
        <label>Import JSON backup<input type="file" accept=".json,application/json" disabled={importing} onChange={e => {
          const file = e.target.files?.[0]; e.target.value = ''; void restore(file)
        }}/></label><p role="status">{importing ? 'Reading backup…' : message}</p></section>
      <section className="panel stack"><h2>Demo account</h2><p>Your library and active quizzes are saved in this browser. Sign in again here to continue.</p>
        <div className="actions"><button className="secondary" onClick={() => { if (save(s => { s.signedIn = false })) navigate('/login', true) }}>Sign out</button>
          <button className="danger" onClick={() => {
            if (confirm('Delete this demo account and all folders, decks, progress, and quiz history in this browser?') &&
              save(s => Object.assign(s, { signedIn: false, folders: [], decks: [], quizzes: [], attempts: [] }))) navigate('/login', true)
          }}>Delete demo account</button></div></section></div></>
}
