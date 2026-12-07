import { useEffect, useRef, useState } from 'react'
import { clearDeviceLibrary, deletionKey } from './accountData'
import { startGoogleSignIn } from './OwnerGate'
import { supabase } from './utils/supabase'
import { useWorkspace } from './workspaceState'

export function DeleteAccount() {
  const {deleteAccount} = useWorkspace()
  const [review, setReview] = useState(() => new URLSearchParams(location.search).get('delete') === 'review')
  const [needsLogin, setNeedsLogin] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState('')
  const submitted = useRef(false)
  async function confirmDeletion() {
    if (submitted.current) return
    submitted.current = true
    setBusy(true)
    setMessage('')
    try {
      if (await deleteAccount() === 'reauthenticate') {
        setNeedsLogin(true)
        setMessage('Sign in again with Google, then confirm deletion.')
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not complete deletion.')
    } finally {
      setBusy(false)
      submitted.current = false
    }
  }
  async function signInAgain() {
    setBusy(true)
    try { await startGoogleSignIn('/settings?delete=review', true) }
    catch { setBusy(false); setMessage('Could not start Google sign-in. Check your connection and retry.') }
  }
  if (!review) return <div><button className="danger" onClick={() => setReview(true)}>Delete Recall Club account</button></div>
  return <section className="stack" aria-labelledby="delete-account-title">
    <h3 id="delete-account-title">Permanently delete your Recall Club account?</h3>
    <p>This deletes your folders, decks, cards, study progress, completed quizzes, and saved answers from Supabase. It also clears unfinished quizzes and unsynced work in this browser. You can export a backup above first.</p>
    <p>Your Google account and any JSON files you already downloaded are yours to keep.</p>
    <div className="actions">
      <button className="secondary" disabled={busy} onClick={() => { setReview(false); setMessage(''); setNeedsLogin(false) }}>Cancel</button>
      {needsLogin
        ? <button className="button" disabled={busy} onClick={signInAgain}>Sign in again with Google</button>
        : <button className="danger" disabled={busy} onClick={confirmDeletion}>{busy ? 'Deleting account…' : 'Permanently delete my account'}</button>}
    </div>
    {message && <p role="alert">{message}</p>}
  </section>
}

export function AccountCleanup({owner}: {owner: string}) {
  const [attempt, setAttempt] = useState(0)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  useEffect(() => {
    let active = true
    async function finish() {
      await clearDeviceLibrary(owner)
      sessionStorage.removeItem('recall-auth-return')
      if (!supabase) throw Error('Restore the Supabase connection settings and retry.')
      const {data, error: sessionError} = await supabase.auth.getSession()
      if (sessionError) throw sessionError
      if (data.session?.user.id === owner) {
        const {error} = await supabase.auth.signOut({scope: 'local'})
        if (error) throw error
      }
      if (!active) return
      if (localStorage.getItem(deletionKey) === owner) localStorage.removeItem(deletionKey)
      setDone(true)
    }
    void finish().catch(e => { if (active) setError(e instanceof Error ? e.message : 'Browser storage is unavailable.') })
    return () => { active = false }
  }, [attempt, owner])
  return <main className="work-main"><section className="panel stack"><h1>Account deleted</h1>
    {done ? <><p>Your Recall Club account was deleted and this browser’s study data was cleared.</p><a href="/">Return home</a></>
      : error ? <><p role="alert">Your account was deleted. Browser cleanup still needs to finish. {error}</p><div><button className="button" onClick={() => { setError(''); setAttempt(n => n + 1) }}>Retry cleanup</button></div></>
      : <p role="status">Clearing this browser’s study data and session…</p>}
  </section></main>
}
