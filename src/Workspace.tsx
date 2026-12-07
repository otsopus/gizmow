import { useEffect, useState, type ReactNode } from 'react'
import { AccountCleanup } from './AccountDeletion'
import { deletionKey } from './accountData'
import { BrandMark } from './Artwork'
import { DeckScreen } from './Deck'
import { LibraryScreen } from './Library'
import { OwnerGate } from './OwnerGate'
import { History, QuizScreen, Result, Study } from './Practice'
import { Settings, type ThemeProps } from './Settings'
import { Upload } from './PdfImport'
import { useWorkspace, WorkspaceProvider } from './workspaceState'
import './workspace.css'

function WorkspaceRoutes({ path, theme, changeTheme }: ThemeProps & { path: string }) {
  const { data } = useWorkspace()
  const parts = path.split('?')[0].split('/').filter(Boolean)
  const [section, id, action] = parts
  const deck = section === 'decks' && data.decks.find(d => d.id === id)
  const attempt = section === 'attempts' && data.attempts.find(a => a.id === id)
  const owner = attempt && data.decks.find(d => d.id === attempt.deckId)
  let screen: ReactNode
  if (section === 'library' && !id) screen = <LibraryScreen/>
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
      <nav className="actions" aria-label="Workspace"><a aria-current={section === 'library' ? 'page' : undefined} href="/library">Library</a><a aria-current={section === 'settings' ? 'page' : undefined} href="/settings">Settings</a></nav></div></header>
    <main id="work-main" className="work-main" tabIndex={-1} key={path.split('?')[0]}>{screen}</main></div>
}
export function Workspace(props: ThemeProps & { path: string }) {
  const [deletedOwner] = useState(() => localStorage.getItem(deletionKey))
  useEffect(() => {
    const onDeletion = (e: StorageEvent) => {
      if (e.key === deletionKey && e.newValue) location.replace('/')
    }
    window.addEventListener('storage', onDeletion)
    return () => window.removeEventListener('storage', onDeletion)
  }, [])
  if (deletedOwner) return <AccountCleanup owner={deletedOwner}/>
  return <OwnerGate path={props.path}>{ownerId => <WorkspaceProvider key={ownerId} ownerId={ownerId}><WorkspaceRoutes {...props}/></WorkspaceProvider>}</OwnerGate>
}
