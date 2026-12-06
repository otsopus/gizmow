import { useEffect, type ReactNode } from 'react'
import { BrandMark } from './Artwork'
import { DeckScreen } from './Deck'
import { LibraryScreen } from './Library'
import { navigate } from './navigation'
import { History, QuizScreen, Result, Study } from './Practice'
import { Settings, type ThemeProps } from './Settings'
import { Upload } from './Upload'
import { useWorkspace, WorkspaceProvider } from './workspaceState'
import './workspace.css'

function WorkspaceRoutes({ path, theme, changeTheme }: ThemeProps & { path: string }) {
  const { data, save } = useWorkspace()
  const parts = path.split('?')[0].split('/').filter(Boolean)
  const [section, id, action] = parts
  const login = section === 'login' || section === 'auth' && id === 'callback'
  const deck = section === 'decks' && data.decks.find(d => d.id === id)
  const attempt = section === 'attempts' && data.attempts.find(a => a.id === id)
  const owner = attempt && data.decks.find(d => d.id === attempt.deckId)
  useEffect(() => {
    if (!data.signedIn && !login) navigate('/login?next=' + encodeURIComponent(path), true)
  }, [data.signedIn, path, login])
  let screen: ReactNode
  if (login || !data.signedIn) {
    screen = <section className="panel stack login-box"><p className="eyeline">Recall Club</p><h1>Your study desk<span>.</span></h1><p>Enter the demo account to open the library saved in this browser.</p>
      <div><button className="button" onClick={() => {
        const next = new URLSearchParams(location.search).get('next') ?? ''
        if (save(s => { s.signedIn = true })) navigate(/^\/(library|upload|settings|decks|attempts)([/?]|$)/.test(next) ? next : '/library', true)
      }}>Enter demo account</button></div></section>
  } else if (section === 'library' && !id) screen = <LibraryScreen/>
  else if (section === 'upload' && !id) screen = <Upload/>
  else if (section === 'settings' && !id) screen = <Settings theme={theme} changeTheme={changeTheme}/>
  else if (deck && parts.length <= 3 && !action) screen = <DeckScreen deck={deck}/>
  else if (deck && parts.length === 3 && action === 'study') screen = <Study deck={deck}/>
  else if (deck && parts.length === 3 && action === 'quiz') screen = <QuizScreen deck={deck}/>
  else if (deck && parts.length === 3 && action === 'history') screen = <History deck={deck}/>
  else if (attempt && owner && !action) screen = <Result attempt={attempt} deck={owner}/>
  else screen = <section className="panel stack"><h1>Page unavailable</h1><p>This study item may have been removed.</p><div><a className="button" href="/library">Back to library</a></div></section>
  useEffect(() => {
    const name = document.querySelector('.work-main h1')?.textContent?.replace(/\.$/, '') || 'Study desk'
    document.title = name + ' · Recall Club'
    const main = document.querySelector<HTMLElement>('.work-main')
    main?.focus({ preventScroll: true })
  }, [path])
  return <div className="workspace"><a className="skip-link" href="#work-main">Skip to content</a>
    <header className="work-bar"><div className="header-content"><a className="brand" href="/" aria-label="Recall Club home"><BrandMark/>Recall Club<span>.</span></a>
      {data.signedIn && <nav className="actions" aria-label="Workspace"><a aria-current={section === 'library' ? 'page' : undefined} href="/library">Library</a><a aria-current={section === 'settings' ? 'page' : undefined} href="/settings">Settings</a></nav>}</div></header>
    <main id="work-main" className="work-main" tabIndex={-1} key={path.split('?')[0]}>{screen}</main></div>
}
export function Workspace(props: ThemeProps & { path: string }) {
  return <WorkspaceProvider><WorkspaceRoutes {...props}/></WorkspaceProvider>
}
