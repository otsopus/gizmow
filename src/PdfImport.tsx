import { useEffect, useRef, useState } from 'react'
import type { PDFDocumentProxy } from 'pdfjs-dist'
import type { Batch } from './pdfSource'
import { type Deck, parsePages } from './model'
import { makeDeck } from './samples'
import { navigate } from './navigation'
import { SampleUpload } from './Upload'
import { useWorkspace } from './workspaceState'
import { supabase } from './utils/supabase'

type Run = Extract<Deck['generation'], { kind: 'gemini' }>
let transfer: { id: string; batches: Batch[] } | undefined

function Preview({ doc, page }: { doc: PDFDocumentProxy; page: number }) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    let task: { cancel(): void } | undefined
    setError('')
    void doc.getPage(page).then((p) => {
      if (!active || !canvas.current) return
      const size = p.getViewport({ scale: 1 })
      const viewport = p.getViewport({ scale: Math.min(1000 / size.width, 1400 / size.height) })
      const surface = canvas.current
      surface.width = viewport.width
      surface.height = viewport.height
      const render = p.render({ canvasContext: surface.getContext('2d')!, viewport })
      task = render
      return render.promise
    }).catch(() => {
      if (active) setError('Page preview unavailable.')
    })
    return () => {
      active = false
      task?.cancel()
    }
  }, [doc, page])
  return (
    <>
      {error && <p role='alert'>{error}</p>}
      <canvas ref={canvas} aria-label={'PDF page ' + page} style={{ maxWidth: '100%', height: 'auto' }} />
    </>
  )
}

export function Upload() {
  const [sample, setSample] = useState(false)
  const [file, setFile] = useState<File>()
  const [pdf, setPdf] = useState<{ doc: PDFDocumentProxy; fingerprint: string }>()
  const [error, setError] = useState('')
  useEffect(() => {
    if (!file) return
    let active = true, doc: PDFDocumentProxy | undefined
    void import('./pdfSource').then((m) => m.openPdf(file)).then((result) => {
      doc = result.doc
      if (active) setPdf(result)
      else void doc.destroy()
    }).catch(() => {
      if (active) setError('Could not open this PDF. Choose an unlocked PDF up to 20 MiB.')
    })
    return () => {
      active = false
      void doc?.destroy()
    }
  }, [file])
  if (sample) {
    return (
      <>
        <button className='secondary' onClick={() => setSample(false)}>Use my PDF</button>
        <SampleUpload />
      </>
    )
  }
  return (
    <>
      <a className='back' href='/library'>Library</a>
      <h1>Import a lecture</h1>
      <section className='panel stack'>
        <label>
          Lecture PDF<input
            type='file'
            accept='.pdf,application/pdf'
            onChange={(e) => {
              setError('')
              setPdf(undefined)
              setFile(e.target.files?.[0])
            }}
          />
        </label>
        {error && <p role='alert'>{error}</p>}
        {!file && (
          <div>
            <button className='secondary' onClick={() => setSample(true)}>Try a sample lecture</button>
          </div>
        )}
        {file && !pdf && !error && <p role='status'>Opening PDF...</p>}
      </section>
      {pdf && file && <Selection doc={pdf.doc} fingerprint={pdf.fingerprint} file={file} />}
    </>
  )
}

