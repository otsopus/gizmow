import { useEffect, useState, type ReactNode } from 'react'
import { BrandMark, StarPal } from './Artwork'
import { navigate } from './navigation'
import { supabase } from './utils/supabase'
import { deletionKey, pendingDeletionKey } from './accountData'

const returnKey = 'recall-auth-return'
function destination(path: string | null) {
  return path && /^\/(library|upload|settings|decks|attempts)([/?]|$)/.test(path) ? path : '/library'
}

export async function startGoogleSignIn(next: string, reauthenticate = false) {
  sessionStorage.setItem(returnKey, destination(next))
  const { error } = await supabase!.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: location.origin + '/auth/callback',
      queryParams: reauthenticate ? { prompt: 'select_account', max_age: '0' } : { prompt: 'select_account' },
    },
  })
  if (error) throw error
}

export function OwnerGate({ path, children }: { path: string, children: (ownerId: string) => ReactNode }) {
  const [userId, setUserId] = useState<string | null>()
  const [verified, setVerified] = useState<string | null>(null)
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const route = path.split('?')[0]
  const login = route === '/login' || route === '/auth/callback'

  useEffect(() => {
    const client = supabase
    if (!client) { setUserId(null); setMessage('Supabase is not configured.'); return }
    let active = true
    let unsubscribe: (() => void) | undefined
    async function start() {
      if (location.pathname === '/auth/callback') {
        const query = new URLSearchParams(location.search)
        const code = query.get('code')
        try {
          if (!code) throw new Error('Google sign-in was canceled or denied. Try your approved account.')
          const { error } = await client!.auth.exchangeCodeForSession(code)
          if (error) throw new Error('This sign-in link could not be completed. Start a new sign-in.')
        } catch (error) {
          if (active) setMessage(error instanceof Error ? error.message : 'Could not finish sign-in.')
        }
        if (active) navigate('/login', true)
      }
      if (!active) return
      const { data } = client!.auth.onAuthStateChange((_event, session) => {
        setUserId(session?.user.id ?? null)
        if (!session) setVerified(null)
      })
      unsubscribe = () => data.subscription.unsubscribe()
    }
    void start()
    return () => { active = false; unsubscribe?.() }
  }, [])

  useEffect(() => {
    if (!userId || !supabase) return
    let active = true
    const client = supabase
    async function verify() {
      const { data, error } = await client.rpc('is_recall_owner')
      if (!active) return
      if (!error && data === false && localStorage.getItem(pendingDeletionKey) === userId) {
        const receipt = await client.rpc('authorize_account_deletion', {expected_owner: userId})
        if (!active) return
        if (receipt.data?.status === 'deleted' && receipt.data.owner === userId) {
          localStorage.setItem(deletionKey, userId!)
          location.replace('/account-deleted')
          return
        }
      }
      if (error) setMessage('Could not verify workspace access. Check your connection and the Supabase auth setup.')
      else if (data === true) { setMessage(''); setVerified(userId!) }
      else setMessage('This Google account does not have access to Recall Club.')
    }
    void verify()
    return () => { active = false }
  }, [userId])

  const allowed = !!userId && verified === userId
  useEffect(() => {
    if (userId === null && !login) navigate('/login?next=' + encodeURIComponent(path), true)
    if (allowed && login) {
      let next = new URLSearchParams(location.search).get('next')
      try { next ??= sessionStorage.getItem(returnKey); sessionStorage.removeItem(returnKey) } catch { /* Default to library. */ }
      navigate(destination(next), true)
    }
  }, [allowed, userId, path, login])

  async function signIn() {
    if (!supabase) return
    setBusy(true)
    setMessage('')
    try {
      await startGoogleSignIn(new URLSearchParams(location.search).get('next') ?? (login ? '/library' : path))
    } catch {
      setBusy(false)
      setMessage('Could not start Google sign-in. Allow browser storage and check your connection.')
    }
  }

  if (allowed && !login) return children(userId!)
  const checking = userId === undefined || (!!userId && !message)
  return <main className="login-page">
    <header className="top-bar"><div className="header-content">
      <a className="brand" href="/" aria-label="Recall Club home"><BrandMark/>Recall Club<span>.</span></a>
    </div></header>
    <section className="login-card" aria-labelledby="login-title">
      <div className="login-art" aria-hidden="true"><StarPal/></div>
      <h1 id="login-title">Your study <em>desk.</em></h1>
      <p className="login-intro">Sign in with your approved Google account to open your workspace.</p>
      {message && <p className="login-alert" role="alert">{message}</p>}
      {checking && !message ? <p role="status">Checking workspace access…</p> :
        <button className="button login-action" disabled={busy || !supabase} onClick={signIn}>
          {busy ? 'Opening Google…' : 'Sign in with Google'}
          <span aria-hidden="true">→</span>
        </button>}
    </section>
  </main>
}
