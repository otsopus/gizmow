import { useEffect, useRef, useState } from 'react'
import { readDevice, useWorkspace } from './workspaceState'
import { supabase } from './utils/supabase'
import { DeleteAccount } from './AccountDeletion'

export type Theme = 'system' | 'dark' | 'light'
export type ThemeProps = { theme: Theme, changeTheme: (theme: Theme) => void }

export function Settings({ theme, changeTheme }: ThemeProps) {
  const { save, saveDevice, flushStudy, downloadBackup, restoreFile } = useWorkspace()
  const [message, setMessage] = useState('')
  const [accountError, setAccountError] = useState('')
  const [importing, setImporting] = useState(false)
  const [exporting, setExporting] = useState(false)
  const [prepared, setPrepared] = useState<{url: string, name: string} | null>(null)
  const active = useRef(true)
  useEffect(() => {
    active.current = true
    return () => { active.current = false }
  }, [])
  useEffect(() => () => { if (prepared) URL.revokeObjectURL(prepared.url) }, [prepared])
  const [checking, setChecking] = useState(false)
  const [connection, setConnection] = useState('')
  const [legacy, setLegacy] = useState(() => !!localStorage.getItem('recall-workspace-v1') && !localStorage.getItem('recall-library-imported'))
  async function migrate() {
    setImporting(true)
    try {
      const previous = readDevice('recall-workspace-v1')
      const ok = await save(s => {
        const folderIds = new Set(s.folders.map(f => f.id))
        const deckIds = new Set(s.decks.map(d => d.id))
        const attempts = new Set(s.attempts.map(a => a.id))
        const quizzes = new Set(s.quizzes.map(q => q.deckId))
        s.folders.push(...previous.folders.filter(f => !folderIds.has(f.id)))
        s.decks.push(...previous.decks.filter(d => !deckIds.has(d.id)))
        s.attempts.push(...previous.attempts.filter(a => !attempts.has(a.id)))
        s.quizzes.push(...previous.quizzes.filter(q => !quizzes.has(q.deckId)))
      })
      if (ok) {
        localStorage.setItem('recall-library-imported','1')
        setLegacy(false)
        setMessage('Browser library imported.')
      }
    } catch { setMessage('Could not import the previous browser library.') }
    finally { setImporting(false) }
  }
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
  async function download() {
    setExporting(true); setPrepared(null); setMessage('')
    try {
      const text = await downloadBackup()
      if (!active.current) return
      const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }))
      const name = 'waniknow-' + new Date().toISOString().slice(0, 10) + '.json'
      setPrepared({url, name})
      const link = document.createElement('a')
      link.href = url; link.download = name
      document.body.append(link); link.click(); link.remove()
      setMessage('Backup ready. If the download did not start, use the download link.')
    } catch (e) { setMessage(e instanceof Error ? e.message : 'Could not prepare the backup.') }
    finally { setExporting(false) }
  }
  async function restore(file?: File) {
    if (!file) return
    setImporting(true); setMessage('')
    try {
      const copy = await restoreFile(await file.text())
      setMessage(`Restored ${copy.folders} folders, ${copy.decks} decks, and ${copy.attempts} completed quizzes as copies.`)
    } catch (e) { setMessage((e as Error).message) }
    finally { setImporting(false) }
  }
  return <><a className="back" href="/library">← Library</a><h1>Settings<span>.</span></h1>
    <div className="stack"><section className="panel stack"><h2>Appearance</h2><label>Theme<select value={theme} onChange={e => changeTheme(e.target.value as Theme)}><option value="system">Device theme</option><option value="light">Light</option><option value="dark">Dark</option></select></label></section>
      <section className="panel stack"><h2>Supabase connection</h2>
        <div><button className="button" disabled={checking} onClick={checkConnection}>Check connection</button></div>
        <p role="status">{checking ? 'Checking connection…' : connection}</p></section>
      <section className="panel stack"><h2>Library backup</h2><p>Download your cloud library as a JSON file on this device. Restoring a file adds separate copies to your library.</p><div><button className="button" disabled={exporting || importing} onClick={download}>Export JSON backup</button></div>
        {prepared && <a href={prepared.url} download={prepared.name}>Download {prepared.name}</a>}
        {legacy && <div><button className="secondary" disabled={importing || exporting} onClick={migrate}>Import previous browser library</button></div>}
        <label>Import JSON backup<input type="file" accept=".json,application/json" disabled={importing || exporting} onChange={e => {
          const file = e.target.files?.[0]; e.target.value = ''; void restore(file)
        }}/></label><p role="status">{exporting ? 'Syncing and preparing your cloud backup…' : importing ? 'Restoring library…' : message}</p></section>
      <section className="panel stack"><h2>Account</h2><p>Your library, study progress, and completed quizzes sync across devices. Unfinished quizzes stay on the device where you started them.</p>
        <div><button className="secondary" onClick={async () => {
          try {
            if (navigator.onLine) await flushStudy()
            const { error } = await supabase!.auth.signOut({ scope: 'local' })
            if (error) throw error
          } catch { setAccountError('Sign-out failed. Check your connection and try again.') }
        }}>Sign out of this device</button></div>
        {accountError && <p role="alert">{accountError}</p>}
      </section>
      <section className="panel stack"><h2>Data and account deletion</h2>
        <div><button className="danger" onClick={() => {
          if (confirm('Discard all unfinished quizzes on this device?'))
            saveDevice(s => { s.quizzes = [] })
        }}>Discard unfinished quizzes</button></div>
        <DeleteAccount/></section></div></>
}
