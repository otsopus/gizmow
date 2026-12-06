import { useState } from 'react'
import { displayTime, lastStudy, reviewed, uid } from './model'
import { makeDeck } from './samples'
import { navigate } from './navigation'
import { useWorkspace } from './workspaceState'

export function LibraryScreen() {
  const { data, save, refresh } = useWorkspace()
  const [filter, setFilter] = useState('all')
  const [search, setSearch] = useState('')
  const [form, setForm] = useState<'folder' | 'rename' | 'deck' | null>(null)
  const [name, setName] = useState('')
  const folder = data.folders.find(f => f.id === filter)
  const active = folder || filter === 'unfiled' ? filter : 'all'
  const visible = data.decks.filter(d => (active === 'all' || (d.folder ?? 'unfiled') === active) && d.title.toLowerCase().includes(search.toLowerCase().trim()))
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!name.trim()) return
    const id = uid()
    if (form === 'deck') {
      const deck = makeDeck(name.trim(), folder?.id ?? null)
      if (await save(s => { if (!s.folders.some(f => f.id === deck.folder)) deck.folder = null; s.decks.push(deck) })) navigate('/decks/' + deck.id)
    } else if (await save(s => {
      if (form === 'rename') {
        const f = s.folders.find(f => f.id === filter)
        if (!f) throw new Error('This folder has been removed.')
        f.name = name.trim()
      } else s.folders.push({ id, name: name.trim() })
    })) { if (form === 'folder') setFilter(id); setForm(null) }
  }
  return <>
    <div className="work-heading"><div><p className="eyeline">Study desk</p><h1>My library<span>.</span></h1></div>
      <div className="actions"><button className="secondary" onClick={refresh}>Refresh library</button><button className="secondary" onClick={() => { setForm('deck'); setName('') }}>Blank deck</button>
        <a className="button" href={'/upload' + (folder ? '?folder=' + folder.id : '')}>Import lecture</a></div></div>
    <div className="library-grid"><aside className="panel folder-list"><h2>Folders</h2>
      {[{ id: 'all', name: 'All decks' }, ...data.folders, { id: 'unfiled', name: 'Unfiled' }].map(f =>
        <button key={f.id} aria-pressed={active === f.id} onClick={() => { setFilter(f.id); setForm(null) }}>{f.name}<span>{f.id === 'all' ? data.decks.length : data.decks.filter(d => (d.folder ?? 'unfiled') === f.id).length}</span></button>)}
      <button className="text-action" onClick={() => { setForm('folder'); setName('') }}>+ New folder</button>
    </aside><section>
      {form && <form className="panel stack" onSubmit={submit}><label>{form === 'deck' ? 'Deck title' : 'Folder name'}<input autoFocus required maxLength={160} value={name} onChange={e => setName(e.target.value)}/></label>
        <div className="actions"><button className="button" disabled={!name.trim()}>{form === 'rename' ? 'Save name' : form === 'folder' ? 'Create folder' : 'Create deck'}</button><button type="button" className="secondary" onClick={() => setForm(null)}>Cancel</button></div></form>}
      <div className="section-row"><h2>{folder?.name ?? (active === 'all' ? 'All decks' : 'Unfiled')}</h2>
        {folder && <div className="actions"><button className="text-action" onClick={() => { setForm('rename'); setName(folder.name) }}>Rename</button>
          <button className="text-action" onClick={async () => {
            if (confirm('Delete this folder and move its decks to Unfiled?') && await save(s => {
              s.folders = s.folders.filter(f => f.id !== folder.id)
              s.decks.forEach(d => { if (d.folder === folder.id) d.folder = null })
            })) { setFilter('unfiled'); setForm(null) }
          }}>Delete folder</button></div>}</div>
      <input type="search" aria-label="Search decks" placeholder="Search decks…" value={search} onChange={e => setSearch(e.target.value)}/>
      <div className="deck-grid">{visible.map(d => {
        const last = lastStudy(d)
        return <a className="deck-tile" key={d.id} href={'/decks/' + d.id}>
          <small>{data.folders.find(f => f.id === d.folder)?.name ?? 'Unfiled'}</small><h3>{d.title}</h3>
          <p>{d.cards.length} cards · {reviewed(d)} reviewed</p><p>{last ? 'Last studied ' + displayTime(last) : 'Ready for a first review'}</p>
          {d.generation && d.generation.completed < ('total' in d.generation ? d.generation.total : d.pages.length) && <strong>Import paused</strong>}</a>
      })}</div>{!visible.length && <p className="empty">{search ? 'No decks match your search.' : 'No decks here yet. Import a lecture or create a blank deck.'}</p>}
    </section></div>
  </>
}
