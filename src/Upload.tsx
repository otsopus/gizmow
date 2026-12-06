import { useEffect, useRef, useState } from 'react'
import { parsePages, type Deck } from './model'
import { lectures, makeDeck, sampleCards } from './samples'
import { navigate } from './navigation'
import { useDeckSave, useWorkspace } from './workspaceState'

export function SampleUpload() {
  const { data, save } = useWorkspace()
  const [sample, setSample] = useState(lectures[0])
  const [filename, setFilename] = useState(sample.title + '.pdf')
  const [title, setTitle] = useState(sample.title)
  const [folder, setFolder] = useState(new URLSearchParams(location.search).get('folder') ?? '')
  const [range, setRange] = useState('1-' + sample.pages.length)
  const [preview, setPreview] = useState(1)
  const [fileError, setFileError] = useState('')
  let pages: number[] = [], rangeError = ''
  try { pages = parsePages(range, sample.pages.length) } catch (e) { rangeError = (e as Error).message }
  const usable = pages.filter(n => sample.pages[n - 1].terms.length)
  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (!title.trim() || !usable.length || fileError) return
    const deck = makeDeck(title.trim(), folder || null)
    Object.assign(deck, { filename, pages, generation: { sample: sample.id, completed: 0 } })
    if (await save(s => { if (!s.folders.some(f => f.id === deck.folder)) deck.folder = null; s.decks.push(deck) })) navigate('/decks/' + deck.id + '?generate=1')
  }
  const page = sample.pages[preview - 1]
  return <><a className="back" href="/library">← Library</a><h1>Import a lecture<span>.</span></h1>
    <p className="work-intro">Try the import with sample pages and flashcards. Choosing your own PDF uses its filename with the sample content shown below.</p>
    <form className="stack" onSubmit={create}><div className="two-col"><section className="panel stack"><h2>Lecture source</h2>
      <label>Sample lecture<select value={sample.id} onChange={e => {
        const l = lectures.find(l => l.id === e.target.value)!
        setSample(l); setFilename(l.title + '.pdf'); setTitle(l.title); setRange('1-' + l.pages.length); setPreview(1); setFileError('')
      }}>{lectures.map(l => <option key={l.id} value={l.id}>{l.title}</option>)}</select></label>
      <label>Choose a PDF filename (optional)<input key={sample.id} type="file" accept=".pdf,application/pdf" onChange={e => {
        const file = e.target.files?.[0]
        setFileError('')
        if (!file) { setFilename(sample.title + '.pdf'); setTitle(sample.title); return }
        if (!/\.pdf$/i.test(file.name) || file.size > 20 * 1024 * 1024 || !file.size) { setFileError('Choose a nonempty PDF under 20 MiB.'); return }
        setFilename(file.name); setTitle(file.name.replace(/\.pdf$/i, ''))
      }}/></label>{fileError && <p role="alert">{fileError}</p>}
      <label>Deck title<input value={title} required maxLength={160} onChange={e => setTitle(e.target.value)}/></label>
      <label>Folder<select value={folder} onChange={e => setFolder(e.target.value)}><option value="">Unfiled</option>{data.folders.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}</select></label>
    </section><section className="panel stack"><h2>Sample preview</h2>
      <article className="paper lecture-paper"><div className="paper-tape"/><span className="file-meta">PAGE {preview} / {sample.pages.length}</span><h3>{page.title}</h3>
        <p>{page.terms.map(t => t[1]).join(' ') || 'Diagram page · no selectable text'}</p></article>
      <div className="actions"><button type="button" className="secondary" disabled={preview === 1} onClick={() => setPreview(preview - 1)}>Previous page</button><button type="button" className="secondary" disabled={preview === sample.pages.length} onClick={() => setPreview(preview + 1)}>Next page</button></div>
    </section></div>
    <section className="panel stack"><h2>Selected pages</h2><label>Page numbers or ranges<input value={range} onChange={e => setRange(e.target.value)} aria-invalid={!!rangeError}/></label>
      {rangeError && <p role="alert">{rangeError}</p>}
      <details open><summary>Inspect sample text</summary>{pages.map(n => <p className="excerpt" key={n}><b>Page {n}</b> {sample.pages[n - 1].terms.map(t => t[1]).join(' ') || 'No selectable text. This page will be skipped.'}</p>)}</details>
      {!usable.length && !rangeError && <p role="alert">Select a page containing text to generate cards.</p>}
      <div><button className="button" disabled={!usable.length || !title.trim() || !!fileError}>Generate sample deck</button></div>
    </section></form></>
}

export function SampleGeneration({ deck }: { deck: Deck }) {
  const pending = useRef(false)
  const [running, setRunning] = useState(new URLSearchParams(location.search).has('generate'))
  const save = useDeckSave(deck.id)
  const run = deck.generation && 'sample' in deck.generation ? deck.generation : null
  const done = run?.completed ?? 0
  const partial = !!run && done < deck.pages.length
  useEffect(() => {
    if (!running || !partial || !run) return
    history.replaceState(null, '', location.pathname)
    const timer = setTimeout(async () => {
      if (pending.current) return
      pending.current = true
      const ok = await save(current => {
        if (!current.generation || !('sample' in current.generation) || current.generation.completed !== done) return
        const sampleId = current.generation.sample
        const sample = lectures.find(l => l.id === sampleId)!
        current.cards.push(...sampleCards(sample, current.pages[done]))
        current.generation.completed++
      })
      pending.current = false
      if (!ok) setRunning(false)
    }, 450)
    return () => clearTimeout(timer)
  }, [running, partial, done, run, save])
  if (!partial) return null
  return <div className="notice"><p role="status"><b>{running ? 'Generating sample cards' : 'Sample import paused'}</b> · {done} of {deck.pages.length} pages processed · {deck.cards.length} cards saved</p>
    <button className="secondary" onClick={() => setRunning(!running)}>{running ? 'Pause' : 'Resume import'}</button></div>
}