function Selection({ doc, fingerprint, file }: { doc: PDFDocumentProxy; fingerprint: string; file: File }) {
  const { data, save } = useWorkspace()
  const [title, setTitle] = useState(file.name.replace(/\.pdf$/i, ''))
  const [folder, setFolder] = useState(new URLSearchParams(location.search).get('folder') ?? '')
  const [page, setPage] = useState(1)
  const [range, setRange] = useState('1')
  const [selection, setSelection] = useState<{ range: string; pages: number[]; batches: Batch[] }>()
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    setError('')
    setSelection(undefined)
    async function inspect() {
      const pages = parsePages(range, doc.numPages)
      const batches = await (await import('./pdfSource')).extract(doc, pages, () => !active)
      if (active) setSelection({ range, pages, batches })
    }
    void inspect().catch((e) => {
      if (active) setError(e.message || 'Could not extract selected pages.')
    })
    return () => {
      active = false
    }
  }, [range, doc])
  async function create() {
    if (!selection || selection.range !== range || !selection.batches.length || !title.trim()) return
    const deck = makeDeck(title.trim(), folder || null)
    deck.filename = file.name
    deck.pages = selection.pages
    deck.generation = { kind: 'gemini', fingerprint, total: selection.batches.length, completed: 0 }
    if (
      await save((s) => {
        s.decks.push(deck)
      })
    ) {
      transfer = { id: deck.id, batches: selection.batches }
      navigate('/decks/' + deck.id)
    }
  }
  return (
    <section className='panel stack'>
      <label>
        Deck title<input value={title} maxLength={160} onChange={(e) => setTitle(e.target.value)} />
      </label>
      <label>
        Folder<select value={folder} onChange={(e) => setFolder(e.target.value)}>
          <option value=''>Unfiled</option>
          {data.folders.map((f) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      </label>
      <Preview doc={doc} page={page} />
      <div className='actions'>
        <button disabled={page === 1} onClick={() => setPage(page - 1)}>Previous page</button>Page {page} of
        {' '}
        {doc.numPages}
        <button disabled={page === doc.numPages} onClick={() => setPage(page + 1)}>Next page</button>
      </div>
      <label>
        Pages to send to Gemini<input
          value={range}
          onChange={(e) => setRange(e.target.value)}
          placeholder='1, 3-5'
        />
      </label>
      {error && <p role='alert'>{error}</p>}
      {selection && (
        <details open>
          <summary>Inspect extracted text</summary>
          {selection.pages.map((n) => (
            <p key={n}>
              <b>Page {n}</b>
              {selection.batches.filter((b) => b.page === n).map((b) => b.text).join(' ') ||
                'No selectable text. This page will be skipped.'}
            </p>
          ))}
        </details>
      )}
      <div>
        <button
          className='button'
          disabled={!title.trim() || selection?.range !== range || !selection?.batches.length}
          onClick={create}
        >
          Generate cards with Gemini
        </button>
      </div>
    </section>
  )
}

export function GeminiGeneration({ deck, run }: { deck: Deck; run: Run }) {
  const { refresh } = useWorkspace()
  const [batches, setBatches] = useState<Batch[] | undefined>(() =>
    transfer?.id === deck.id ? transfer.batches : undefined
  )
  const [running, setRunning] = useState(false)
  const [message, setMessage] = useState('')
  const active = useRef(true), paused = useRef(false), busy = useRef(false)
  async function generate(split = false) {
    if (!batches || busy.current) return
    busy.current = true
    paused.current = false
    setRunning(true)
    setMessage('')
    try {
      for (let index = run.completed; index < batches.length && active.current && !paused.current; index++) {
        const { error } = await supabase!.functions.invoke('generate-cards', {
          body: { deckId: deck.id, index, ...batches[index], split: split && index === run.completed },
        })
        if (error) {
          let detail = 'Could not reach generation. Check the function deployment and your connection.'
          if (error.context instanceof Response) {
            detail = (await error.context.json().catch(() => ({}))).error || detail
          }
          throw Error(detail)
        }
        if (active.current) refresh()
      }
    } catch (e) {
      if (active.current) setMessage(e instanceof Error ? e.message : 'Generation interrupted.')
    } finally {
      busy.current = false
      if (active.current) {
        setRunning(false)
        refresh()
      }
    }
  }
  useEffect(() => {
    active.current = true
    if (transfer?.id === deck.id) {
      transfer = undefined
      void generate()
    }
    return () => {
      active.current = false
      paused.current = true
    }
  }, [deck.id])
  useEffect(() => {
    if (run.completed === run.total) setBatches(undefined)
  }, [run.completed, run.total])
  async function restore(file?: File) {
    if (!file) return
    setBatches(undefined)
    setMessage('Checking PDF...')
    try {
      const { openPdf, extract } = await import('./pdfSource')
      const pdf = await openPdf(file)
      try {
        if (pdf.fingerprint !== run.fingerprint) throw Error('Choose the original PDF to resume this deck.')
        const restored = await extract(pdf.doc, deck.pages)
        if (restored.length !== run.total) throw Error('The selected pages produced different batches.')
        setBatches(restored)
        setMessage('')
      } finally {
        await pdf.doc.destroy()
      }
    } catch (e) {
      setMessage(e instanceof Error ? e.message : 'Could not read PDF.')
    }
  }
  if (run.completed >= run.total) {
    return <p role='status'>Generation complete. {deck.cards.length} cards in this deck.</p>
  }
  return (
    <section className='panel stack'>
      <p role='status'>{run.completed} of {run.total} batches saved · {deck.cards.length} cards</p>
      {message && <p role='alert'>{message}</p>}
      {!batches && (
        <label>
          Reselect the original PDF to resume<input
            type='file'
            accept='.pdf'
            onChange={(e) => void restore(e.target.files?.[0])}
          />
        </label>
      )}
      {batches && (
        <div className='actions'>
          {running
            ? (
              <button
                onClick={() => {
                  paused.current = true
                }}
              >
                Pause after this batch
              </button>
            )
            : (
              <>
                <button
                  className='button'
                  onClick={() => void generate()}
                >
                  Resume generation
                </button>
                <button className='secondary' onClick={() => void generate(true)}>
                  Retry batch in smaller parts
                </button>
              </>
            )}
        </div>
      )}
    </section>
  )
}
